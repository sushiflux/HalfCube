// For the tests of drawing.anchors and drawing.facts: a document built by the model, bodies made by the kernel alone (no step and no timeline, as imported ones),
// and the comparison with the stored answers of tests/fixtures/drawing.
#pragma once

#include "drawing/commands.hpp"
#include "model/shape_tools.hpp"
#include "timeline_support.hpp"

#include <BRep_Tool.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Shape.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <fstream>
#include <map>
#include <memory>
#include <string>
#include <utility>
#include <vector>

namespace hc::testing {

inline Json storedAnswers(const std::string& model) {
    std::ifstream file(std::string(HC_ENGINE_FIXTURES_DIR) + "/../drawing/" + model + ".json", std::ios::binary);
    REQUIRE(file.good());
    return Json::parse(file);
}

// Whether two answers say the same: numbers within 1e-9, everything else exactly. The place of the first difference goes to `where`.
inline bool sameAnswer(const Json& a, const Json& b, std::string& where, const std::string& path = "") {
    if (a.is_number() && b.is_number()) {
        if (std::abs(a.get<double>() - b.get<double>()) <= 1e-9) return true;
    } else if (a.is_object() && b.is_object()) {
        for (const auto& [key, value] : a.items()) {
            if (key == "timeMs") continue;
            if (!b.contains(key)) {
                where = path + "/" + key + " is only in the first";
                return false;
            }
            if (!sameAnswer(value, b[key], where, path + "/" + key)) return false;
        }
        for (const auto& [key, value] : b.items())
            if (!a.contains(key)) {
                where = path + "/" + key + " is only in the second";
                return false;
            }
        return true;
    } else if (a.is_array() && b.is_array()) {
        if (a.size() == b.size()) {
            for (std::size_t i = 0; i < a.size(); ++i)
                if (!sameAnswer(a[i], b[i], where, path + "/" + std::to_string(i))) return false;
            return true;
        }
    } else if (a == b) {
        return true;
    }
    where = path + ": " + a.dump().substr(0, 200) + " against " + b.dump().substr(0, 200);
    return false;
}

template <class Message>
Json jsonOf(const Message& message) {
    Json j{{"type", std::string(Message::kType)}};
    protocol::writeFields(j, message);
    return j;
}

// Bodies as a model.sync leaves them.
class Built {
public:
    virtual ~Built() = default;
    virtual inspect::InspectContext context(CancelCheck cancelled = {}) const = 0;

    protocol::DrawingAnchorsResult anchors(const Json& request, const CancelCheck& cancelled = {}) const {
        protocol::DrawingAnchorsCommand command;
        protocol::parse(request, command);
        return drawing::anchors(command, context(cancelled)).message;
    }
    // The answer to one reference to a body where it was built.
    Json anchor(const std::string& body, Json reference) const {
        if (reference["kind"] != "extent") reference["entry"] = 0;
        return jsonOf(anchors(Json{{"bodies", Json::array({body})}, {"anchors", Json::array({reference})}}))["anchors"][0];
    }
    Json edge(const std::string& body, const std::string& name) const { return anchor(body, Json{{"kind", "edge"}, {"edge", name}}); }
    Json face(const std::string& body, const std::string& name) const { return anchor(body, Json{{"kind", "face"}, {"face", name}}); }
    std::pair<double, double> extent(const std::string& body, const std::string& axis) const {
        const Json r = anchor(body, Json{{"kind", "extent"}, {"axis", axis}});
        REQUIRE(r["state"] == "ok");
        return {r["shape"]["low"].get<double>(), r["shape"]["high"].get<double>()};
    }
    protocol::DrawingFactsResult facts(const std::string& body, const CancelCheck& cancelled = {}) const {
        protocol::DrawingFactsCommand command;
        command.body = body;
        return drawing::facts(command, context(cancelled)).message;
    }
};

// The bodies of a document.
class Part : public Built {
public:
    explicit Part(const Json& document) { syncModel(model_, document, 1); }
    // The document as it is after a change.
    void change(const Json& document) { syncModel(model_, document, ++revision_); }
    inspect::InspectContext context(CancelCheck cancelled = {}) const override { return model_.inspectContext("drawing", std::move(cancelled)); }

private:
    mutable model::Model model_;
    std::int64_t revision_ = 1;
};

// One body b1 of the kernel, its parts named F1.., E1.., V1.. in the order the kernel lists them.
class Loose : public Built {
public:
    explicit Loose(const TopoDS_Shape& shape) {
        shape_.shape = shape;
        name(TopAbs_FACE, "F", shape_.faces);
        name(TopAbs_EDGE, "E", shape_.edges);
        name(TopAbs_VERTEX, "V", shape_.vertices);
        display_.info.meshKey = "key";
    }
    explicit Loose(std::shared_ptr<const mesh::TriangleMesh> mesh) {
        shape_.mesh = std::move(mesh);
        display_.info.meshKey = "key";
        protocol::BodyFace face;
        face.name = "f1:mesh";
        display_.info.faces.push_back(face);
    }
    inspect::InspectContext context(CancelCheck cancelled = {}) const override {
        std::map<std::string, inspect::BuiltBody> bodies;
        bodies.emplace("b1", inspect::BuiltBody{"b1", &shape_, &display_});
        return inspect::InspectContext("drawing", std::move(bodies), 1, model::DisplayAccuracy::Normal, std::move(cancelled));
    }
    protocol::DrawingFactsResult facts(const CancelCheck& cancelled = {}) const { return Built::facts("b1", cancelled); }

private:
    void name(TopAbs_ShapeEnum kind, const std::string& letter, std::vector<model::Named>& list) const {
        model::detail::ShapeMap all;
        TopExp::MapShapes(shape_.shape, kind, all);
        for (int i = 1; i <= all.Extent(); ++i) list.push_back({letter + std::to_string(i), all.FindKey(i)});
    }

    model::BodyShape shape_;
    model::MeshedBody display_;
};

// The code of the EngineError a call ends with, "" when it does not.
template <class Call>
std::string codeOfError(const Call& call) {
    try {
        call();
    } catch (const EngineError& e) {
        return e.code();
    }
    return {};
}

} // namespace hc::testing
