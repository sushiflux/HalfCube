#include "sketch/sketch_groups.hpp"

namespace hc::sketch {

std::string ElementGroups::find(const std::string& id) {
    auto it = parent_.find(id);
    if (it == parent_.end()) {
        parent_.emplace(id, id);
        return id;
    }
    if (it->second == id) return id;
    std::string root = find(it->second);
    parent_[id] = root;
    return root;
}

void ElementGroups::join(const std::string& a, const std::string& b) {
    const std::string ra = find(a), rb = find(b);
    if (ra != rb) parent_[ra] = rb;
}

ElementGroups connectedElements(const Sketch& s) {
    ElementGroups g;
    const auto join = [&g](const std::string& a, const std::string& b) {
        if (isReserved(a) || isReserved(b)) return;
        g.join(a, b);
    };
    for (const Line& l : s.lines) {
        join(l.id, l.p1);
        join(l.id, l.p2);
    }
    for (const Circle& c : s.circles) join(c.id, c.center);
    for (const Arc& a : s.arcs)
        for (const std::string* p : {&a.center, &a.start, &a.end}) join(a.id, *p);
    for (const Ellipse& e : s.ellipses)
        for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd}) join(e.id, *p);
    for (const EllipseArc& e : s.ellipseArcs)
        for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd, &e.start, &e.end}) join(e.id, *p);
    for (const Spline& sp : s.splines) {
        for (const std::string& p : sp.poles) join(sp.id, p);
        for (const SplineFit& f : sp.fit) join(sp.id, f.point);
    }
    for (const Conic& c : s.conics)
        for (const std::string* p : {&c.start, &c.apex, &c.end}) join(c.id, *p);
    for (const Text& t : s.texts) {
        join(t.id, t.anchor);
        join(t.id, t.direction);
    }
    for (const Pattern& p : s.patterns) {
        for (const std::string& id : p.sources) join(p.id, id);
        for (const PatternInstance& i : p.instances)
            for (const std::string& id : i.copies) join(p.id, id);
        if (p.kind == PatternKind::Circular) join(p.id, p.center);
    }
    for (const Constraint& c : s.constraints) {
        if (!c.driving) continue;
        for (const std::string& r : c.refs) join(c.id, r);
    }
    return g;
}

} // namespace hc::sketch
