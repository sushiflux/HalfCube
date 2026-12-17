// The results of a timeline's steps as bytes, so that the next opening of the same document does not build them again.
//
// What is in it: for every step whose result holds shapes, the bodies with their names and display meshes, the tool bodies later steps may ask
// for, the status, and which of the other results it was built from. Steps that only publish numbers (sketches, planes, axes) are left out:
// they are built again, which is quick. So is a step that brings in a file, and everything that was built on it.
//
// A result is found by the hash of its key (features::StepKey), the text that holds everything the step was made from; the text itself, which
// has names the user gave, is not in the bytes. So a step that changed since never gets an old result: it has another key.
//
// The bytes come from outside and are checked as such: every count and index against what is there, every name against its part, every buffer
// of a mesh against its block, every body by the kernel's own check. Whatever is wrong, the steps are simply built.
#pragma once

#include "core/errors.hpp"
#include "model/model.hpp"

#include <cstddef>
#include <cstdint>
#include <span>
#include <string>
#include <vector>

namespace hc::cache {

// The result of one step as it was saved: no key and no serials of its own.
struct SavedStep {
    std::string id;
    std::string keyHash;        // CachedStep::keyHash
    std::string reportKeyHash;  // features::hashOfKey of CachedStep::reportKey
    model::CachedStep step;
    std::vector<std::size_t> builtFrom;  // places in the list of the saved results with shapes this one shares parts with
    std::uint64_t serial = 0;            // the serial the model gave it when it took it over, 0 before
};

// Which of these entries can be saved: built without shapes of a step that cannot. Same order.
std::vector<const model::CachedStep*> savable(const std::vector<const model::CachedStep*>& entries);

// The entries as bytes (those `savable` leaves; saved: how many). Throws EngineError(cancelled) when `cancelled` answers true.
std::vector<std::uint8_t> saveSteps(const std::vector<const model::CachedStep*>& entries, const CancelCheck& cancelled, std::size_t& saved);

// The results in the bytes. Throws EngineError(bad_message) when they are not what saveSteps of this engine build wrote.
std::vector<SavedStep> loadSteps(std::span<const std::uint8_t> bytes, const CancelCheck& cancelled);

} // namespace hc::cache
