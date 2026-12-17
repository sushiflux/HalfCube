// Error type of the engine and the cancellation check shared by long-running work.
#pragma once

#include <cstdint>
#include <functional>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>

namespace hc {

// Which size limit was exceeded (error field "limit" with code limit_exceeded); what is a LimitDetail.what value.
struct LimitInfo {
    // An explicit constructor instead of aggregate initialisation: GCC rejects LimitInfo{what, actual, allowed} under
    // -Werror=missing-field-initializers because the optional pattern fields are left out.
    LimitInfo(std::string whatIn, double actualIn, double allowedIn)
        : what(std::move(whatIn)), actual(actualIn), allowed(allowedIn) {}

    std::string what;
    double actual = 0.0;
    double allowed = 0.0;
    // Only with "patternValues": the pattern named, the values one place of it copies, the most places it may have.
    std::optional<std::string> pattern;
    std::optional<std::int64_t> perPlace;
    std::optional<std::int64_t> maxPlaces;
};

// Which part of an answer was too large to be sent (error field "answer" with code answer_too_large); part is an AnswerSize.part value.
struct AnswerSizeInfo {
    std::string part;
    double bytes = 0.0;
    double allowed = 0.0;
};

// A failure with a stable protocol error code (protocol::err::*) and a complete message written by the engine.
// detail carries raw technical text (exception type and text) when there is one. limit, answer, fileFormat and reason fill the
// optional error fields of the same names.
class EngineError : public std::runtime_error {
public:
    EngineError(std::string code, const std::string& message, std::string detail = {});

    const std::string& code() const noexcept { return code_; }
    const std::string& detail() const noexcept { return detail_; }
    const std::optional<LimitInfo>& limit() const noexcept { return limit_; }
    const std::optional<AnswerSizeInfo>& answer() const noexcept { return answer_; }
    const std::optional<std::int64_t>& fileFormat() const noexcept { return fileFormat_; }
    const std::optional<std::string>& reason() const noexcept { return reason_; }

    EngineError& withLimit(LimitInfo limit) {
        limit_ = std::move(limit);
        return *this;
    }
    EngineError& withAnswer(AnswerSizeInfo answer) {
        answer_ = std::move(answer);
        return *this;
    }
    EngineError& withFileFormat(std::int64_t format) {
        fileFormat_ = format;
        return *this;
    }
    EngineError& withReason(std::string reason) {
        reason_ = std::move(reason);
        return *this;
    }

private:
    std::string code_;
    std::string detail_;
    std::optional<LimitInfo> limit_;
    std::optional<AnswerSizeInfo> answer_;
    std::optional<std::int64_t> fileFormat_;
    std::optional<std::string> reason_;
};

// "Type: text" of the exception currently being handled (OCCT Standard_Failure, std::exception or unknown).
// Only call inside a catch block.
std::string describeCurrentException();

// Polled by long-running work; returns true when the work should stop as soon as possible.
using CancelCheck = std::function<bool()>;

// Throws EngineError with code "cancelled" when cancelled() is true. what names the interrupted work.
void throwIfCancelled(const CancelCheck& cancelled, const std::string& what);

} // namespace hc
