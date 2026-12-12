// Float32 buffers of model coordinates relative to a Float64 origin near their own points (BodyMesh.origin and the other origin
// fields of the protocol, constant localOriginFreeMm). A float32 holds about seven digits: at 500 000 mm a model coordinate keeps
// only 1/32 mm, while the same point relative to the centre of its part keeps a few nanometres. The points are collected in
// 64-bit floats, the origin is taken from their bounding box, and each value is rounded once to float32 as (point - origin).
#pragma once

#include "generated/protocol.hpp"

#include <gp_Pnt.hxx>

#include <algorithm>
#include <cmath>
#include <initializer_list>
#include <limits>
#include <vector>

namespace hc::model {

// The origin on one axis of points whose coordinates on it run from lo to hi: 0 while both stay within localOriginFreeMm of the
// model origin (a float32 there is exact to below 0.5 um, and buffers near the origin stay what they were), otherwise the centre
// rounded to a whole mm. An empty range (lo > hi) gives 0.
inline double localOriginAxis(double lo, double hi) {
    if (!(lo <= hi)) return 0.0;
    const double free = protocol::kLocalOriginFreeMm;
    if (std::abs(lo) <= free && std::abs(hi) <= free) return 0.0;
    return std::round(0.5 * lo + 0.5 * hi);
}

// xyz triples collected in 64-bit floats, with their bounding box.
class LocalPoints {
public:
    void reserve(std::size_t points) { xyz_.reserve(points * 3); }

    void add(double x, double y, double z) {
        xyz_.push_back(x);
        xyz_.push_back(y);
        xyz_.push_back(z);
        const double c[3] = {x, y, z};
        for (int i = 0; i < 3; ++i) {
            lo_[i] = std::min(lo_[i], c[i]);
            hi_[i] = std::max(hi_[i], c[i]);
        }
    }
    void add(const gp_Pnt& p) { add(p.X(), p.Y(), p.Z()); }

    // Number of points.
    std::size_t size() const { return xyz_.size() / 3; }
    const std::vector<double>& xyz() const { return xyz_; }

    // The origin of these points alone (localOriginAxis per axis).
    protocol::Vec3 origin() const { return originOf({this}); }

    // One origin for several buffers that share it (BodyMesh positions and edgePoints): from the bounding box of all their points.
    static protocol::Vec3 originOf(std::initializer_list<const LocalPoints*> sets) {
        double lo[3], hi[3];
        for (int i = 0; i < 3; ++i) {
            lo[i] = std::numeric_limits<double>::infinity();
            hi[i] = -std::numeric_limits<double>::infinity();
        }
        for (const LocalPoints* s : sets)
            for (int i = 0; i < 3; ++i) {
                lo[i] = std::min(lo[i], s->lo_[i]);
                hi[i] = std::max(hi[i], s->hi_[i]);
            }
        protocol::Vec3 o;
        o.x = localOriginAxis(lo[0], hi[0]);
        o.y = localOriginAxis(lo[1], hi[1]);
        o.z = localOriginAxis(lo[2], hi[2]);
        return o;
    }

    // The points relative to `origin`, each coordinate computed in 64 bits and rounded once to float32.
    std::vector<float> relativeTo(const protocol::Vec3& origin) const {
        std::vector<float> out(xyz_.size());
        const double o[3] = {origin.x, origin.y, origin.z};
        for (std::size_t k = 0; k + 2 < xyz_.size(); k += 3)
            for (std::size_t c = 0; c < 3; ++c) out[k + c] = static_cast<float>(xyz_[k + c] - o[c]);
        return out;
    }

private:
    std::vector<double> xyz_;
    double lo_[3] = {std::numeric_limits<double>::infinity(), std::numeric_limits<double>::infinity(), std::numeric_limits<double>::infinity()};
    double hi_[3] = {-std::numeric_limits<double>::infinity(), -std::numeric_limits<double>::infinity(), -std::numeric_limits<double>::infinity()};
};

} // namespace hc::model
