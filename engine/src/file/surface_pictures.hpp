// The picture files the appearances of a document name (protocol: SurfacePicture): what their headers say, and the limits all of them have to keep.
// The pixels are never unpacked here. The same for the picture of the surroundings (protocol: Surroundings).
#pragma once

#include "generated/protocol.hpp"

#include <cstdint>
#include <optional>
#include <span>
#include <string>
#include <vector>

namespace hc::file {

// Type and size of a picture from its header.
struct PictureHeader {
    std::string type;  // as SurfacePicture.type
    std::uint32_t width = 0;
    std::uint32_t height = 0;
};

// The header of a PNG or JPEG file; nullopt for everything else, also for kinds of JPEG that common decoders cannot show (lossless, arithmetic
// coding, more than 8 bits).
std::optional<PictureHeader> pictureHeader(std::span<const std::uint8_t> file);

// What is wrong with the pictures a document names. limit: the name in LimitDetail.what when it is a limit, else null.
struct SurfacePictureIssue {
    const char* limit = nullptr;
    double actual = 0.0;
    double allowed = 0.0;
    std::string message;
};

// Checks the facts the document gives: every picture for itself, that one checksum always has the same facts, and the limits of all different
// ones together.
std::optional<SurfacePictureIssue> checkSurfacePictures(const std::vector<const protocol::SurfacePicture*>& pictures);

// Empty when the bytes are the picture the document describes, else what is wrong ("does not match its checksum").
std::string surfacePictureProblem(const protocol::SurfacePicture& facts, std::span<const std::uint8_t> file);

// The same for the picture of the surroundings, which has one header only (protocol: Surroundings). Its rows are not unpacked.
std::string surroundingsProblem(const protocol::Surroundings& facts, std::span<const std::uint8_t> file);

// The pictures of a texture that are there.
std::vector<const protocol::SurfacePicture*> picturesOf(const protocol::SurfaceTexture& texture);

} // namespace hc::file
