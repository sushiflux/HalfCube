#include "file/project_file.hpp"

#include "core/errors.hpp"
#include "file/checksum.hpp"
#include "file/file_errors.hpp"
#include "file/surface_pictures.hpp"
#include "file/zip_reader.hpp"
#include "file/zip_writer.hpp"
#include "generated/branding.hpp"
#include "halfcube/build_info.hpp"

#include <algorithm>
#include <limits>
#include <map>
#include <set>
#include <unordered_set>

namespace hc::file {

namespace err = protocol::err;
using protocol::Json;

namespace {

// Largest integer the UI reads exactly (2^53 - 1); a huge format version in a file is reported as this value.
constexpr std::int64_t kLargestReportedFormat = 9007199254740991;

// SAX pass over the text before the real parse: counts the nesting depth and finds keys that occur twice in one
// object (a normal parser keeps one of them silently, so two readers could see different documents).
class StrictJsonCheck {
public:
    using number_integer_t = Json::number_integer_t;
    using number_unsigned_t = Json::number_unsigned_t;
    using number_float_t = Json::number_float_t;
    using string_t = Json::string_t;
    using binary_t = Json::binary_t;

    bool null() { return true; }
    bool boolean(bool) { return true; }
    bool number_integer(number_integer_t) { return true; }
    bool number_unsigned(number_unsigned_t) { return true; }
    bool number_float(number_float_t, const string_t&) { return true; }
    bool string(string_t&) { return true; }
    bool binary(binary_t&) { return true; }
    bool start_object(std::size_t) { return open(true); }
    bool end_object() { return close(); }
    bool start_array(std::size_t) { return open(false); }
    bool end_array() { return close(); }
    bool key(string_t& k) {
        Frame& f = frames_.back();
        if (!f.keys.insert(k).second) {
            duplicateKey = k;
            return false;
        }
        return true;
    }
    template <class Exception>
    bool parse_error(std::size_t, const std::string&, const Exception& ex) {
        syntaxError = ex.what();
        return false;
    }

    std::size_t tooDeep = 0;  // the first depth past the limit, 0 when the limit held
    std::optional<std::string> duplicateKey;
    std::optional<std::string> syntaxError;

private:
    struct Frame {
        bool object = false;
        std::unordered_set<std::string> keys;
    };
    bool open(bool object) {
        if (frames_.size() + 1 > protocol::kMaxJsonDepth) {
            tooDeep = frames_.size() + 1;
            return false;
        }
        frames_.push_back(Frame{object, {}});
        return true;
    }
    bool close() {
        frames_.pop_back();
        return true;
    }
    std::vector<Frame> frames_;
};

const Json* member(const Json& object, const char* name) {
    const auto it = object.find(name);
    return it == object.end() ? nullptr : &*it;
}

std::span<const std::uint8_t> bytesOf(const std::string& s) {
    return {reinterpret_cast<const std::uint8_t*>(s.data()), s.size()};
}

// A file the history names by its checksum: a mesh file of a meshImport step, the shape file of a cadImport step, a picture of an appearance, the picture
// of the surroundings or the logo of a drawing.
struct NamedFile {
    std::string checksum;
    std::string entry;  // its entry in the container
    const char* noun;   // for messages: "mesh file", "shape file", "picture"
    std::optional<protocol::SurfacePicture> picture{};  // what the document says about a picture
    std::optional<protocol::Surroundings> surroundings{};  // and about the one of the surroundings

    // What the document says about its length; nullopt for a mesh or shape file.
    std::optional<std::uint64_t> length() const {
        if (picture) return static_cast<std::uint64_t>(picture->bytes);
        if (surroundings) return static_cast<std::uint64_t>(surroundings->bytes);
        return std::nullopt;
    }
    // Of a picture: empty when the bytes are what the document says about it, else what is wrong.
    std::string problem(std::span<const std::uint8_t> data) const { return picture ? surfacePictureProblem(*picture, data) : surroundingsProblem(*surroundings, data); }
};

// The pictures the appearances of a history name, each once; their limits are checked. Only the textures are read.
void namedPictures(const Json& history, const char* invalidCode, std::vector<NamedFile>& out) {
    const Json* appearances = member(history, "appearances");
    if (!appearances || !appearances->is_array()) return;
    std::vector<protocol::SurfaceTexture> textures;
    for (std::size_t i = 0; i < appearances->size(); ++i) {
        const Json& a = (*appearances)[i];
        const Json* texture = a.is_object() ? member(a, "texture") : nullptr;
        if (!texture) continue;
        try {
            protocol::read(*texture, textures.emplace_back(), "history.json", "appearances[" + std::to_string(i) + "].texture");
        } catch (const std::bad_alloc&) {
            throw;
        } catch (const std::exception& e) {
            throw EngineError(invalidCode, "A texture of an appearance is not described as it has to be: " + std::string(e.what()));
        }
    }
    std::vector<const protocol::SurfacePicture*> all;
    for (const auto& t : textures)
        for (const auto* p : picturesOf(t)) all.push_back(p);
    if (const auto issue = checkSurfacePictures(all)) {
        if (issue->limit) throwLimit(issue->limit, issue->actual, issue->allowed, issue->message);
        throw EngineError(invalidCode, "history.json: " + issue->message);
    }
    std::set<std::string> seen;
    for (const auto* p : all)
        if (seen.insert(p->checksum).second) out.push_back({p->checksum, textureEntry(*p), "picture", *p});
}

// The picture of the surroundings in the setup of the pictures (HalfCubeDocument.render), when there is one.
void namedSurroundings(const Json& history, const char* invalidCode, std::vector<NamedFile>& out) {
    const Json* render = member(history, "render");
    const Json* at = render && render->is_object() ? member(*render, "surroundings") : nullptr;
    if (!at) return;
    protocol::Surroundings facts;
    try {
        protocol::read(*at, facts, "history.json", "render.surroundings");
    } catch (const std::bad_alloc&) {
        throw;
    } catch (const std::exception& e) {
        throw EngineError(invalidCode, "The picture of the surroundings is not described as it has to be: " + std::string(e.what()));
    }
    if (!isSha256Hex(facts.checksum)) throw EngineError(invalidCode, "history.json: render.surroundings.checksum is no checksum of a picture (64 lowercase hex characters).");
    NamedFile named{facts.checksum, surroundingsEntry(facts.checksum), "picture"};
    named.surroundings = std::move(facts);
    out.push_back(std::move(named));
}

// The logos in the title blocks of the drawings and the pictures on their sheets, each once; one that is a picture of an appearance too is in `out` already. Only the
// descriptions of the pictures are read.
void namedDrawingPictures(const Json& history, const char* invalidCode, std::vector<NamedFile>& out) {
    const Json* drawings = member(history, "drawings");
    if (!drawings || !drawings->is_array()) return;
    const auto refuse = [&](const std::string& what) { throw EngineError(invalidCode, "history.json: " + what); };
    // One entry of the container for every picture: more of them than are allowed cannot be right.
    if (drawings->size() > protocol::kMaxDrawings) refuse("drawings has more than " + std::to_string(protocol::kMaxDrawings) + " entries.");
    std::vector<protocol::SurfacePicture> pictures;
    const auto take = [&](const Json& at, const std::string& path) {
        try {
            protocol::read(at, pictures.emplace_back(), "history.json", path);
        } catch (const std::bad_alloc&) {
            throw;
        } catch (const std::exception& e) {
            refuse("a picture of a drawing is not described as it has to be: " + std::string(e.what()));
        }
    };
    for (std::size_t i = 0; i < drawings->size(); ++i) {
        const Json& d = (*drawings)[i];
        const Json* sheets = d.is_object() ? member(d, "sheets") : nullptr;
        if (!sheets || !sheets->is_array()) continue;
        if (sheets->size() > protocol::kMaxDrawingSheets) refuse("drawings[" + std::to_string(i) + "] has more than " + std::to_string(protocol::kMaxDrawingSheets) + " sheets.");
        for (const Json& sheet : *sheets) {
            if (!sheet.is_object()) continue;
            const std::string where = "drawings[" + std::to_string(i) + "]";
            const Json* title = member(sheet, "title");
            const Json* logo = title && title->is_object() ? member(*title, "logo") : nullptr;
            if (logo) take(*logo, where + " title.logo");
            const Json* list = member(sheet, "pictures");
            if (!list || !list->is_array()) continue;
            if (list->size() > protocol::kMaxDrawingPictures) refuse(where + " has a sheet with more than " + std::to_string(protocol::kMaxDrawingPictures) + " pictures.");
            for (const Json& entry : *list) {
                const Json* picture = entry.is_object() ? member(entry, "picture") : nullptr;
                if (picture) take(*picture, where + " picture");
            }
        }
    }
    // There can be thousands of them, so each is looked up by its checksum. The first one counts, as it did when `out` was searched from its beginning.
    std::map<std::string, std::size_t> known;
    for (std::size_t i = 0; i < out.size(); ++i)
        if (out[i].picture) known.emplace(out[i].checksum, i);
    for (const auto& picture : pictures) {
        if (!isSha256Hex(picture.checksum)) refuse("a picture of a drawing has no checksum (64 lowercase hex characters).");
        if (picture.bytes > static_cast<std::int64_t>(protocol::kMaxDrawingLogoBytes) || std::max(picture.width, picture.height) > static_cast<std::int64_t>(protocol::kMaxDrawingLogoPixels))
            refuse("the picture " + picture.checksum + " of a drawing is larger than " + std::to_string(protocol::kMaxDrawingLogoBytes) + " bytes or " + std::to_string(protocol::kMaxDrawingLogoPixels) + " pixels.");
        const auto [same, fresh] = known.emplace(picture.checksum, out.size());
        if (fresh) {
            out.push_back({picture.checksum, textureEntry(picture), "picture", picture});
            continue;
        }
        const protocol::SurfacePicture& p = *out[same->second].picture;
        if (p.type != picture.type || p.width != picture.width || p.height != picture.height || p.bytes != picture.bytes) refuse("the picture " + picture.checksum + " is described in two different ways.");
    }
}

// The files a history names, each once: those of the meshImport and cadImport steps in the order of the timeline, then the pictures of the
// appearances, the one of the surroundings and those of the drawings. Only the fields type and checksum of the steps are read; everything else of the history is checked when it is computed.
// invalidCode: the error of a step without a usable checksum.
std::vector<NamedFile> namedFiles(const Json& history, const char* invalidCode) {
    std::vector<NamedFile> out;
    const Json* timeline = member(history, "timeline");
    std::set<std::string> seen;
    for (std::size_t i = 0; timeline && timeline->is_array() && i < timeline->size(); ++i) {
        const Json& step = (*timeline)[i];
        if (!step.is_object()) continue;
        const Json* type = member(step, "type");
        const bool mesh = type && *type == protocol::MeshImportFeature{}.type;
        const bool shape = type && *type == protocol::CadImportFeature{}.type;
        if (!mesh && !shape) continue;
        const char* noun = mesh ? "mesh file" : "shape file";
        const Json* checksum = member(step, "checksum");
        if (!checksum || !checksum->is_string() || !isSha256Hex(checksum->get_ref<const std::string&>()))
            throw EngineError(invalidCode, "history.json: timeline[" + std::to_string(i) + "].checksum is no checksum of a " + noun + " (64 lowercase hex characters).");
        const std::string c = checksum->get<std::string>();
        if (seen.insert(c).second) out.push_back({c, mesh ? meshEntry(c) : shapeEntry(c), noun});
    }
    namedPictures(history, invalidCode, out);
    namedSurroundings(history, invalidCode, out);
    namedDrawingPictures(history, invalidCode, out);
    return out;
}

[[noreturn]] void throwMeshTooLong(const std::string& checksum, std::uint64_t bytes) {
    throwLimit("meshBytes", static_cast<double>(bytes), protocol::kMaxMeshBytes,
               "The mesh file " + checksum + " is " + std::to_string(bytes) + " bytes long; at most " + std::to_string(protocol::kMaxMeshBytes) + " are allowed.");
}

// The files of the history out of the ones that were handed over, checked; in the order of the history.
std::vector<MeshFile> meshesToPack(const Json& history, const std::vector<MeshFile>& given) {
    std::set<std::string> checksums;
    for (const MeshFile& m : given) {
        if (!isSha256Hex(m.checksum)) throw EngineError(err::kBadMessage, "document.pack: \"" + m.checksum + "\" is no checksum of a file (64 lowercase hex characters).");
        if (!checksums.insert(m.checksum).second) throw EngineError(err::kBadMessage, "document.pack: the file " + m.checksum + " was sent twice.");
    }
    std::vector<MeshFile> out;
    for (const NamedFile& named : namedFiles(history, err::kBadDocument)) {
        const std::string& checksum = named.checksum;
        const auto it = std::find_if(given.begin(), given.end(), [&](const MeshFile& m) { return m.checksum == checksum; });
        if (it == given.end())
            throw EngineError(err::kBadDocument, "The document names the " + std::string(named.noun) + " " + checksum +
                                                     ", which was not sent with it; the project file would lose it.");
        if (named.length()) {
            if (const std::string problem = named.problem(it->data); !problem.empty())
                throw EngineError(err::kBadMessage, "document.pack: the picture " + checksum + " " + problem + ".");
            out.push_back({checksum, it->data, named.entry});
            continue;
        }
        if (it->data.size() > protocol::kMaxMeshBytes) throwMeshTooLong(checksum, it->data.size());
        if (sha256Hex(it->data) != checksum)
            throw EngineError(err::kBadMessage, "document.pack: the bytes of the " + std::string(named.noun) + " " + checksum + " do not match that checksum.");
        MeshFile packedFile = *it;
        packedFile.entry = named.entry;
        out.push_back(std::move(packedFile));
    }
    return out;
}

// Whether the document has lamps or light groups, a picture of the surroundings, drawings or their projection method, or an appearance with pictures, a clear coat or a glow. Tolerant like
// hasExplodeOffsets.
bool hasSurroundings(const Json& doc) {
    const Json* render = member(doc, "render");
    return render && render->is_object() && render->contains("surroundings");
}
bool hasLights(const Json& doc) { return doc.contains("lamps") || doc.contains("lightGroups"); }
bool hasDrawings(const Json& doc) {
    const Json* settings = member(doc, "settings");
    return doc.contains("drawings") || (settings && settings->is_object() && settings->contains("projection"));
}
bool hasRichSurfaces(const Json& doc) {
    const Json* list = member(doc, "appearances");
    return list && list->is_array() && std::any_of(list->begin(), list->end(), [](const Json& a) {
               return a.is_object() && (a.contains("texture") || a.contains("clearcoat") || a.contains("glow"));
           });
}

// Whether a part or a body of the document has an offset of the exploded view set by hand. Tolerant: what has another shape has none.
bool hasExplodeOffsets(const Json& doc) {
    const auto any = [](const Json* list) {
        return list && list->is_array() && std::any_of(list->begin(), list->end(), [](const Json& entry) { return entry.is_object() && entry.contains("explode"); });
    };
    if (any(member(doc, "occurrences"))) return true;
    const Json* components = member(doc, "components");
    return components && components->is_array() &&
           std::any_of(components->begin(), components->end(), [&](const Json& c) { return c.is_object() && any(member(c, "bodies")); });
}

// The smallest format version that covers the document: a program that does not know one of its newer parts still opens every file without them.
std::int64_t sufficientFormat(const Json& doc) {
    if (hasRichSurfaces(doc) || hasLights(doc) || hasSurroundings(doc) || hasDrawings(doc)) return static_cast<std::int64_t>(protocol::kDocumentFormatSurfaces);
    if (doc.contains("render")) return static_cast<std::int64_t>(protocol::kDocumentFormatRender);
    if (doc.contains("links")) return static_cast<std::int64_t>(protocol::kDocumentFormatLinks);
    if (doc.contains("animations")) return static_cast<std::int64_t>(protocol::kDocumentFormatAnimations);
    if (hasExplodeOffsets(doc)) return static_cast<std::int64_t>(protocol::kDocumentFormatExplode);
    if (doc.contains("joints")) return static_cast<std::int64_t>(protocol::kDocumentFormatJoints);
    return static_cast<std::int64_t>(doc.contains("occurrences") ? protocol::kDocumentFormatOccurrences : protocol::kDocumentFormatPlain);
}

std::string checkedText(const Json& at, const char* name) {
    const Json* v = member(at, name);
    if (!v || !v->is_string()) throwDamaged("A picture in manifest.json has no text \"" + std::string(name) + "\".");
    return v->get<std::string>();
}

// What is said about a picture must be true for its bytes, whichever way it goes: number and sizes first, then the PNG and its checksum. what: who says it.
void checkPictureSize(std::uint64_t bytes, std::uint64_t& sum) {
    if (bytes > protocol::kMaxPictureBytes)
        throwLimit("pictureBytes", static_cast<double>(bytes), protocol::kMaxPictureBytes,
                   "A picture of the project is " + std::to_string(bytes) + " bytes long; at most " + std::to_string(protocol::kMaxPictureBytes) + " are allowed.");
    sum += bytes;
    if (sum > protocol::kMaxPicturesBytes)
        throwLimit("picturesBytes", static_cast<double>(sum), protocol::kMaxPicturesBytes,
                   "The pictures of the project are more than " + std::to_string(protocol::kMaxPicturesBytes) + " bytes long together.");
}

void checkPictureCount(std::size_t count) {
    if (count > protocol::kMaxProjectPictures)
        throwLimit("pictureCount", static_cast<double>(count), protocol::kMaxProjectPictures,
                   "The project has " + std::to_string(count) + " pictures; at most " + std::to_string(protocol::kMaxProjectPictures) + " are allowed.");
}

// Empty when the bytes are the picture that is described.
std::string pictureProblem(const protocol::ProjectPicture& facts, std::span<const std::uint8_t> data) {
    const auto size = pngSize(data);
    if (!size) return "is not a PNG image";
    if (size->width != static_cast<std::uint64_t>(facts.width) || size->height != static_cast<std::uint64_t>(facts.height)) return "does not have the size that is said";
    const std::uint32_t largest = std::max(size->width, size->height);
    if (largest > protocol::kMaxPicturePixels)
        throwLimit("picturePixels", largest, protocol::kMaxPicturePixels, "A picture of the project is wider or higher than " + std::to_string(protocol::kMaxPicturePixels) + " pixels.");
    if (facts.createdAt.size() > 40) return "has a time that is too long";
    return sha256Hex(data) == facts.checksum ? std::string() : "does not match its checksum";
}

Json pictureFacts(const protocol::ProjectPicture& p) {
    Json out = Json::object();
    out["checksum"] = p.checksum;
    out["width"] = p.width;
    out["height"] = p.height;
    out["createdAt"] = p.createdAt;
    out["mood"] = p.mood;
    out["quality"] = p.quality;
    out["samples"] = p.samples;
    out["transparent"] = p.transparent;
    out["stopped"] = p.stopped;
    return out;
}

// ProjectPicture.mood of a picture made with a picture of the surroundings.
constexpr const char* kOwnLight = "own";

// The facts of a picture as the manifest has them, read by the reader of the protocol (its enums and limits).
protocol::ProjectPicture pictureOf(const Json& at) {
    if (!at.is_object()) throwDamaged("A picture in manifest.json is not an object.");
    const std::string checksum = checkedText(at, "checksum");
    if (!isSha256Hex(checksum)) throwDamaged("A picture in manifest.json has no checksum (64 lowercase hex characters).");
    Json whole = at;
    whole["data"] = {{"offset", 0}, {"byteLength", 0}};
    protocol::ProjectPicture out;
    try {
        protocol::read(whole, out, "document.unpack", "picture");
    } catch (const std::bad_alloc&) {
        throw;
    } catch (const std::exception& e) {
        throwDamaged("A picture in manifest.json is not described as it has to be: " + std::string(e.what()));
    }
    return out;
}

std::string manifestText(const std::string& documentId, std::int64_t formatVersion, const std::string& digest, bool withThumbnail, const std::vector<PictureFile>& pictures) {
    // Fixed key order (Json keeps insertion order), two-space indentation and a final newline: the manifest is
    // the same text for the same document and reads well in a diff.
    Json m = Json::object();
    m["format"] = std::string(protocol::kDocumentFormatId);
    m["formatVersion"] = formatVersion;
    m["generator"] = Json::object();
    m["generator"]["name"] = std::string(branding::kName);
    m["generator"]["version"] = std::string(build::kVersionFull);
    m["documentId"] = documentId;
    m["historyDigest"] = digest;
    if (withThumbnail) m["thumbnail"] = kThumbnailEntry;
    for (const PictureFile& p : pictures) m["pictures"].push_back(pictureFacts(p.facts));
    return m.dump(2) + "\n";
}

} // namespace

std::string historyDigest(std::span<const std::uint8_t> history) { return sha256Hex(protocol::kHistoryDigestContext, history); }

std::string meshEntry(const std::string& checksum) { return "meshes/" + checksum + ".bin"; }

std::string shapeEntry(const std::string& checksum) { return "shapes/" + checksum + ".brep"; }

std::string pictureEntry(const std::string& checksum) { return "pictures/" + checksum + ".png"; }

std::string textureEntry(const protocol::SurfacePicture& picture) { return "textures/" + picture.checksum + (picture.type == "png" ? ".png" : ".jpg"); }

std::string surroundingsEntry(const std::string& checksum) { return "surroundings/" + checksum + ".hdr"; }

protocol::Json parseStrictJson(std::span<const std::uint8_t> text, const std::string& fileName, const char* invalidCode) {
    StrictJsonCheck check;
    const bool ok = Json::sax_parse(text.begin(), text.end(), &check);
    if (check.tooDeep)
        throwLimit("jsonDepth", static_cast<double>(check.tooDeep), protocol::kMaxJsonDepth,
                   fileName + " nests arrays and objects deeper than " + std::to_string(protocol::kMaxJsonDepth) + " levels.");
    if (check.duplicateKey)
        throw EngineError(invalidCode, fileName + " has the key \"" + *check.duplicateKey + "\" twice in one object.");
    if (!ok || check.syntaxError)
        throw EngineError(invalidCode, fileName + " is not valid JSON text.", check.syntaxError.value_or(""));
    return Json::parse(text.begin(), text.end());
}

std::optional<PngSize> pngSize(std::span<const std::uint8_t> png) {
    static constexpr std::uint8_t kSignature[8] = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
    // Signature, then the IHDR chunk: length 13, type "IHDR", width and height big-endian.
    if (png.size() < 33 || !std::equal(std::begin(kSignature), std::end(kSignature), png.begin())) return std::nullopt;
    const auto be32 = [&](std::size_t at) {
        return (static_cast<std::uint32_t>(png[at]) << 24) | (static_cast<std::uint32_t>(png[at + 1]) << 16) |
               (static_cast<std::uint32_t>(png[at + 2]) << 8) | static_cast<std::uint32_t>(png[at + 3]);
    };
    if (be32(8) != 13 || png[12] != 'I' || png[13] != 'H' || png[14] != 'D' || png[15] != 'R') return std::nullopt;
    return PngSize{be32(16), be32(20)};
}

PackedProject packProject(std::span<const std::uint8_t> history, std::optional<std::span<const std::uint8_t>> thumbnail,
                          const std::vector<MeshFile>& meshes, const std::vector<PictureFile>& pictures) {
    checkPictureCount(pictures.size());
    std::uint64_t pictureBytes = 0;
    std::set<std::string> pictureNames;
    for (const PictureFile& p : pictures) {
        checkPictureSize(p.data.size(), pictureBytes);
        if (!isSha256Hex(p.facts.checksum)) throw EngineError(err::kBadMessage, "document.pack: a picture has no checksum (64 lowercase hex characters).");
        if (!pictureNames.insert(p.facts.checksum).second) throw EngineError(err::kBadMessage, "document.pack: the picture " + p.facts.checksum + " was sent twice.");
        if (const std::string problem = pictureProblem(p.facts, p.data); !problem.empty())
            throw EngineError(err::kBadMessage, "document.pack: the picture " + p.facts.checksum + " " + problem + ".");
    }
    if (history.size() > protocol::kMaxHistoryBytes)
        throwLimit("historyBytes", static_cast<double>(history.size()), protocol::kMaxHistoryBytes,
                   "The history is " + std::to_string(history.size()) + " bytes long; a project file holds at most " +
                       std::to_string(protocol::kMaxHistoryBytes) + " bytes of history.");
    if (thumbnail) {
        if (thumbnail->size() > protocol::kMaxThumbnailBytes)
            throwLimit("thumbnailBytes", static_cast<double>(thumbnail->size()), protocol::kMaxThumbnailBytes,
                       "The thumbnail is " + std::to_string(thumbnail->size()) + " bytes long; at most " +
                           std::to_string(protocol::kMaxThumbnailBytes) + " are allowed.");
        const auto size = pngSize(*thumbnail);
        if (!size || size->width == 0 || size->height == 0)
            throw EngineError(err::kBadMessage, "document.pack: the thumbnail is not a PNG image (no PNG signature and image header).");
        const std::uint32_t largest = std::max(size->width, size->height);
        if (largest > protocol::kMaxThumbnailPixels)
            throwLimit("thumbnailPixels", largest, protocol::kMaxThumbnailPixels,
                       "The thumbnail is " + std::to_string(size->width) + " x " + std::to_string(size->height) + " pixels; at most " +
                           std::to_string(protocol::kMaxThumbnailPixels) + " pixels wide and high are allowed.");
    }

    const Json doc = parseStrictJson(history, kHistoryEntry, err::kBadDocument);
    if (!doc.is_object()) throw EngineError(err::kBadDocument, "history.json must be a JSON object (the document).");
    const Json* format = member(doc, "format");
    if (!format || !format->is_number_integer())
        throw EngineError(err::kBadDocument, "history.json has no integer field \"format\" (the document format version).");
    const auto formatValue = format->get<std::int64_t>();
    if (formatValue > static_cast<std::int64_t>(protocol::kDocumentFormat))
        throw EngineError(err::kUnsupportedDocument, "The document has format version " + std::to_string(formatValue) +
                                                         ", this engine writes version " + std::to_string(protocol::kDocumentFormat) + ".");
    if (const std::int64_t sufficient = sufficientFormat(doc); formatValue != sufficient)
        throw EngineError(err::kBadDocument, "The document has format version " + std::to_string(formatValue) + "; a project file is written with the smallest version that covers it, here " +
                                                 std::to_string(sufficient) + ".");
    const Json* documentId = member(doc, "documentId");
    if (!documentId || !documentId->is_string() || documentId->get_ref<const std::string&>().empty())
        throw EngineError(err::kBadDocument, "history.json has no non-empty string field \"documentId\".");

    const std::vector<MeshFile> packedMeshes = meshesToPack(doc, meshes);

    PackedProject packed;
    // A rendered picture needs the version that knows its mood.
    const bool ownLight = std::any_of(pictures.begin(), pictures.end(), [](const PictureFile& p) { return p.facts.mood == kOwnLight; });
    packed.formatVersion = pictures.empty() ? formatValue : std::max(formatValue, static_cast<std::int64_t>(ownLight ? protocol::kDocumentFormatSurfaces : protocol::kDocumentFormatRender));
    packed.historyDigest = historyDigest(history);
    const std::string manifest = manifestText(documentId->get<std::string>(), packed.formatVersion, packed.historyDigest, thumbnail.has_value(), pictures);
    if (manifest.size() > protocol::kMaxManifestBytes)
        throwLimit("manifestBytes", static_cast<double>(manifest.size()), protocol::kMaxManifestBytes,
                   "The manifest would be " + std::to_string(manifest.size()) + " bytes long (the document id is too long); at most " +
                       std::to_string(protocol::kMaxManifestBytes) + " are allowed.");

    std::vector<ZipInput> entries;
    entries.push_back(ZipInput{kManifestEntry, bytesOf(manifest), ZipMethod::Stored, 0});
    entries.push_back(ZipInput{kHistoryEntry, history, ZipMethod::Deflate, 6});
    if (thumbnail) entries.push_back(ZipInput{kThumbnailEntry, *thumbnail, ZipMethod::Stored, 0});
    // The fastest level: mesh files are large, and a higher level takes about three times as long to make them hardly any smaller.
    for (const MeshFile& m : packedMeshes) {
        const bool picture = m.entry.starts_with("textures/") || m.entry.starts_with("surroundings/");  // packed already
        entries.push_back(ZipInput{m.entry, m.data, picture ? ZipMethod::Stored : ZipMethod::Deflate, picture ? 0 : 1});
    }
    for (const PictureFile& p : pictures) entries.push_back(ZipInput{pictureEntry(p.facts.checksum), p.data, ZipMethod::Stored, 0});
    // What the reader refuses is never written.
    if (entries.size() > protocol::kMaxProjectEntries)
        throwLimit("entries", static_cast<double>(entries.size()), protocol::kMaxProjectEntries,
                   "The project file would have " + std::to_string(entries.size()) + " entries; at most " + std::to_string(protocol::kMaxProjectEntries) + " are allowed.");
    std::uint64_t unpacked = 0;
    for (const ZipInput& e : entries) unpacked += e.data.size();
    if (unpacked > protocol::kMaxUnpackedBytes)
        throwLimit("unpackedBytes", static_cast<double>(unpacked), protocol::kMaxUnpackedBytes,
                   "The entries of the project file are " + std::to_string(unpacked) + " bytes long together; at most " + std::to_string(protocol::kMaxUnpackedBytes) +
                       " are allowed.");
    packed.file = writeZip(entries);
    if (packed.file.size() > protocol::kMaxProjectFileBytes)
        throwLimit("fileBytes", static_cast<double>(packed.file.size()), protocol::kMaxProjectFileBytes,
                   "The project file would be " + std::to_string(packed.file.size()) + " bytes long; at most " +
                       std::to_string(protocol::kMaxProjectFileBytes) + " are allowed.");
    return packed;
}

UnpackedProject unpackProject(std::span<const std::uint8_t> file) {
    const ZipReader zip(file);

    // 1. The manifest decides whether this is a HalfCube file at all and which format version it has.
    const ZipEntry* manifestEntry = zip.find(kManifestEntry);
    if (!manifestEntry || manifestEntry->directory)
        throwNotAProjectFile("The ZIP container has no manifest.json, so it is not a " + std::string(branding::kName) + " project file.");
    if (manifestEntry->size > protocol::kMaxManifestBytes)
        throwLimit("manifestBytes", manifestEntry->size, protocol::kMaxManifestBytes,
                   "manifest.json unpacks to " + std::to_string(manifestEntry->size) + " bytes; at most " +
                       std::to_string(protocol::kMaxManifestBytes) + " are allowed.");
    const std::vector<std::uint8_t> manifestBytes = zip.extract(*manifestEntry);
    const Json manifest = parseStrictJson(manifestBytes, kManifestEntry, err::kDamagedProjectFile);
    if (!manifest.is_object()) throwNotAProjectFile("manifest.json is not a JSON object, so this is not a " + std::string(branding::kName) + " project file.");
    const Json* format = member(manifest, "format");
    if (!format || !format->is_string() || format->get_ref<const std::string&>() != protocol::kDocumentFormatId)
        throwNotAProjectFile("manifest.json does not carry the " + std::string(branding::kName) + " format id, so this ZIP container is not a " +
                             std::string(branding::kName) + " project file.");

    UnpackedProject out;
    if (const Json* generator = member(manifest, "generator"); generator && generator->is_object())
        if (const Json* version = member(*generator, "version"); version && version->is_string()) out.writtenBy = version->get<std::string>();
    if (const Json* savedAt = member(manifest, "savedAt"); savedAt && savedAt->is_string()) out.savedAt = savedAt->get<std::string>();

    const Json* formatVersion = member(manifest, "formatVersion");
    if (!formatVersion || !(formatVersion->is_number_integer() || formatVersion->is_number_unsigned()))
        throwDamaged("manifest.json has no integer field \"formatVersion\".");
    if (formatVersion->is_number_unsigned()) {
        const auto v = formatVersion->get<std::uint64_t>();
        if (v > protocol::kDocumentFormat) {
            const std::int64_t reported = v > static_cast<std::uint64_t>(kLargestReportedFormat) ? kLargestReportedFormat : static_cast<std::int64_t>(v);
            throw EngineError(err::kNewerFormat, "The file has format version " + std::to_string(v) + "; this " + std::string(branding::kName) +
                                                     " reads up to version " + std::to_string(protocol::kDocumentFormat) + ". It was saved by a newer " +
                                                     std::string(branding::kName) + (out.writtenBy ? " (" + *out.writtenBy + ")" : std::string()) +
                                                     "; update " + std::string(branding::kName) + " to open it.")
                .withFileFormat(reported);
        }
    }
    out.formatVersion = formatVersion->is_number_unsigned() ? static_cast<std::int64_t>(formatVersion->get<std::uint64_t>()) : formatVersion->get<std::int64_t>();
    if (out.formatVersion < 1) throwDamaged("manifest.json names the format version " + std::to_string(out.formatVersion) + ", which does not exist.");

    const Json* digest = member(manifest, "historyDigest");
    if (!digest || !digest->is_string() || !isSha256Hex(digest->get_ref<const std::string&>()))
        throwDamaged("manifest.json has no valid \"historyDigest\" (64 lowercase hex characters).");
    out.historyDigest = digest->get<std::string>();
    const Json* documentId = member(manifest, "documentId");
    if (!documentId || !documentId->is_string()) throwDamaged("manifest.json has no string field \"documentId\".");

    // 2. history.json: exactly the bytes the digest covers, then a strict JSON check.
    const ZipEntry* historyEntry = zip.find(kHistoryEntry);
    if (!historyEntry || historyEntry->directory) throwDamaged("The project file has no history.json.");
    if (historyEntry->size > protocol::kMaxHistoryBytes)
        throwLimit("historyBytes", historyEntry->size, protocol::kMaxHistoryBytes,
                   "history.json unpacks to " + std::to_string(historyEntry->size) + " bytes; at most " +
                       std::to_string(protocol::kMaxHistoryBytes) + " are allowed.");
    out.history = zip.extract(*historyEntry);
    if (historyDigest(out.history) != out.historyDigest)
        throwDamaged("history.json does not match the history digest in manifest.json: the history is damaged or was changed outside " +
                     std::string(branding::kName) + ".");
    const Json doc = parseStrictJson(out.history, kHistoryEntry, err::kDamagedProjectFile);
    if (!doc.is_object()) throwDamaged("history.json is not a JSON object.");
    const Json* docFormat = member(doc, "format");
    // With pictures the file has a newer version than its history needs by itself.
    const Json* pictures = member(manifest, "pictures");
    if (pictures && out.formatVersion < static_cast<std::int64_t>(protocol::kDocumentFormatRender))
        throwDamaged("manifest.json lists pictures, which the format version " + std::to_string(out.formatVersion) + " of the file does not have.");
    const std::int64_t historyFormat = docFormat && (docFormat->is_number_integer() || docFormat->is_number_unsigned()) ? docFormat->get<std::int64_t>() : 0;
    if (historyFormat < 1 || (pictures ? historyFormat > out.formatVersion : historyFormat != out.formatVersion))
        throwDamaged("The format version in history.json differs from the one in manifest.json (" + std::to_string(out.formatVersion) + ").");
    if (sufficientFormat(doc) > std::max(historyFormat, static_cast<std::int64_t>(protocol::kDocumentFormatPlain)))
        throwDamaged(std::string("history.json has ") +
                     (hasRichSurfaces(doc) ? "appearances with pictures, a clear coat or a glow" : hasLights(doc) ? "lamps or light groups" : hasSurroundings(doc) ? "a picture of the surroundings" : hasDrawings(doc) ? "drawings or their projection method" : doc.contains("render") ? "a setup of its pictures" : doc.contains("links") ? "links" : doc.contains("animations") ? "animations" : hasExplodeOffsets(doc) ? "offsets of the exploded view" : doc.contains("joints") ? "joints" : "occurrences") + ", which the format version " + std::to_string(historyFormat) +
                     " of the file does not have.");
    const Json* docId = member(doc, "documentId");
    if (!docId || !docId->is_string() || *docId != *documentId) throwDamaged("The documentId in history.json differs from the one in manifest.json.");

    // 3. The thumbnail, when the manifest names one.
    if (const Json* thumb = member(manifest, "thumbnail")) {
        if (!thumb->is_string()) throwDamaged("The field \"thumbnail\" of manifest.json is not a string.");
        const ZipEntry* entry = zip.find(thumb->get_ref<const std::string&>());
        if (!entry || entry->directory) throwDamaged("manifest.json names a thumbnail that is not in the project file.");
        if (entry->size > protocol::kMaxThumbnailBytes)
            throwLimit("thumbnailBytes", entry->size, protocol::kMaxThumbnailBytes,
                       "The thumbnail unpacks to " + std::to_string(entry->size) + " bytes; at most " +
                           std::to_string(protocol::kMaxThumbnailBytes) + " are allowed.");
        std::vector<std::uint8_t> png = zip.extract(*entry);
        const auto size = pngSize(png);
        if (!size) throwDamaged("The thumbnail of the project file is not a PNG image.");
        const std::uint32_t largest = std::max(size->width, size->height);
        if (largest > protocol::kMaxThumbnailPixels)
            throwLimit("thumbnailPixels", largest, protocol::kMaxThumbnailPixels,
                       "The thumbnail is " + std::to_string(size->width) + " x " + std::to_string(size->height) + " pixels; at most " +
                           std::to_string(protocol::kMaxThumbnailPixels) + " pixels wide and high are allowed.");
        out.thumbnail = std::move(png);
    }

    // 4. The mesh files, shape files and pictures the history names. Others that may lie in the container are not looked at.
    for (const NamedFile& named : namedFiles(doc, err::kDamagedProjectFile)) {
        const std::string& checksum = named.checksum;
        const ZipEntry* entry = zip.find(named.entry);
        if (!entry || entry->directory) throwDamaged("The project file does not have the " + std::string(named.noun) + " " + checksum + ", which its history names.");
        if (named.length() && entry->size != *named.length())
            throwDamaged("The picture " + checksum + " of the project file does not have the length its history says.");
        if (entry->size > protocol::kMaxMeshBytes) throwMeshTooLong(checksum, entry->size);
        std::vector<std::uint8_t> data = zip.extract(*entry);
        if (named.length()) {
            if (const std::string problem = named.problem(data); !problem.empty())
                throwDamaged("The picture " + checksum + " of the project file " + problem + ".");
            out.meshes.emplace_back(checksum, std::move(data));
            continue;
        }
        if (sha256Hex(data) != checksum)
            throwDamaged("The " + std::string(named.noun) + " " + checksum + " of the project file does not match its checksum: it is damaged or was changed outside " +
                         std::string(branding::kName) + ".");
        out.meshes.emplace_back(checksum, std::move(data));
    }

    // 5. The pictures the manifest lists.
    if (pictures) {
        if (!pictures->is_array()) throwDamaged("The field \"pictures\" of manifest.json is not a list.");
        checkPictureCount(pictures->size());
        std::uint64_t sum = 0;
        std::set<std::string> seen;
        for (const Json& at : *pictures) {
            protocol::ProjectPicture facts = pictureOf(at);
            if (facts.mood == kOwnLight && out.formatVersion < static_cast<std::int64_t>(protocol::kDocumentFormatSurfaces))
                throwDamaged("manifest.json lists a picture with a light of its own, which the format version " + std::to_string(out.formatVersion) + " of the file does not have.");
            if (!seen.insert(facts.checksum).second) throwDamaged("manifest.json lists the picture " + facts.checksum + " twice.");
            const ZipEntry* entry = zip.find(pictureEntry(facts.checksum));
            if (!entry || entry->directory) throwDamaged("The project file does not have the picture " + facts.checksum + ", which manifest.json lists.");
            checkPictureSize(entry->size, sum);
            std::vector<std::uint8_t> data = zip.extract(*entry);
            if (const std::string problem = pictureProblem(facts, data); !problem.empty()) throwDamaged("The picture " + facts.checksum + " of the project file " + problem + ".");
            out.pictures.emplace_back(std::move(facts), std::move(data));
        }
    }
    return out;
}

} // namespace hc::file
