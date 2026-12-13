// Step kinds that are registered but not built yet. Each is registered from its own file (revolve.cpp,
// primitive.cpp ...), so a document with such a step loads: checkDocument runs the structural checks every step of the kind
// must pass (the bodies it creates and changes, its sketches, its references), and the rebuild reports the step as failed
// with unsupported_feature, naming it. A failed step leaves every body as it was, so later steps that need its bodies or its
// datum fail with upstream_failed as after any other failed step. A kind that is built replaces its stub in the same file
// and keeps (and extends) the checks.
#pragma once

#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "generated/protocol.hpp"

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

class StubKind : public FeatureKind {
public:
    // The key: the type and the step as stored. The step always fails the same way, so nothing it reads needs to be in it.
    StepKey key(const protocol::Feature& f, const StepContext& ctx) const override;
    // Always state error with unsupported_feature naming the step.
    StepOutcome build(const protocol::Feature& f, const StepContext& ctx, const Resolved* resolved) const override;

protected:
    // How messages name a step of the kind ("Revolution") and the kind in the plural ("revolutions").
    virtual const char* label() const = 0;
    virtual const char* plural() const = 0;
};

// ------------------------------------------------------------------------------------------------ shared checks

// The profiles of a step: at least one, each in a sketch earlier in the timeline. where: the path of the list
// ("document.timeline[4].profiles").
void checkProfiles(const std::vector<protocol::ProfileRef>& profiles, DocumentScan& scan, const std::string& where, const std::string& step);
std::vector<std::string> profileNeeds(const std::vector<protocol::ProfileRef>& profiles);

// A list of references of one kind (checkGeomRef for each, at where[i]); atLeast: the fewest the list may have.
void checkGeomRefs(const std::vector<protocol::GeomRef>& refs, GeomWant want, DocumentScan& scan, const std::string& where, const std::string& step,
                   std::size_t atLeast = 1, bool allowProjected = false);
void addGeomNeeds(const protocol::GeomRef& ref, const StepContext& ctx, std::vector<std::string>& out);
void addGeomNeeds(const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, std::vector<std::string>& out);

// A face, edge or vertex of a body named by its persistent name: the body is created by an earlier step and the name is not
// empty.
void checkBodyPart(const std::string& body, const std::string& name, DocumentScan& scan, const std::string& where, const std::string& step);
void addPartNeeds(const std::string& body, const std::string& name, const StepContext& ctx, std::vector<std::string>& out);

// A body the step changes without a BodyOperation (rib, web, emboss, hole, thread): an earlier step creates it.
void checkChangedBody(const std::string& body, DocumentScan& scan, const std::string& where, const std::string& step);

// The plane of a primitive or a coil (PlaneRef): an origin plane, a face of a body an earlier step creates, or an earlier
// constructionPlane step, with a finite up direction that is not zero.
void checkPlaneRef(const protocol::PlaneRef& plane, DocumentScan& scan, const std::string& where, const std::string& step);
void addPlaneNeeds(const protocol::PlaneRef& plane, const StepContext& ctx, std::vector<std::string>& out);

// The objects of a pattern or a mirror: at least one, each a body an earlier step creates (source "bodies") or an earlier
// step (source "steps").
void checkObjects(const std::string& source, const std::vector<std::string>& objects, DocumentScan& scan, const std::string& where, const std::string& step);
void addObjectNeeds(const std::string& source, const std::vector<std::string>& objects, const StepContext& ctx, std::vector<std::string>& out);

} // namespace hc::features
