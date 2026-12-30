"""Builds the shipped surfaces with a pattern: app/src/materials/surfaces/ (pictures and surfaces.json).

    python scripts/materials/build_surfaces.py <raw folder> [--out <folder>] [--only key,key]

<raw folder> holds textures.json (the asset list of api.polyhaven.com), source.json (address and checksum of every file) and
textures/<asset>/{diffuse,rough,displacement}.jpg in 1K. Nothing is downloaded here. The other pictures are drawn by this script. All of them repeat without a
seam: whatever is filtered is filtered around the edge, whatever is drawn is drawn on a ring. The same input gives the same pictures (fixed random seeds).

Needs Python 3.12 or newer with numpy, scipy and Pillow. The pictures of the balls on the tiles come from surface-balls.ts afterwards.

How a surface is stored: a colour picture replaces the plain colour, so every colour of a wood or leather has its own colour picture; the height and roughness
pictures are shared between the colours. A metal or plastic with one even colour has no colour picture at all, only its colour value.
"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

sys.dont_write_bytecode = True  # no __pycache__ beside the sources

from surfaces_data import GROUPS, SURFACES

SIZE = 1024
ACCESSED = "2026-12-24"
CC0 = "CC0-1.0"

# ---- colour ------------------------------------------------------------------------------------------------------------------------------


def to_linear(v):
    v = np.asarray(v, float)
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def to_srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)


def colour(text):
    """#rrggbb as linear values."""
    return to_linear([int(text[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def luminance(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722])


# ---- pictures on a ring ------------------------------------------------------------------------------------------------------------------


def blur(a, sigma):
    return gaussian_filter(a, sigma, mode="wrap")


def unit(a):
    """Mean 0, spread 1."""
    return (a - a.mean()) / (a.std() + 1e-9)


def span(a, low=0.5, high=99.5):
    """0 to 1 between two percentiles."""
    lo, hi = np.percentile(a, [low, high])
    return np.clip((a - lo) / (hi - lo + 1e-9), 0, 1)


def noise(seed, sigma, size=SIZE):
    """Even noise of one grain size (pixels), mean 0, spread 1; sigma may be (down, across)."""
    return unit(blur(np.random.default_rng(seed).standard_normal((size, size)), sigma))


def clouds(seed, largest, octaves=5, fall=0.55):
    """Noise of several grain sizes, the largest first."""
    return unit(sum(fall**i * noise(seed + i, max(largest / 2**i, 0.6)) for i in range(octaves)))


def resized(image, width, height):
    """Resized together with a border from the opposite side, so that the picture still repeats without a seam."""
    if image.size == (width, height):
        return image
    w, h = image.size
    b = 16
    ringed = Image.fromarray(np.pad(np.asarray(image), [(b, b), (b, b)] + ([(0, 0)] if image.mode == "RGB" else []), mode="wrap"))
    return ringed.resize((width, height), Image.Resampling.LANCZOS, box=(b, b, b + w, b + h))


def even(a, sigma, keep=0.25):
    """Takes most of the large light and dark patches out, so a repeated picture does not show as a chequerboard."""
    low = blur(a, sigma)
    return a - (1 - keep) * (low - low.mean())


def grid():
    y, x = np.mgrid[0:SIZE, 0:SIZE]
    return (x + 0.5) / SIZE, (y + 0.5) / SIZE


def cells(seed, count, nearest=2, jitter_grid=False):
    """Distance to and number of the nearest random points on the ring (in parts of the picture)."""
    rng = np.random.default_rng(seed)
    if jitter_grid:
        n = round(math.sqrt(count))
        gy, gx = np.mgrid[0:n, 0:n]
        points = (np.stack([gx, gy], -1).reshape(-1, 2) + 0.5 + rng.uniform(-0.42, 0.42, (n * n, 2))) / n
    else:
        points = rng.random((count, 2))
    x, y = grid()
    distance, index = cKDTree(points % 1, boxsize=1).query(np.stack([x, y], -1).reshape(-1, 2), k=nearest, workers=-1)
    return distance.reshape(SIZE, SIZE, nearest), index.reshape(SIZE, SIZE, nearest), len(points), rng


# ---- photographed surfaces ---------------------------------------------------------------------------------------------------------------


class Raw:
    """One asset of the raw folder."""

    def __init__(self, folder, name):
        self.folder, self.name = Path(folder) / "textures" / name, name
        entry = json.loads((Path(folder) / "textures.json").read_text(encoding="utf8"))[name]
        files = json.loads((Path(folder) / "source.json").read_text(encoding="utf8"))
        for file in self.folder.glob("*.jpg"):
            wanted = files[f"textures/{name}/{file.name}"]["md5"]
            if hashlib.md5(file.read_bytes()).hexdigest() != wanted:
                raise SystemExit(f"{file} is not the file of source.json (checksum).")
        self.millimetres = [round(v) for v in entry["dimensions"]]
        self.source = {"origin": "Poly Haven", "title": entry["name"].strip(), "author": ", ".join(entry["authors"]), "url": f"https://polyhaven.com/a/{name}", "licence": CC0, "accessed": ACCESSED}

    def _open(self, role, mode):
        return resized(Image.open(self.folder / f"{role}.jpg").convert(mode), SIZE, SIZE)

    def colour(self):
        return to_linear(np.asarray(self._open("diffuse", "RGB"), float) / 255)

    def value(self, role):
        return np.asarray(self._open(role, "L"), float) / 255


def tones(raw, dark, light, contrast=1.0, sigma=90, keep=0.25, own=0.0):
    """The drawing of a wood between two colours; `own` keeps a part of the hue differences of the photograph."""
    rgb = raw.colour()
    t = span(even(np.log(luminance(rgb) + 1e-3), sigma, keep))
    t = np.clip(0.5 + (t - 0.5) * contrast, 0, 1)[..., None]
    out = np.exp(np.log(colour(dark)) * (1 - t) + np.log(colour(light)) * t)
    if own:
        hue = rgb / luminance(rgb)[..., None]
        out = out * (hue / hue.mean((0, 1))) ** own
    return out


def dyed(raw, target, contrast=1.0, sigma=60, keep=0.2, own=0.35):
    """The light and dark of a leather or fabric in another colour."""
    rgb = raw.colour()
    light = luminance(rgb)
    detail = even(np.log(light + 1e-3), sigma, keep)
    hue = rgb / light[..., None]
    return colour(target) * np.exp((detail - detail.mean()) * contrast)[..., None] * (hue / hue.mean((0, 1))) ** own


def pores(raw, sigma=14):
    """A height picture from the drawing of a wood: the dark pores lie lower. For assets whose own height picture is empty."""
    l = np.log(luminance(raw.colour()) + 1e-3)
    return span(-np.maximum(blur(l, sigma) - l, 0), 1, 90)


# ---- drawn surfaces ----------------------------------------------------------------------------------------------------------------------


def brushed():
    """Fine straight lines across, of different length."""
    lines = sum(w * noise(s, (down, along)) for s, w, down, along in [(11, 1.0, 0.55, 90), (12, 0.8, 0.7, 45), (13, 0.55, 1.3, 160), (14, 0.35, 2.6, 220)])
    lines = unit(even(lines, (30, 1), 0.2))
    height = span(lines, 0.2, 99.8)
    rough = np.clip(0.3 + 0.045 * unit(noise(15, (0.7, 60)) + 0.6 * noise(16, (2.4, 200))), 0.12, 0.6)
    return {"height": height, "roughness": rough}


def blasted():
    """Bead-blasted metal: small round dents side by side."""
    height = span(noise(21, 1.5) + 0.55 * noise(22, 2.8) + 0.18 * noise(23, 6))
    return {"height": height}


def knurled(across=16, down=9):
    """Diamond knurling: two sets of grooves crossing at about 60 degrees, with flattened tips."""
    x, y = grid()

    def ridge(phase):
        return 1 - np.abs(2 * (phase % 1) - 1)

    a, b = ridge(across * x + down * y), ridge(across * x - down * y)
    tip = np.minimum(np.minimum(a, b) * 1.25, 1)
    height = blur(np.clip(tip + 0.012 * noise(31, 1.2), 0, 1), 1.1)
    rough = np.clip(0.3 + 0.16 * (1 - span(height)) + 0.02 * noise(32, 1.0), 0, 1)
    return {"height": height, "roughness": rough}


def moulded():
    """The fine grain of moulded plastic housings: rounded islands with narrow valleys."""
    d, _, _, _ = cells(41, 5200, 2, True)
    island = np.minimum((d[..., 1] - d[..., 0]) * math.sqrt(5200) * 1.9, 1)
    height = span(blur(island, 1.6) + 0.10 * noise(42, 1.4) + 0.16 * noise(43, 7))
    return {"height": height}


def carbon(tows=24):
    """Twill weave 2/2: every bundle runs over two and under two, each row one step further. The bundles catch the light differently by their direction."""
    x, y = grid()
    u, v = x * tows, y * tows
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    upright = ((i + j) % 4) < 2
    across = np.where(upright, u % 1, v % 1) - 0.5
    # position along the visible piece, which is two bundles long: -1 to 1
    along = np.where(upright, (v + i) % 4, (u + j - 2) % 4) - 1
    fibre_up = noise(51, (60, 0.6))
    fibre_flat = noise(52, (0.6, 60))
    fibre = np.where(upright, fibre_up, fibre_flat)
    rng = np.random.default_rng(53)
    each = np.where(upright, rng.normal(0, 1, tows)[i % tows], rng.normal(0, 1, tows)[j % tows])
    crown = np.sqrt(np.clip(1 - (2 * across) ** 2 * 0.92, 0, 1)) * (0.72 + 0.28 * np.cos(np.clip(along, -1, 1) * math.pi / 2))
    light = np.where(upright, 0.052, 0.013) * np.exp(0.20 * fibre + 0.08 * each) * (0.42 + 0.58 * crown)
    colours = blur(light, 0.5)[..., None] * np.array([0.97, 1.0, 1.05])
    return {"colour": colours, "height": span(blur(crown + 0.03 * fibre, 0.7), 0, 100)}


def cork():
    """Pressed cork: grains of many browns, dark joints and a few dark crumbs."""
    d, index, count, rng = cells(61, 2600, 2)
    x, y = grid()
    which = index[..., 0]
    joint = np.clip((d[..., 1] - d[..., 0]) * math.sqrt(count) * 5, 0, 1)
    shade = rng.normal(0, 0.17, count)
    crumb = rng.random(count) < 0.05
    shade = np.where(crumb, -0.85, shade)[which] + 0.10 * noise(62, 2.2) + 0.07 * noise(63, 0.8) - 0.30 * (1 - joint)
    pit = np.maximum(noise(64, 2.6) - 2.1, 0)
    warm = rng.normal(0, 0.05, count)[which]
    base = colour("#bd8f5e") * np.exp(blur(shade, 0.7) - 0.35 * pit)[..., None]
    base = base * np.exp(np.stack([warm, 0 * warm, -warm * 1.5], -1))
    height = span(blur(0.6 * joint + 0.4 * rng.random(count)[which] - 0.6 * pit, 1.3) + 0.03 * noise(65, 1), 0.2, 99.8)
    return {"colour": base, "height": height}


def perforated(across=8, down=8, hole=0.27):
    """Rubber with round holes in staggered rows. The holes are dark and deep, they are not cut through."""
    x, y = grid()
    ratio = down * math.sqrt(3) / 2 / across  # height of the picture in parts of its width
    centres = [((i + 0.5 * (j % 2) + 0.25) / across, (j + 0.5) / down * ratio) for j in range(down) for i in range(across)]
    distance, _ = cKDTree(np.array(centres), boxsize=[1, ratio]).query(np.stack([x % 1, (y * ratio) % ratio], -1).reshape(-1, 2), workers=-1)
    r = distance.reshape(SIZE, SIZE) * across
    inside = np.clip((hole - r) * SIZE / across / 2.2 + 0.5, 0, 1)
    rim = np.clip((r - hole) / 0.05, 0, 1)
    height = (0.72 + 0.28 * np.sqrt(np.clip(1 - (1 - rim) ** 2, 0, 1))) * (1 - inside)
    height = blur(height + 0.006 * noise(71, 1.6), 1.0)
    base = colour("#26282a") * (1 - 0.86 * blur(inside, 1.2))[..., None] * np.exp(0.05 * noise(72, 1.4))[..., None]
    return {"colour": base, "height": np.clip(height, 0, 1), "ratio": ratio}


def terrazzo():
    """Light ground with chips of stone in several sizes and quiet colours, ground flat."""
    chips = [colour(c) for c in ("#8f8a83", "#b9a488", "#6d6a67", "#cfc6b8", "#a98b70", "#f4f1ea", "#4e4d4c", "#c2b39d")]
    share = [0.16, 0.16, 0.12, 0.18, 0.09, 0.17, 0.05, 0.07]
    out = np.ones((SIZE, SIZE, 1)) * colour("#dfdad1") * np.exp(0.030 * clouds(80, 3, 3))[..., None]
    wx, wy = noise(81, 9), noise(82, 9)
    taken = np.zeros((SIZE, SIZE), bool)
    for seed, count, keep, gap in [(83, 260, 0.30, 0.13), (84, 1300, 0.36, 0.16), (85, 6500, 0.40, 0.2)]:
        d, index, n, rng = cells(seed, count, 2)
        edge = (d[..., 1] - d[..., 0]) * math.sqrt(count) + 0.018 * wx - 0.012 * wy
        chip = (rng.random(n) < keep)[index[..., 0]] & (edge > gap) & ~taken & (d[..., 0] * math.sqrt(count) < 0.78)
        tint = np.array(chips)[rng.choice(len(chips), n, p=share)] * np.exp(rng.normal(0, 0.10, n))[:, None]
        soft = blur(chip.astype(float), 0.7)[..., None]
        out = out * (1 - soft) + tint[index[..., 0]] * np.exp(0.07 * noise(seed + 10, 1.6) + 0.05 * noise(seed + 20, 7))[..., None] * soft
        taken |= blur(chip.astype(float), 2.5) > 0.06
    return {"colour": out}


def marble(ground, vein, shade, seed, strength=1.0):
    """Clouds and veins that drift one way. A vein is a soft band around the zero line of smooth, stretched noise: its width and its strength change along the way,
    so it swells, thins out and fades; finer ones run beside it. Nothing is bent sharply, which would look like a crack."""
    y, x = np.mgrid[0:SIZE, 0:SIZE].astype(float)

    def slanted(number, sigma):
        """Noise stretched along the diagonal; a slant by whole pictures keeps the ring closed."""
        a = noise(seed + number, sigma)
        return map_coordinates(a, [(y + x) % SIZE, x], order=1, mode="grid-wrap")

    dx, dy = 34 * noise(seed, 70) + 9 * noise(seed + 1, 26), 34 * noise(seed + 2, 70) + 9 * noise(seed + 3, 26)

    def bent(a):
        return map_coordinates(a, [(y + dy) % SIZE, (x + dx) % SIZE], order=1, mode="grid-wrap")

    total = np.zeros((SIZE, SIZE))
    for k, (sigma, width, weight, share) in enumerate([((62, 120), 0.105, 0.85, 0.1), ((36, 95), 0.085, 0.42, -0.1), ((20, 70), 0.10, 0.22, -0.2)]):
        field = bent(slanted(10 + k, sigma))
        wide = width * np.exp(0.65 * noise(seed + 20 + k, 60))
        there = np.clip(bent(slanted(30 + k, (80, 110))) * 0.45 + 0.35 + share, 0, 1) ** 1.3
        band = 0.62 * np.exp(-((field / wide) ** 2)) + 0.38 * np.exp(-np.abs(field) / (wide * 3.2))
        total += weight * there * band * (1 + 0.16 * clouds(seed + 40 + 7 * k, 14, 3))
    total = np.clip(blur(total, 1.3) * strength, 0, 1)[..., None]
    cloud = np.clip(0.45 + 0.24 * bent(slanted(60, (70, 130))) + 0.10 * clouds(seed + 70, 60, 4), 0, 1)[..., None]
    base = colour(ground) * (1 - cloud) + colour(shade) * cloud
    return {"colour": np.clip(base * (1 - total) + colour(vein) * total, 0, 1)}


# ---- what belongs together ---------------------------------------------------------------------------------------------------------------


def pictures_of(recipe, raw_folder, made):
    """The pictures of one recipe as arrays: colour (linear), roughness and height (0 to 1), and where they come from."""
    kind = recipe["kind"]
    if kind == "photo":
        if recipe["asset"] not in made:
            made[recipe["asset"]] = Raw(raw_folder, recipe["asset"])
        raw = made[recipe["asset"]]
        how = recipe.get("colour")
        out = {}
        if how:
            out["colour"] = {"tones": tones, "dyed": dyed}[how[0]](raw, *how[1], **(how[2] if len(how) > 2 else {}))
        height = recipe.get("height")
        if height == "pores":
            out["height"] = pores(raw)
        elif height:
            # `height` is the size in pixels above which dents are taken out: a single large one would be found again in every repeat.
            out["height"] = span(even(raw.value("displacement"), height, 0.12), 0.1, 99.9)
        rough = recipe.get("roughness")
        if rough:
            r = raw.value("rough")
            out["roughness"] = np.clip(rough[0] + unit(even(r, 60, 0.4)) * rough[1], 0.05, 1)
        out["ratio"] = raw.millimetres[1] / raw.millimetres[0]
        return out, raw.source
    drawn = {"brushed": brushed, "blasted": blasted, "knurled": knurled, "moulded": moulded, "carbon": carbon, "cork": cork, "perforated": perforated, "terrazzo": terrazzo, "marble": marble}[recipe["draw"]]
    return drawn(*recipe.get("with", [])), {"origin": "HalfCube", "title": recipe["draw"], "author": "SushiFlux", "licence": "PolyForm-Shield-1.0.0"}


def save(folder, name, values, colour_picture, ratio):
    if colour_picture:
        image = Image.fromarray(np.round(to_srgb(values) * 255).astype(np.uint8), "RGB")
    else:
        image = Image.fromarray(np.round(np.clip(values, 0, 1) * 255).astype(np.uint8), "L")
    # Everything is worked out in a square; a picture that is clearly lower on the part gets its true shape.
    if abs(ratio - 1) > 0.03:
        image = resized(image, SIZE, round(SIZE * ratio))
    file = folder / f"{name}.jpg"
    image.save(file, "JPEG", quality=88 if colour_picture else 86, subsampling=0 if colour_picture else -1, optimize=True)
    data = file.read_bytes()
    return {"file": file.name, "checksum": hashlib.sha256(data).hexdigest(), "type": "jpeg", "width": image.width, "height": image.height, "bytes": len(data)}


def main():
    args = argparse.ArgumentParser()
    args.add_argument("raw")
    args.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "app/src/materials/surfaces"))
    args.add_argument("--only", default="")
    args = args.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    only = set(filter(None, args.only.split(",")))
    listed = out / "surfaces.json"
    before = {p["file"] for p in json.loads(listed.read_text(encoding="utf8"))["pictures"]} if listed.exists() else set()
    raws, files, surfaces = {}, {}, []
    for s in SURFACES:
        if only and s["key"] not in only:
            continue
        texture, mean, ratio = {}, None, 1
        for recipe in s["pictures"]:
            wanted = {role: name for role, name in recipe["files"].items()}
            if all(name in files for name in wanted.values()):
                made = None
            else:
                made, source = pictures_of(recipe, args.raw, raws)
            for role, name in wanted.items():
                if name not in files:
                    facts = save(out, name, made[role], role == "colour", made.get("ratio", 1))
                    files[name] = facts | {"source": source | {"changes": recipe["changes"]}}
                    if role == "colour":
                        files[name]["_mean"] = to_srgb(made[role].reshape(-1, 3).mean(0))
                    files[name]["_ratio"] = made.get("ratio", 1)
                texture["color" if role == "colour" else role] = name
                ratio = files[name]["_ratio"]
                if role == "colour":
                    mean = files[name]["_mean"]
        base = s.get("baseColor") or "#" + "".join(f"{round(float(v) * 255):02x}" for v in mean)
        surfaces.append(
            {"key": s["key"], "group": s["group"], "name": s["name"], "search": s["search"], "baseColor": base, "metalness": s.get("metalness", 0), "roughness": s["roughness"]}
            | ({"clearcoat": s["clearcoat"]} if "clearcoat" in s else {})
            | {"texture": {r: texture[r] + ".jpg" for r in ("color", "roughness", "height") if r in texture} | {"tileWidth": s["tile"], "tileHeight": round(s["tile"] * ratio, 2), "rotation": s.get("rotation", 0)} | ({"relief": s["relief"]} if "height" in texture else {})}
            | {"ball": f"balls/{s['key']}.webp", "ballSize": s["ball"]}
        )
        print(s["key"], base, flush=True)
    pictures = [{k: v for k, v in f.items() if not k.startswith("_")} for f in files.values()]
    text = json.dumps({"version": 1, "groups": GROUPS, "surfaces": surfaces, "pictures": pictures}, ensure_ascii=False, indent=2) + "\n"
    (out / "surfaces.json").write_text(text, encoding="utf8", newline="\n")
    # Pictures the list named before and names no longer; other files are only mentioned, never touched.
    unused = sorted(before - {p["file"] for p in pictures})
    if unused and not only:
        print("No longer used, remove by hand:", ", ".join(unused))
    print(f"{len(surfaces)} surfaces, {len(pictures)} pictures, {sum(p['bytes'] for p in pictures) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
