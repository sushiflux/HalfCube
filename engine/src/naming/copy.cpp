#include "naming/copy.hpp"

#include "core/errors.hpp"
#include "model/shape_tools.hpp"

#include <BRepBuilderAPI_Transform.hxx>
#include <Standard_Failure.hxx>

namespace hc::naming {

std::string copyName(const std::string& name, const std::string& copy) {
    if (copy.empty() || copy.find_first_of("@#:") != std::string::npos)
        throw EngineError(protocol::err::kInternal, "The copy word \"" + copy + "\" for " + name + " is empty or holds '@', '#' or ':'.");
    return name + "@" + copy;
}

model::BodyShape transformedCopy(const model::BodyShape& source, const gp_Trsf& trsf, const std::string& copy, const std::string& step) {
    model::BodyShape out;
    out.history.step = step;
    try {
        // copy = true: the geometry is transformed, not only placed, so the copy is independent of the source.
        BRepBuilderAPI_Transform transform(source.shape, trsf, true);
        if (!transform.IsDone()) throw EngineError(protocol::err::kInternal, "Step " + step + ": the kernel did not make copy " + copy + ".");
        out.shape = transform.Shape();
        const auto carry = [&](const std::vector<model::Named>& from, std::vector<model::Named>& to) {
            for (const model::Named& n : from) {
                const TopoDS_Shape image = transform.ModifiedShape(n.shape);
                if (image.IsNull())
                    throw EngineError(protocol::err::kInternal, "Step " + step + ": " + n.name + " has no image in copy " + copy + ".");
                // The curve of an edge and the axis of a round face are transformed with it, so the copy runs along them as the part does.
                to.push_back({copyName(n.name, copy), image, n.against});
                for (const std::string& name : n.absorbed) to.back().absorbed.push_back(copyName(name, copy));
                out.history.entries.push_back({n.name, "generated", {to.back().name}});
            }
        };
        carry(source.faces, out.faces);
        carry(source.edges, out.edges);
        carry(source.vertices, out.vertices);
    } catch (const Standard_Failure&) {
        throw EngineError(protocol::err::kInternal, "Step " + step + ": the kernel did not make copy " + copy + " (" + model::detail::describeFailure() + ").");
    }
    return out;
}

} // namespace hc::naming
