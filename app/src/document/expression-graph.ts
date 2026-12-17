// Dependency graph over named values: user parameters, named dimensions (d0, d1 ...) and the fields of feature steps. A value
// may be a fixed number or an expression (expressions.ts) that uses the names of other values. The graph finds what depends
// on what, names a cycle, gives the order to calculate in and re-evaluates what a change touches. Pure functions: the
// inputs are never changed, and the caller writes the results into the document (one undo step).
//
// Nodes: id is the identity ("q3", or a path for a field such as "timeline/e2/distance"); name is optional, because a feature
// field is only ever read, never referred to. Names are compared like in parameters.ts (nameKey). A reference to a name no
// node has is a problem of that node ("missingName") and an error when it is evaluated ("unknownName"); a node that depends
// on itself, directly or around a loop, is a "cycle" problem and every node in or behind the loop evaluates to an error.
//
// All walks are iterative (Kahn's algorithm, breadth-first search), so a chain of tens of thousands of parameters in a
// hostile file costs time linear in its size and cannot overflow the stack.
import {
  evaluateParsed,
  makeExpressionError,
  nameKey,
  parseExpression,
  type CountRange,
  type EvaluateOptions,
  type ExpressionError,
  type ExpressionReference,
  type ParseResult,
  type ScopeValue,
  type ValueKind,
} from "./expressions.ts";

export interface GraphNodeInput {
  readonly id: string;
  /** What other expressions call it ("width", "d3"); absent for a feature field. */
  readonly name?: string;
  /** The kind the value holds: lengths are mm, angles degrees. An expression must come out as this kind. */
  readonly kind: ValueKind;
  /** The text the user typed. Absent: the value is fixed. */
  readonly expression?: string;
  /** The fixed value (mm, degrees or a plain number); used only when there is no expression. */
  readonly value?: number;
  /** What the result of the expression must be: "positive" (> 0), "nonZero" or "any" (default). Fixed values are not checked here. */
  readonly sign?: "positive" | "nonZero" | "any";
  /** The range the result of the expression must lie in (inclusive), in mm, degrees or as a plain number. */
  readonly range?: { readonly min: number; readonly max: number };
  /** The value is a count: the result of the expression must be a whole number in this range (EvaluateOptions.count). */
  readonly count?: CountRange;
}

export type GraphProblem =
  | { readonly code: "duplicateId"; readonly id: string }
  /** Two nodes with the same name: the first one counts, the second is not found by expressions. */
  | { readonly code: "duplicateName"; readonly name: string; readonly ids: readonly [string, string] }
  | { readonly code: "parse"; readonly id: string; readonly error: ExpressionError }
  | { readonly code: "missingName"; readonly id: string; readonly name: string; readonly position: number; readonly length: number }
  /** ids: the loop in order, each depends on the next and the last on the first. labels: their names (or ids). */
  | { readonly code: "cycle"; readonly ids: readonly string[]; readonly labels: readonly string[] };

interface ResolvedReference {
  readonly reference: ExpressionReference;
  /** The node the name stands for; undefined when none has the name. */
  readonly dependency: string | undefined;
}

export interface GraphNode {
  readonly input: GraphNodeInput;
  /** The name, or the id of a node without one. */
  readonly label: string;
  /** Present when the node has an expression. */
  readonly parsed: ParseResult | undefined;
  readonly references: readonly ResolvedReference[];
  /** The nodes this one uses (unique ids). */
  readonly dependencies: readonly string[];
  /** The nodes that use this one (unique ids). */
  readonly dependents: readonly string[];
}

export interface ExpressionGraph {
  readonly nodes: ReadonlyMap<string, GraphNode>;
  /** nameKey(name) to the id of the node with that name. */
  readonly byName: ReadonlyMap<string, string>;
  /** Every node that can be calculated, dependencies first (input order among the independent). Nodes in or behind a cycle are left out. */
  readonly order: readonly string[];
  /** The ids in order, as a set. */
  readonly computable: ReadonlySet<string>;
  /** Node in a cycle to its loop (ids, as in the "cycle" problem). */
  readonly cycles: ReadonlyMap<string, readonly string[]>;
  readonly problems: readonly GraphProblem[];
}

/** Builds the graph. Never throws; what is wrong is in problems. */
export function buildExpressionGraph(inputs: Iterable<GraphNodeInput>): ExpressionGraph {
  const problems: GraphProblem[] = [];
  const accepted = new Map<string, GraphNodeInput>();
  const byName = new Map<string, string>();
  for (const input of inputs) {
    if (accepted.has(input.id)) {
      problems.push({ code: "duplicateId", id: input.id });
      continue;
    }
    accepted.set(input.id, input);
    if (input.name === undefined) continue;
    const key = nameKey(input.name);
    const first = byName.get(key);
    if (first !== undefined) problems.push({ code: "duplicateName", name: input.name, ids: [first, input.id] });
    else byName.set(key, input.id);
  }

  const dependentsOf = new Map<string, string[]>();
  const built = new Map<string, Omit<GraphNode, "dependents">>();
  for (const [id, input] of accepted) {
    dependentsOf.set(id, []);
    const parsed = input.expression === undefined ? undefined : parseExpression(input.expression);
    if (parsed && !parsed.ok) problems.push({ code: "parse", id, error: parsed.error });
    const references: ResolvedReference[] = [];
    const dependencies = new Set<string>();
    if (parsed?.ok) {
      for (const reference of parsed.references) {
        const dependency = byName.get(reference.key);
        references.push({ reference, dependency });
        if (dependency === undefined) problems.push({ code: "missingName", id, name: reference.name, position: reference.position, length: reference.length });
        else dependencies.add(dependency);
      }
    }
    built.set(id, { input, label: input.name ?? id, parsed, references, dependencies: [...dependencies] });
  }
  for (const [id, node] of built) for (const dependency of node.dependencies) dependentsOf.get(dependency)?.push(id);

  // Kahn's algorithm: a node is ready when everything it uses is placed.
  const waiting = new Map<string, number>();
  const order: string[] = [];
  for (const [id, node] of built) {
    waiting.set(id, node.dependencies.length);
    if (node.dependencies.length === 0) order.push(id);
  }
  for (let next = 0; next < order.length; next++) {
    for (const dependent of dependentsOf.get(order[next] as string) ?? []) {
      const left = (waiting.get(dependent) ?? 0) - 1;
      waiting.set(dependent, left);
      if (left === 0) order.push(dependent);
    }
  }

  // What is left is in a loop or behind one. Every such node uses at least one other such node, so walking "to the first
  // unplaced dependency" ends in a loop; each loop found is reported once, the nodes behind it only fail.
  const placed = new Set(order);
  const cycles = new Map<string, readonly string[]>();
  const walked = new Set<string>();
  for (const start of built.keys()) {
    if (placed.has(start) || walked.has(start)) continue;
    const path: string[] = [];
    const onPath = new Map<string, number>();
    let current: string | undefined = start;
    while (current !== undefined && !walked.has(current)) {
      const seen = onPath.get(current);
      if (seen !== undefined) {
        const loop = path.slice(seen);
        for (const id of loop) cycles.set(id, loop);
        problems.push({ code: "cycle", ids: loop, labels: loop.map((id) => (built.get(id) as GraphNode).label) });
        break;
      }
      onPath.set(current, path.length);
      path.push(current);
      current = (built.get(current) as GraphNode).dependencies.find((d) => !placed.has(d));
    }
    for (const id of path) walked.add(id);
  }

  const nodes = new Map<string, GraphNode>();
  for (const [id, node] of built) nodes.set(id, { ...node, dependents: dependentsOf.get(id) ?? [] });
  return { nodes, byName, order, computable: placed, cycles, problems };
}

/**
 * Every value that has to be recalculated when the given nodes change, in the order to calculate them: the nodes that use them,
 * directly or through others. A given node is in the answer only when another given node reaches it. Nodes in or behind a
 * cycle cannot be calculated and are not listed (evaluating them gives the cycle error). Unknown ids are ignored.
 */
export function dependentsOf(graph: ExpressionGraph, changed: Iterable<string>): string[] {
  const reached = reachFrom(graph, changed);
  return graph.order.filter((id) => reached.has(id));
}

/** Every node that uses one of the given nodes, directly or not, cycles and what is behind them included. */
function reachFrom(graph: ExpressionGraph, changed: Iterable<string>): Set<string> {
  const reached = new Set<string>();
  const queue: string[] = [];
  for (const id of changed) if (graph.nodes.has(id)) queue.push(id);
  for (let next = 0; next < queue.length; next++) {
    for (const dependent of graph.nodes.get(queue[next] as string)?.dependents ?? []) {
      if (reached.has(dependent)) continue;
      reached.add(dependent);
      queue.push(dependent);
    }
  }
  return reached;
}

export type NodeResult = { readonly ok: true; readonly value: number; readonly kind: ValueKind } | { readonly ok: false; readonly error: ExpressionError };

/** The part of EvaluateOptions the graph passes on: names and the expected kind come from the graph. */
export type GraphEvaluateOptions = Pick<EvaluateOptions, "settings" | "decimalComma">;

const failure = (error: ExpressionError): NodeResult => ({ ok: false, error });

/** At most this many names of a loop are written into the message; a hostile file may hold a loop of thousands. */
const MAX_CYCLE_NAMES = 8;

/** The error of a node that cannot be calculated at all: in a cycle, or behind one. */
function blockedResult(graph: ExpressionGraph, id: string): NodeResult {
  const node = graph.nodes.get(id) as GraphNode;
  const loop = graph.cycles.get(id);
  if (loop) {
    // The loop as seen from this node: it first, then what it uses, and back to it.
    const start = loop.indexOf(id);
    const shown = Math.min(loop.length, MAX_CYCLE_NAMES);
    const labels: string[] = [];
    for (let k = 0; k < shown; k++) labels.push((graph.nodes.get(loop[(start + k) % loop.length] as string) as GraphNode).label);
    const text = loop.length > shown ? `${labels.join(" → ")} → …` : [...labels, labels[0] as string].join(" → ");
    const next = loop[(start + 1) % loop.length];
    const at = node.references.find((r) => r.dependency === next)?.reference;
    return failure(makeExpressionError("cycle", at?.position ?? 0, at?.length ?? 0, { cycle: text }));
  }
  // Behind a cycle: name the first thing it uses that cannot be calculated.
  const at = node.references.find((r) => r.dependency !== undefined && !graph.computable.has(r.dependency))?.reference;
  return failure(makeExpressionError("dependencyFailed", at?.position ?? 0, at?.length ?? 0, { name: at?.name ?? node.label }));
}

function evaluateNode(graph: ExpressionGraph, id: string, results: ReadonlyMap<string, NodeResult>, options: GraphEvaluateOptions): NodeResult {
  const node = graph.nodes.get(id) as GraphNode;
  const { input, parsed } = node;
  if (parsed === undefined) return input.value === undefined ? failure(makeExpressionError("empty", 0, 0)) : { ok: true, value: input.value, kind: input.kind };
  if (!parsed.ok) return failure(parsed.error);
  for (const { reference, dependency } of node.references) {
    const used = dependency === undefined ? undefined : results.get(dependency);
    if (used && !used.ok) return failure(makeExpressionError("dependencyFailed", reference.position, reference.length, { name: reference.name }));
  }
  const resolve = (key: string): ScopeValue | undefined => {
    const dependency = graph.byName.get(key);
    const used = dependency === undefined ? undefined : results.get(dependency);
    return used?.ok ? { value: used.value, kind: used.kind } : undefined;
  };
  const result = evaluateParsed(parsed, { ...options, expected: input.kind, resolve, ...(input.sign ? { sign: input.sign } : {}), ...(input.count ? { count: input.count } : {}) });
  if (!result.ok) return failure(result.error);
  const { range } = input;
  if (range && (result.value < range.min || result.value > range.max)) {
    return failure(makeExpressionError("outOfRange", parsed.ast.start, parsed.ast.end - parsed.ast.start, { min: range.min, max: range.max }));
  }
  return { ok: true, value: result.value, kind: result.kind };
}

/** Calculates every node, dependencies first. The map holds one result per node, in calculation order (blocked nodes last). */
export function evaluateGraph(graph: ExpressionGraph, options: GraphEvaluateOptions = {}): Map<string, NodeResult> {
  const results = new Map<string, NodeResult>();
  for (const id of graph.order) results.set(id, evaluateNode(graph, id, results, options));
  for (const id of graph.nodes.keys()) if (!results.has(id)) results.set(id, blockedResult(graph, id));
  return results;
}

/**
 * After a change: calculates the changed nodes and everything that depends on them, in order, and returns only those results.
 * previous holds the results of all nodes before (from evaluateGraph or an earlier reevaluate, merged); the graph is the new
 * one, built from the changed inputs. An unchanged node is read from previous, never calculated again.
 */
export function reevaluate(graph: ExpressionGraph, changed: Iterable<string>, previous: ReadonlyMap<string, NodeResult>, options: GraphEvaluateOptions = {}): Map<string, NodeResult> {
  const seeds = [...changed].filter((id) => graph.nodes.has(id));
  // Also the nodes in or behind a cycle: a change may have just closed the loop, and they must show the error.
  const affected = new Set([...seeds, ...reachFrom(graph, seeds)]);
  const results = new Map(previous);
  const out = new Map<string, NodeResult>();
  for (const id of graph.order) {
    if (!affected.has(id)) continue;
    const result = evaluateNode(graph, id, results, options);
    results.set(id, result);
    out.set(id, result);
  }
  for (const id of graph.nodes.keys()) if (affected.has(id) && !out.has(id)) out.set(id, blockedResult(graph, id));
  return out;
}
