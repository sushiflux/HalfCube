#include "file/surface_pictures.hpp"

#include "file/checksum.hpp"
#include "file/project_file.hpp"

#include <algorithm>
#include <map>

namespace hc::file {
namespace {

std::optional<PictureHeader> jpegHeader(std::span<const std::uint8_t> file) {
    if (file.size() < 4 || file[0] != 0xFF || file[1] != 0xD8) return std::nullopt;
    std::size_t at = 2;
    // Segments: FF, marker, length of two bytes that counts itself. The frame header comes before the first scan.
    while (at + 4 <= file.size()) {
        if (file[at] != 0xFF) return std::nullopt;
        const std::uint8_t marker = file[at + 1];
        if (marker == 0xFF) {  // fill byte
            ++at;
            continue;
        }
        if (marker == 0x00 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xDA)) return std::nullopt;
        const std::size_t length = (static_cast<std::size_t>(file[at + 2]) << 8) | file[at + 3];
        if (length < 2 || length > file.size() - at - 2) return std::nullopt;
        const bool frame = marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC;
        if (frame) {
            if (marker > 0xC2 || length < 8 || file[at + 4] != 8) return std::nullopt;
            const std::uint8_t parts = file[at + 9];
            if (parts != 1 && parts != 3 && parts != 4) return std::nullopt;
            const std::uint32_t height = (static_cast<std::uint32_t>(file[at + 5]) << 8) | file[at + 6];
            const std::uint32_t width = (static_cast<std::uint32_t>(file[at + 7]) << 8) | file[at + 8];
            if (width == 0 || height == 0) return std::nullopt;
            return PictureHeader{"jpeg", width, height};
        }
        at += 2 + length;
    }
    return std::nullopt;
}

std::string text(std::uint64_t n) { return std::to_string(n); }

} // namespace

std::optional<PictureHeader> pictureHeader(std::span<const std::uint8_t> file) {
    if (const auto png = pngSize(file)) {
        if (png->width == 0 || png->height == 0) return std::nullopt;
        return PictureHeader{"png", png->width, png->height};
    }
    return jpegHeader(file);
}

std::vector<const protocol::SurfacePicture*> picturesOf(const protocol::SurfaceTexture& texture) {
    std::vector<const protocol::SurfacePicture*> out;
    for (const auto* picture : {&texture.color, &texture.roughness, &texture.height})
        if (*picture) out.push_back(&**picture);
    return out;
}

std::optional<SurfacePictureIssue> checkSurfacePictures(const std::vector<const protocol::SurfacePicture*>& pictures) {
    std::map<std::string, const protocol::SurfacePicture*> seen;
    std::uint64_t bytes = 0;
    std::uint64_t pixels = 0;
    for (const protocol::SurfacePicture* p : pictures) {
        if (!isSha256Hex(p->checksum)) return SurfacePictureIssue{.message = "\"" + p->checksum + "\" is no checksum of a picture (64 lowercase hex characters)."};
        const std::string name = "The picture " + p->checksum + " of a surface ";
        const auto [it, first] = seen.emplace(p->checksum, p);
        if (!first) {
            const protocol::SurfacePicture& q = *it->second;
            if (q.type != p->type || q.width != p->width || q.height != p->height || q.bytes != p->bytes)
                return SurfacePictureIssue{.message = name + "is described in two different ways."};
            continue;
        }
        if (p->width < 1 || p->height < 1 || p->bytes < 1) return SurfacePictureIssue{.message = name + "has no size."};
        const std::int64_t side = std::max(p->width, p->height);
        if (side > static_cast<std::int64_t>(protocol::kMaxSurfacePictureSide))
            return SurfacePictureIssue{"surfacePictureSide", static_cast<double>(side), static_cast<double>(protocol::kMaxSurfacePictureSide),
                                       name + "is " + std::to_string(p->width) + " x " + std::to_string(p->height) + " pixels large; at most " +
                                           text(protocol::kMaxSurfacePictureSide) + " pixels wide and high are allowed."};
        if (p->bytes > static_cast<std::int64_t>(protocol::kMaxSurfacePictureBytes))
            return SurfacePictureIssue{"surfacePictureBytes", static_cast<double>(p->bytes), static_cast<double>(protocol::kMaxSurfacePictureBytes),
                                       name + "is " + std::to_string(p->bytes) + " bytes long; at most " + text(protocol::kMaxSurfacePictureBytes) + " are allowed."};
        bytes += static_cast<std::uint64_t>(p->bytes);
        pixels += static_cast<std::uint64_t>(p->width) * static_cast<std::uint64_t>(p->height);
        // Checked in the loop, so the sums cannot run over.
        if (seen.size() > protocol::kMaxSurfacePictures)
            return SurfacePictureIssue{"surfacePictures", static_cast<double>(seen.size()), static_cast<double>(protocol::kMaxSurfacePictures),
                                       "The surfaces have more than " + text(protocol::kMaxSurfacePictures) + " different pictures."};
        if (bytes > protocol::kMaxSurfacePicturesBytes)
            return SurfacePictureIssue{"surfacePicturesBytes", static_cast<double>(bytes), static_cast<double>(protocol::kMaxSurfacePicturesBytes),
                                       "The pictures of the surfaces are more than " + text(protocol::kMaxSurfacePicturesBytes) + " bytes long together."};
        if (pixels > protocol::kMaxSurfacePixels)
            return SurfacePictureIssue{"surfacePixels", static_cast<double>(pixels), static_cast<double>(protocol::kMaxSurfacePixels),
                                       "The pictures of the surfaces have more than " + text(protocol::kMaxSurfacePixels) + " pixels together."};
    }
    return std::nullopt;
}

std::string surfacePictureProblem(const protocol::SurfacePicture& facts, std::span<const std::uint8_t> file) {
    if (file.size() != static_cast<std::uint64_t>(facts.bytes)) return "does not have the length the document says";
    const auto header = pictureHeader(file);
    if (!header) return "is no PNG or JPEG picture";
    if (header->type != facts.type) return "is not of the type the document says";
    if (header->width != static_cast<std::uint64_t>(facts.width) || header->height != static_cast<std::uint64_t>(facts.height))
        return "does not have the size the document says";
    return sha256Hex(file) == facts.checksum ? std::string() : "does not match its checksum";
}

std::string surroundingsProblem(const protocol::Surroundings& facts, std::span<const std::uint8_t> file) {
    if (file.size() != static_cast<std::uint64_t>(facts.bytes)) return "does not have the length the document says";
    const std::string header = "#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y " + std::to_string(facts.height) + " +X " + std::to_string(facts.width) + "\n";
    if (file.size() < header.size() || !std::equal(header.begin(), header.end(), file.begin(), [](char a, std::uint8_t b) { return static_cast<std::uint8_t>(a) == b; }))
        return "is no picture of surroundings of the size the document says";
    return sha256Hex(file) == facts.checksum ? std::string() : "does not match its checksum";
}

} // namespace hc::file
