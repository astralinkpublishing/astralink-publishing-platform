#!/usr/bin/env python3
"""Generate small web-only copies; never modify original artwork."""
import argparse
import io
import json
import urllib.request
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/data"
MANIFEST = json.loads((DATA / "homePortfolio.json").read_text(encoding="utf-8"))
OUTPUT = ROOT / "public/assets/home-portfolio"
BASE = "https://raw.githubusercontent.com/isrmayank/Astralink-Bookstore/" + MANIFEST["sourceRevision"] + "/public/assets/aistudio/"
MAX_DOWNLOAD = 32 * 1024 * 1024

def source(row, directory, public):
    local = directory / row["source"] if directory else None
    if local and local.is_file():
        return local.read_bytes()
    if not public:
        return None
    with urllib.request.urlopen(BASE + row["source"], timeout=60) as response:
        content = response.read(MAX_DOWNLOAD + 1)
    if len(content) > MAX_DOWNLOAD:
        raise ValueError("Source exceeds download limit")
    return content

def encode(data, width, limit):
    with Image.open(io.BytesIO(data)) as original:
        im = ImageOps.exif_transpose(original)
        if im.mode in ("RGBA", "LA") or "transparency" in im.info:
            rgba = im.convert("RGBA")
            bg = Image.new("RGB", rgba.size, "white")
            bg.paste(rgba, mask=rgba.getchannel("A"))
            im = bg
        else:
            im = im.convert("RGB")
        im.thumbnail((width, int(width * 1.8)), Image.Resampling.LANCZOS)
        for quality in (88, 84, 80, 76, 72, 68, 64, 60, 55, 50):
            buffer = io.BytesIO()
            im.save(buffer, "WEBP", quality=quality, method=6)
            value = buffer.getvalue()
            if len(value) <= limit:
                return value
        raise ValueError(f"Cannot meet {limit}-byte image budget")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-dir", type=Path, help="Original local Archived/public/assets/aistudio directory (optional)")
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    ready = {"books": [], "authors": []}
    for kind in ("books", "authors"):
        for row in MANIFEST[kind]:
            specs = [(f'{row["id"]}-320.webp', 320, 75_000), (f'{row["id"]}-640.webp', 640, 180_000)] if kind == "books" else [(f'author-{row["id"]}.webp', 144, 25_000)]
            public = row.get("publicSource", True)
            content = source(row, args.source_dir, public)
            if content is None:
                if all((OUTPUT / filename).is_file() and (OUTPUT / filename).stat().st_size <= limit for filename, _, limit in specs):
                    ready[kind].append(row["id"])
                continue
            for filename, width, limit in specs:
                value = encode(content, width, limit)
                (OUTPUT / filename).write_bytes(value)
                print(filename, len(content), "->", len(value))
            ready[kind].append(row["id"])
    (DATA / "homePortfolioAssets.json").write_text(json.dumps(ready, indent=2) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
