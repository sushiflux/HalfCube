// Dependency graph over named values: order, dependents, re-evaluation, cycles, missing names, and large graphs.
import { describe, expect, it } from "vitest";
import { buildExpressionGraph, dependentsOf, evaluateGraph, reevaluate, type GraphNodeInput, type NodeResult } from "../../../app/src/document/expression-graph.ts";

// name: absent means the id is also the name; null means no name at all (a feature field).
const fixed = (id: string, value: number, kind: GraphNodeInput["kind"] = "length", name: string | null = id): GraphNodeInput => ({ id, ...(name !== null ? { name } : {}), kind, value });
const formula = (id: string, expression: string, kind: GraphNodeInput["kind"] = "length", name: string | null = id): GraphNodeInput => ({
  id,
  ...(name !== null ? { name } : {}),
  kind,
  expression,
});
const valueOf = (results: ReadonlyMap<string, NodeResult>, id: string): number => {
  const r = results.get(id);
  if (!r?.ok) throw new Error(`${id}: ${r ? r.error.code : "no result"}`);
  return r.value;
};
const errorOf = (results: ReadonlyMap<string, NodeResult>, id: string) => {
  const r = results.get(id);
  if (!r || r.ok) throw new Error(`${id} should have failed`);
  return r.error;
};

describe("order", () => {
  it("puts what a value uses before it, whatever the input order", () => {
    const g = buildExpressionGraph([formula("c", "b * 2"), formula("b", "a + 5"), fixed("a", 10)]);
    expect(g.problems).toEqual([]);
    expect(g.order).toEqual(["a", "b", "c"]);
    const results = evaluateGraph(g);
    expect([valueOf(results, "a"), valueOf(results, "b"), valueOf(results, "c")]).toEqual([10, 15, 30]);
    expect([...results.keys()]).toEqual(["a", "b", "c"]);
  });
  it("keeps the input order among independent values", () => {
    const g = buildExpressionGraph([fixed("z", 1), fixed("y", 2), formula("x", "z + y"), fixed("w", 3)]);
    expect(g.order).toEqual(["z", "y", "w", "x"]);
  });
  it("orders a diamond with the join last", () => {
    const g = buildExpressionGraph([formula("d", "b + c"), formula("b", "a * 2"), formula("c", "a * 3"), fixed("a", 1)]);
    expect(g.order[0]).toBe("a");
    expect(g.order[3]).toBe("d");
    expect(valueOf(evaluateGraph(g), "d")).toBe(5);
  });
  it("lets feature fields without a name use named values", () => {
    const g = buildExpressionGraph([formula("timeline/e2/distance", "2 * d0", "length", null), fixed("s1/d0", 15, "length", "d0"), fixed("width", 40)]);
    expect(valueOf(evaluateGraph(g), "timeline/e2/distance")).toBe(30);
    expect(g.nodes.get("timeline/e2/distance")?.label).toBe("timeline/e2/distance");
    expect(g.byName.get("d0")).toBe("s1/d0");
  });
  it("finds names ignoring case", () => {
    const g = buildExpressionGraph([fixed("a", 4, "length", "Breite"), formula("b", "BREITE / 2")]);
    expect(valueOf(evaluateGraph(g), "b")).toBe(2);
  });
  it("passes the document unit on to bare numbers", () => {
    const g = buildExpressionGraph([formula("a", "2")]);
    expect(valueOf(evaluateGraph(g, { settings: { lengthUnit: "in" } }), "a")).toBe(50.8);
    expect(valueOf(evaluateGraph(g), "a")).toBe(2);
  });
  it("checks the kind of the field", () => {
    const g = buildExpressionGraph([fixed("d0", 10), formula("angle", "d0", "angle"), formula("count", "d0 / 5 mm", "scalar")]);
    const results = evaluateGraph(g);
    expect(errorOf(results, "angle")).toMatchObject({ code: "resultKind", args: { expected: "angle", found: "length" } });
    expect(valueOf(results, "count")).toBe(2);
  });
  it("reports a value without expression and without number", () => {
    const g = buildExpressionGraph([{ id: "a", kind: "length" }]);
    expect(errorOf(evaluateGraph(g), "a").code).toBe("empty");
  });
});

describe("dependents", () => {
  const graph = buildExpressionGraph([fixed("a", 1), fixed("x", 1), formula("b", "a + 1"), formula("c", "b + a"), formula("d", "c * 2"), formula("e", "x + 1"), formula("f", "d + e")]);
  it("lists everything that uses a value, directly or not, in calculation order", () => {
    expect(dependentsOf(graph, ["a"])).toEqual(["b", "c", "d", "f"]);
    expect(dependentsOf(graph, ["b"])).toEqual(["c", "d", "f"]);
    expect(dependentsOf(graph, ["x"])).toEqual(["e", "f"]);
    expect(dependentsOf(graph, ["f"])).toEqual([]);
  });
  it("merges several changed values and ignores unknown ids", () => {
    expect(dependentsOf(graph, ["x", "a", "nothing"])).toEqual(["b", "e", "c", "d", "f"]);
    expect(dependentsOf(graph, [])).toEqual([]);
    expect(dependentsOf(graph, ["nothing"])).toEqual([]);
  });
  it("lists a changed value only when another changed value reaches it", () => {
    expect(dependentsOf(graph, ["a", "b"])).toEqual(["b", "c", "d", "f"]);
    expect(dependentsOf(graph, ["a", "x"])).not.toContain("a");
  });
  it("keeps the graph and its inputs unchanged", () => {
    const inputs: GraphNodeInput[] = [fixed("a", 1), formula("b", "a + 1")];
    const copy = structuredClone(inputs);
    const g = buildExpressionGraph(inputs);
    evaluateGraph(g);
    dependentsOf(g, ["a"]);
    expect(inputs).toEqual(copy);
  });
});

describe("re-evaluation", () => {
  const nodes = (a: number): GraphNodeInput[] => [fixed("a", a), fixed("x", 7), formula("b", "a * 2"), formula("c", "b + 1"), formula("e", "x * 2"), formula("field", "c + a", "length", null)];
  it("calculates only the changed value and what depends on it, in order", () => {
    const before = evaluateGraph(buildExpressionGraph(nodes(10)));
    expect([valueOf(before, "b"), valueOf(before, "c"), valueOf(before, "field")]).toEqual([20, 21, 31]);
    const after = reevaluate(buildExpressionGraph(nodes(20)), ["a"], before);
    expect([...after.keys()]).toEqual(["a", "b", "c", "field"]);
    expect([valueOf(after, "a"), valueOf(after, "b"), valueOf(after, "c"), valueOf(after, "field")]).toEqual([20, 40, 41, 61]);
    expect(after.has("x")).toBe(false);
    expect(after.has("e")).toBe(false);
  });
  it("reads unchanged values from the previous results", () => {
    const before = new Map<string, NodeResult>([
      ["a", { ok: true, value: 1, kind: "length" }],
      ["x", { ok: true, value: 999, kind: "length" }],
    ]);
    const g = buildExpressionGraph([fixed("a", 5), fixed("x", 7), formula("e", "x + a")]);
    // x is not among the changed ones, so its previous result (999) is what e uses.
    expect(valueOf(reevaluate(g, ["a"], before), "e")).toBe(1004);
  });
  it("gives the same results as a full evaluation", () => {
    const g = buildExpressionGraph(nodes(33));
    const full = evaluateGraph(g);
    const partial = reevaluate(g, ["a"], evaluateGraph(buildExpressionGraph(nodes(10))));
    for (const [id, r] of partial) expect(r).toEqual(full.get(id));
  });
  it("turns a dependent into an error and back", () => {
    const g1 = buildExpressionGraph([fixed("a", 0), formula("b", "10 mm / a"), formula("c", "b + 1")]);
    const bad = evaluateGraph(g1);
    expect(errorOf(bad, "b").code).toBe("divisionByZero");
    const g2 = buildExpressionGraph([fixed("a", 1), formula("b", "a + 1"), formula("c", "b + 1")]);
    const good = reevaluate(g2, ["a", "b"], bad);
    expect(valueOf(good, "c")).toBe(3);
  });
});

describe("cycles", () => {
  it("names a loop of two", () => {
    const g = buildExpressionGraph([formula("a", "b + 1"), formula("b", "a + 1")]);
    expect(g.order).toEqual([]);
    expect(g.problems).toEqual([{ code: "cycle", ids: ["a", "b"], labels: ["a", "b"] }]);
    const results = evaluateGraph(g);
    expect(errorOf(results, "a")).toMatchObject({ code: "cycle", position: 0, length: 1, args: { cycle: "a → b → a" } });
    expect(errorOf(results, "b")).toMatchObject({ code: "cycle", args: { cycle: "b → a → b" } });
  });
  it("names a value that depends on itself", () => {
    const g = buildExpressionGraph([formula("L", "5 + L")]);
    expect(g.problems).toEqual([{ code: "cycle", ids: ["L"], labels: ["L"] }]);
    expect(errorOf(evaluateGraph(g), "L")).toMatchObject({ code: "cycle", position: 4, length: 1, args: { cycle: "L → L" } });
  });
  it("names the loop but not the values around it", () => {
    const g = buildExpressionGraph([
      fixed("start", 1),
      formula("a", "b + start"),
      formula("b", "c + 1"),
      formula("c", "a + 1"),
      formula("behind", "c * 2"),
      formula("farther", "behind + 1"),
      formula("free", "start + 1"),
    ]);
    const cycles = g.problems.filter((p) => p.code === "cycle");
    expect(cycles).toEqual([{ code: "cycle", ids: ["a", "b", "c"], labels: ["a", "b", "c"] }]);
    expect(g.order).toEqual(["start", "free"]);
    const results = evaluateGraph(g);
    expect(valueOf(results, "free")).toBe(2);
    expect(errorOf(results, "a").args).toEqual({ cycle: "a → b → c → a" });
    expect(errorOf(results, "behind")).toMatchObject({ code: "dependencyFailed", position: 0, length: 1, args: { name: "c" } });
    expect(errorOf(results, "farther")).toMatchObject({ code: "dependencyFailed", args: { name: "behind" } });
    expect(g.cycles.has("behind")).toBe(false);
  });
  it("labels a value by its name, a field by its id", () => {
    const g = buildExpressionGraph([formula("q1", "width + 1", "length", "height"), formula("q2", "height", "length", "width")]);
    expect(g.problems).toEqual([{ code: "cycle", ids: ["q1", "q2"], labels: ["height", "width"] }]);
  });
  it("reports two separate loops", () => {
    const g = buildExpressionGraph([formula("a", "b"), formula("b", "a"), formula("c", "d"), formula("d", "c")]);
    expect(g.problems.filter((p) => p.code === "cycle")).toHaveLength(2);
  });
  it("lists a node in a loop as affected when its member changes, without calculating it", () => {
    const g = buildExpressionGraph([fixed("x", 1), formula("a", "b + x"), formula("b", "a")]);
    const out = reevaluate(g, ["x"], new Map());
    expect([...out.keys()].sort()).toEqual(["a", "b", "x"]);
    expect(errorOf(out, "a").code).toBe("cycle");
    expect(dependentsOf(g, ["x"])).toEqual([]);
  });
});

describe("missing names, bad expressions and duplicates", () => {
  it("reports a missing name at its place and evaluates it as unknown", () => {
    const g = buildExpressionGraph([fixed("a", 1), formula("b", "a + nothing")]);
    expect(g.problems).toEqual([{ code: "missingName", id: "b", name: "nothing", position: 4, length: 7 }]);
    expect(g.order).toEqual(["a", "b"]);
    expect(errorOf(evaluateGraph(g), "b")).toMatchObject({ code: "unknownName", position: 4, args: { name: "nothing" } });
  });
  it("reports an expression that does not parse and blocks what uses it", () => {
    const g = buildExpressionGraph([formula("a", "2 +"), formula("b", "a * 2")]);
    expect(g.problems).toMatchObject([{ code: "parse", id: "a", error: { code: "unexpectedEnd", position: 3 } }]);
    const results = evaluateGraph(g);
    expect(errorOf(results, "a").code).toBe("unexpectedEnd");
    expect(errorOf(results, "b")).toMatchObject({ code: "dependencyFailed", args: { name: "a" } });
  });
  it("lets a value that fails block its dependents but not the others", () => {
    const g = buildExpressionGraph([fixed("a", 1), formula("bad", "a / 0 mm"), formula("uses", "bad + 1"), formula("fine", "a + 1")]);
    const results = evaluateGraph(g);
    expect(errorOf(results, "bad").code).toBe("divisionByZero");
    expect(errorOf(results, "uses").code).toBe("dependencyFailed");
    expect(valueOf(results, "fine")).toBe(2);
  });
  it("keeps the first of two nodes with one name and one of two with one id", () => {
    const g = buildExpressionGraph([fixed("a", 1, "length", "w"), fixed("b", 2, "length", "W"), formula("c", "w"), fixed("a", 9)]);
    expect(g.problems).toEqual([
      { code: "duplicateName", name: "W", ids: ["a", "b"] },
      { code: "duplicateId", id: "a" },
    ]);
    expect(g.nodes.size).toBe(3);
    expect(valueOf(evaluateGraph(g), "c")).toBe(1);
  });
});

describe("large graphs", () => {
  const SIZE = 20000;
  it("orders and evaluates a chain without recursion", () => {
    const started = performance.now();
    const inputs: GraphNodeInput[] = [fixed("n0", 1, "scalar")];
    for (let i = 1; i < SIZE; i++) inputs.push(formula(`n${i}`, `n${i - 1} + 1`, "scalar"));
    inputs.reverse();
    const g = buildExpressionGraph(inputs);
    expect(g.problems).toEqual([]);
    expect(g.order[0]).toBe("n0");
    expect(g.order).toHaveLength(SIZE);
    const results = evaluateGraph(g);
    expect(valueOf(results, `n${SIZE - 1}`)).toBe(SIZE);
    expect(dependentsOf(g, ["n0"])).toHaveLength(SIZE - 1);
    expect(performance.now() - started).toBeLessThan(5000);
  });
  it("finds one big loop", () => {
    const inputs: GraphNodeInput[] = [];
    for (let i = 0; i < SIZE; i++) inputs.push(formula(`n${i}`, `n${(i + 1) % SIZE}`, "scalar"));
    const started = performance.now();
    const g = buildExpressionGraph(inputs);
    const cycles = g.problems.filter((p) => p.code === "cycle");
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.code === "cycle" && cycles[0].ids).toHaveLength(SIZE);
    expect(g.order).toEqual([]);
    expect(errorOf(evaluateGraph(g), "n5").code).toBe("cycle");
    expect(performance.now() - started).toBeLessThan(5000);
  });
  it("handles one value that very many others use", () => {
    const inputs: GraphNodeInput[] = [fixed("base", 2, "scalar")];
    for (let i = 0; i < SIZE; i++) inputs.push(formula(`f${i}`, "base * 2", "scalar", null));
    const g = buildExpressionGraph(inputs);
    expect(dependentsOf(g, ["base"])).toHaveLength(SIZE);
    expect(valueOf(reevaluate(g, ["base"], new Map()), `f${SIZE - 1}`)).toBe(4);
  });
  it("handles an expression with many references", () => {
    const inputs: GraphNodeInput[] = [];
    for (let i = 0; i < 200; i++) inputs.push(fixed(`p${i}`, i, "scalar"));
    inputs.push(formula("sum", Array.from({ length: 200 }, (_, i) => `p${i}`).join("+"), "scalar"));
    const g = buildExpressionGraph(inputs);
    expect(g.nodes.get("sum")?.dependencies).toHaveLength(200);
    expect(valueOf(evaluateGraph(g), "sum")).toBe(19900);
  });
  it("refuses an over-long expression in the graph like anywhere", () => {
    const g = buildExpressionGraph([formula("a", "1+".repeat(600) + "1")]);
    expect(g.problems).toMatchObject([{ code: "parse", error: { code: "tooLong" } }]);
  });
});
