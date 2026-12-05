// Block 2 sketch spike, planegcs part (F): how an associative offset can be written as planegcs equations, and what the
// solver says about it (degrees of freedom, redundant and conflicting rows, convergence, the result after the offset
// distance changes). The source chain is held fixed (constants), so the numbers count only the offset copy.
//
// Formulations:
//   A   curve-wise: an offset line is parallel to its source and its first point lies at distance d from the source line;
//       an offset arc has the source centre (coincident) and radius = source radius + d (difference). Joints of the copy are
//       shared points, as in a drawn chain. An open end lies on the normal of the source end (perpendicular / on the ray from
//       the centre).
//   A+N A, plus at every tangent joint the joint point lies on the source normal there (on the line from the arc centre
//       through the source joint point).
//   B   point-wise at tangent joints: like A+N, but the line's own distance row is dropped wherever both of its ends are
//       tangent joints (the arcs carry d).
// Each constraint has its own tag so the redundant and conflicting lists name it.

#include <Constraints.h>
#include <GCS.h>
#include <Geo.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <functional>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

constexpr double kPi = 3.14159265358979323846;

// planegcs keeps raw pointers into the parameter storage, so it must never reallocate.
class Pool {
public:
    explicit Pool(std::size_t capacity) { values_.reserve(capacity); }
    double* add(double v) {
        if (values_.size() == values_.capacity()) throw std::logic_error("parameter pool full");
        values_.push_back(v);
        return &values_.back();
    }

private:
    std::vector<double> values_;
};

struct Model {
    Pool pool{512};
    GCS::System sys;
    std::vector<double*> unknowns;
    std::vector<std::string> tagNames{"(none)"};
    double* d = nullptr;  // the offset distance, a driving constant

    Model() { sys.debugMode = GCS::NoDebug; }
    double* constant(double v) { return pool.add(v); }
    double* unknown(double v) {
        double* p = pool.add(v);
        unknowns.push_back(p);
        return p;
    }
    GCS::Point fixedPoint(double x, double y) { return GCS::Point(constant(x), constant(y)); }
    GCS::Point freePoint(double x, double y) { return GCS::Point(unknown(x), unknown(y)); }
    int tag(const std::string& name) {
        tagNames.push_back(name);
        return static_cast<int>(tagNames.size()) - 1;
    }
    std::string names(const std::vector<int>& tags) const {
        std::string s;
        for (int t : tags) s += (t >= 0 && t < static_cast<int>(tagNames.size()) ? tagNames[static_cast<std::size_t>(t)] : std::to_string(t)) + "; ";
        return s.empty() ? "-" : s;
    }
};

// A fixed source arc and its offset arc (centre, radius, angles unknown; start and end are the given points).
struct ArcPair {
    GCS::Arc src;
    GCS::Arc off;
};

GCS::Arc fixedArc(Model& m, double cx, double cy, double r, double a0, double a1) {
    GCS::Arc a;
    a.center = m.fixedPoint(cx, cy);
    a.rad = m.constant(r);
    a.startAngle = m.constant(a0);
    a.endAngle = m.constant(a1);
    a.start = m.fixedPoint(cx + r * std::cos(a0), cy + r * std::sin(a0));
    a.end = m.fixedPoint(cx + r * std::cos(a1), cy + r * std::sin(a1));
    return a;
}

GCS::Arc offsetArc(Model& m, const GCS::Arc& src, GCS::Point start, GCS::Point end, double guessD, double jitter) {
    GCS::Arc a;
    a.center = m.freePoint(*src.center.x + jitter, *src.center.y - jitter);
    a.rad = m.unknown(*src.rad + guessD + jitter);
    a.startAngle = m.unknown(*src.startAngle + jitter * 0.01);
    a.endAngle = m.unknown(*src.endAngle - jitter * 0.01);
    a.start = start;
    a.end = end;
    m.sys.addConstraintArcRules(a, m.tag("arc rules"), true);
    return a;
}

struct Outcome {
    int dof = 0;
    std::vector<int> redundant, conflicting;
    int status3 = -1, status5 = -1;
    double err3 = 0.0, err5 = 0.0;
    double ms = 0.0;
    int dofAgain = 0;
    std::vector<int> redundantAgain, conflictingAgain;
    int statusAgain = -1;
};

// Solves with d = 3, then with d = 5 from that result; check() returns the worst deviation from the exact offset.
Outcome run(Model& m, const std::function<double(double)>& check) {
    Outcome o;
    const auto t0 = std::chrono::steady_clock::now();
    m.sys.declareUnknowns(m.unknowns);
    m.sys.initSolution(GCS::DogLeg);
    o.dof = m.sys.dofsNumber();
    m.sys.getRedundant(o.redundant);
    m.sys.getConflicting(o.conflicting);
    o.status3 = m.sys.solve(true, GCS::DogLeg);
    if (o.status3 == GCS::Success) m.sys.applySolution();
    o.err3 = check(3.0);
    *m.d = 5.0;
    m.sys.initSolution(GCS::DogLeg);
    o.status5 = m.sys.solve(true, GCS::DogLeg);
    if (o.status5 == GCS::Success) m.sys.applySolution();
    o.err5 = check(5.0);
    o.ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    // Started again from the solved state (tangent joints now exactly tangent): what the rank check sees then, as at the
    // next solve of an unchanged sketch.
    m.sys.declareUnknowns(m.unknowns);
    m.sys.initSolution(GCS::DogLeg);
    o.dofAgain = m.sys.dofsNumber();
    m.sys.getRedundant(o.redundantAgain);
    m.sys.getConflicting(o.conflictingAgain);
    o.statusAgain = m.sys.solve(true, GCS::DogLeg);
    return o;
}

void report(const char* name, const char* form, const Model& m, const Outcome& o) {
    std::printf("F | %-30s | %-3s | unknowns %3zu | dof %d | redundant %s | conflicting %s | d=3 status %d worst %.1e mm | d=5 status %d worst %.1e mm | %.2f ms\n",
                name, form, m.unknowns.size(), o.dof, m.names(o.redundant).c_str(), m.names(o.conflicting).c_str(), o.status3, o.err3, o.status5,
                o.err5, o.ms);
    std::printf("F |   %-28s | %-3s | again from the solution: dof %d | redundant %s | conflicting %s | status %d\n", "", form, o.dofAgain,
                m.names(o.redundantAgain).c_str(), m.names(o.conflictingAgain).c_str(), o.statusAgain);
}

double distToLine(const GCS::Point& p, const GCS::Point& a, const GCS::Point& b) {
    const double dx = *b.x - *a.x, dy = *b.y - *a.y;
    return std::abs((*p.x - *a.x) * dy - (*p.y - *a.y) * dx) / std::hypot(dx, dy);
}

double dist(const GCS::Point& a, const GCS::Point& b) { return std::hypot(*a.x - *b.x, *a.y - *b.y); }

// ------------------------------------------------------------------------------------------------ cases

// Sharp corners only: open two-line chain (0,0)-(20,0)-(30,10), offset to the left (+y side), and a 20 x 10 rectangle.
void sharpCases() {
    {
        Model m;
        m.d = m.constant(3.0);
        GCS::Point p0 = m.fixedPoint(0, 0), p1 = m.fixedPoint(20, 0), p2 = m.fixedPoint(30, 10);
        GCS::Line s1{}, s2{};
        s1.p1 = p0; s1.p2 = p1;
        s2.p1 = p1; s2.p2 = p2;
        GCS::Point q0 = m.freePoint(0.3, 3.2), q1 = m.freePoint(18.9, 3.4), q2 = m.freePoint(28.0, 12.0);
        GCS::Line o1{}, o2{};
        o1.p1 = q0; o1.p2 = q1;
        o2.p1 = q1; o2.p2 = q2;
        m.sys.addConstraintParallel(s1, o1, m.tag("line1 parallel"), true);
        m.sys.addConstraintP2LDistance(q0, s1, m.d, m.tag("line1 distance"), true);
        m.sys.addConstraintParallel(s2, o2, m.tag("line2 parallel"), true);
        m.sys.addConstraintP2LDistance(q2, s2, m.d, m.tag("line2 distance"), true);
        m.sys.addConstraintPerpendicular(p0, p1, p0, q0, m.tag("start normal"), true);
        m.sys.addConstraintPerpendicular(p1, p2, p2, q2, m.tag("end normal"), true);
        const Outcome o = run(m, [&](double d) {
            return std::max({std::abs(distToLine(q0, p0, p1) - d), std::abs(distToLine(q1, p0, p1) - d), std::abs(distToLine(q1, p1, p2) - d),
                             std::abs(distToLine(q2, p1, p2) - d), std::abs(dist(q0, p0) - d), std::abs(dist(q2, p2) - d)});
        });
        report("open chain 2 lines, sharp", "A", m, o);
    }
    {
        Model m;
        m.d = m.constant(3.0);
        GCS::Point p[4] = {m.fixedPoint(0, 0), m.fixedPoint(20, 0), m.fixedPoint(20, 10), m.fixedPoint(0, 10)};
        GCS::Point q[4] = {m.freePoint(-3.2, -2.9), m.freePoint(23.1, -3.3), m.freePoint(22.8, 13.2), m.freePoint(-2.7, 12.9)};
        GCS::Line s[4], o[4];
        for (int i = 0; i < 4; ++i) {
            s[i].p1 = p[i];
            s[i].p2 = p[(i + 1) % 4];
            o[i].p1 = q[i];
            o[i].p2 = q[(i + 1) % 4];
            m.sys.addConstraintParallel(s[i], o[i], m.tag("side" + std::to_string(i) + " parallel"), true);
            m.sys.addConstraintP2LDistance(q[i], s[i], m.d, m.tag("side" + std::to_string(i) + " distance"), true);
        }
        const Outcome out = run(m, [&](double d) {
            double w = 0.0;
            for (int i = 0; i < 4; ++i) {
                w = std::max(w, std::abs(distToLine(q[i], p[i], p[(i + 1) % 4]) - d));
                w = std::max(w, std::abs(distToLine(q[(i + 1) % 4], p[i], p[(i + 1) % 4]) - d));
            }
            return w;
        });
        report("rectangle 20x10, outward", "A", m, out);
    }
}

// Slot r 5, length 20 (lines y = -5 and y = 5 from x 0 to 20, arcs around (20,0) and (0,0)), offset outward.
void slotCase(char form) {
    Model m;
    m.d = m.constant(3.0);
    const double r = 5.0, g = 3.0, j = 0.2;
    GCS::Arc aR = fixedArc(m, 20, 0, r, -kPi / 2, kPi / 2);
    GCS::Arc aL = fixedArc(m, 0, 0, r, kPi / 2, 1.5 * kPi);
    GCS::Line sB{}, sT{};
    sB.p1 = aL.end; sB.p2 = aR.start;   // (0,-5) -> (20,-5)
    sT.p1 = aR.end; sT.p2 = aL.start;   // (20,5) -> (0,5)
    // Offset joints, slightly off the exact answer.
    GCS::Point qBR = m.freePoint(20 + j, -(r + g) - j), qTR = m.freePoint(20 - j, r + g + j), qTL = m.freePoint(0 + j, r + g - j),
               qBL = m.freePoint(0 - j, -(r + g) + j);
    GCS::Line oB{}, oT{};
    oB.p1 = qBL; oB.p2 = qBR;
    oT.p1 = qTR; oT.p2 = qTL;
    GCS::Arc oR = offsetArc(m, aR, qBR, qTR, g, j);
    GCS::Arc oL = offsetArc(m, aL, qTL, qBL, g, j);
    m.sys.addConstraintP2PCoincident(oR.center, aR.center, m.tag("right arc concentric"), true);
    m.sys.addConstraintP2PCoincident(oL.center, aL.center, m.tag("left arc concentric"), true);
    m.sys.addConstraintDifference(aR.rad, oR.rad, m.d, m.tag("right arc radius + d"), true);
    m.sys.addConstraintDifference(aL.rad, oL.rad, m.d, m.tag("left arc radius + d"), true);
    m.sys.addConstraintParallel(sB, oB, m.tag("bottom parallel"), true);
    m.sys.addConstraintParallel(sT, oT, m.tag("top parallel"), true);
    if (form == 'A' || form == 'N') {
        m.sys.addConstraintP2LDistance(qBL, sB, m.d, m.tag("bottom distance"), true);
        m.sys.addConstraintP2LDistance(qTR, sT, m.d, m.tag("top distance"), true);
    }
    if (form == 'N' || form == 'B') {
        m.sys.addConstraintPointOnLine(qBR, aR.center, aR.start, m.tag("joint BR on normal"), true);
        m.sys.addConstraintPointOnLine(qTR, aR.center, aR.end, m.tag("joint TR on normal"), true);
        m.sys.addConstraintPointOnLine(qTL, aL.center, aL.start, m.tag("joint TL on normal"), true);
        m.sys.addConstraintPointOnLine(qBL, aL.center, aL.end, m.tag("joint BL on normal"), true);
    }
    const Outcome o = run(m, [&](double d) {
        return std::max({std::abs(*oR.rad - r - d), std::abs(*oL.rad - r - d), std::abs(distToLine(qBL, sB.p1, sB.p2) - d),
                         std::abs(distToLine(qBR, sB.p1, sB.p2) - d), std::abs(distToLine(qTL, sT.p1, sT.p2) - d),
                         std::abs(distToLine(qTR, sT.p1, sT.p2) - d), std::abs(*qBR.x - 20), std::abs(*qTL.x)});
    });
    const char* f = form == 'A' ? "A" : form == 'N' ? "A+N" : "B";
    report("slot r5 x 20 (4 tangent joints)", f, m, o);
}

// Open chain: line (0,0)-(10,0), then the arc around (10,5) r 5 from -90 to 90 deg (tangent joint at (10,0)), offset inward (+y).
void lineArcCase(char form) {
    Model m;
    m.d = m.constant(2.0);
    *m.d = 3.0;
    const double j = 0.2;
    GCS::Point p0 = m.fixedPoint(0, 0);
    GCS::Arc a = fixedArc(m, 10, 5, 5, -kPi / 2, kPi / 2);
    GCS::Line s{};
    s.p1 = p0; s.p2 = a.start;
    GCS::Point q0 = m.freePoint(0 + j, 3 - j), qj = m.freePoint(10 - j, 3 + j), qe = m.freePoint(10 + j, 7 - j);
    GCS::Line o{};
    o.p1 = q0; o.p2 = qj;
    // Inward offset of the arc: radius - d (difference written as off - src = -d through a negated constant would need its
    // own parameter; use src - off = d by swapping the arguments).
    GCS::Arc oa = offsetArc(m, a, qj, qe, -3.0, j);
    m.sys.addConstraintP2PCoincident(oa.center, a.center, m.tag("arc concentric"), true);
    m.sys.addConstraintDifference(oa.rad, a.rad, m.d, m.tag("arc radius - d"), true);
    m.sys.addConstraintParallel(s, o, m.tag("line parallel"), true);
    if (form == 'A' || form == 'N') m.sys.addConstraintP2LDistance(q0, s, m.d, m.tag("line distance"), true);
    if (form == 'B') m.sys.addConstraintP2LDistance(q0, s, m.d, m.tag("line distance (open end)"), true);
    m.sys.addConstraintPerpendicular(p0, a.start, p0, q0, m.tag("start normal"), true);
    m.sys.addConstraintPointOnLine(qe, a.center, a.end, m.tag("end on normal"), true);
    if (form == 'N' || form == 'B') m.sys.addConstraintPointOnLine(qj, a.center, a.start, m.tag("joint on normal"), true);
    const Outcome out = run(m, [&](double d) {
        return std::max({std::abs(*oa.rad - (5 - d)), std::abs(distToLine(q0, p0, a.start) - d), std::abs(distToLine(qj, p0, a.start) - d),
                         std::abs(*qj.x - 10), std::abs(*q0.x)});
    });
    const char* f = form == 'A' ? "A" : form == 'N' ? "A+N" : "B";
    report("line + tangent arc, open", f, m, out);
}

// A chain of n offsets of a rectangle (each offset of the previous one), formulation A: how the time grows.
void chainCase(int n) {
    Model m;
    m.d = m.constant(3.0);
    std::vector<std::array<GCS::Point, 4>> rings;
    rings.push_back({m.fixedPoint(0, 0), m.fixedPoint(20, 0), m.fixedPoint(20, 10), m.fixedPoint(0, 10)});
    std::vector<GCS::Line> lines;
    lines.reserve(static_cast<std::size_t>(8 * (n + 1)));
    for (int k = 1; k <= n; ++k) {
        const double g = 3.0 * k, jj = 0.1;
        rings.push_back({m.freePoint(-g + jj, -g), m.freePoint(20 + g, -g + jj), m.freePoint(20 + g - jj, 10 + g), m.freePoint(-g, 10 + g - jj)});
        auto& p = rings[static_cast<std::size_t>(k - 1)];
        auto& q = rings[static_cast<std::size_t>(k)];
        for (int i = 0; i < 4; ++i) {
            GCS::Line s{}, o{};
            s.p1 = p[static_cast<std::size_t>(i)];
            s.p2 = p[static_cast<std::size_t>((i + 1) % 4)];
            o.p1 = q[static_cast<std::size_t>(i)];
            o.p2 = q[static_cast<std::size_t>((i + 1) % 4)];
            lines.push_back(s);
            lines.push_back(o);
            m.sys.addConstraintParallel(lines[lines.size() - 2], lines.back(), m.tag("par"), true);
            m.sys.addConstraintP2LDistance(q[static_cast<std::size_t>(i)], lines[lines.size() - 2], m.d, m.tag("dist"), true);
        }
    }
    const Outcome o = run(m, [&](double d) {
        const auto& q = rings.back();
        return std::abs((*q[1].x - 20) - n * d);
    });
    char name[64];
    std::snprintf(name, sizeof name, "chain of %d rectangle offsets", n);
    std::printf("F | %-30s | A   | unknowns %3zu | dof %d | redundant %zu | d=3 status %d | d=5 status %d worst %.1e mm | %.2f ms\n", name,
                m.unknowns.size(), o.dof, o.redundant.size(), o.status3, o.status5, o.err5, o.ms);
}

}  // namespace

int main() {
    std::printf("Block 2 sketch spike, planegcs part (F: associative offset). status 0 = Success.\n\n");
    sharpCases();
    for (char f : {'A', 'N', 'B'}) slotCase(f);
    for (char f : {'A', 'N', 'B'}) lineArcCase(f);
    for (int n : {1, 5, 20, 50}) chainCase(n);
    return 0;
}
