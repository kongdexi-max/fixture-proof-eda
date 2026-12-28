# SPDX-License-Identifier: MIT
"""Build the four-file extension locally with Python 3 standard library only."""
import json
from pathlib import Path
from struct import pack
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from zlib import compress, crc32


def icon():
    def chunk(tag, body):
        return pack(">I", len(body)) + tag + body + pack(">I", crc32(tag + body))

    ink, copper, mask = b"\x12\x29\x34", b"\xff\xc0\x59", b"\x58\xdd\xbf"
    pixels = bytearray()
    for y in range(512):
        pixels.append(0)
        for x in range(512):
            d = (x - (152 if x < 256 else 360))**2 + (y - (152 if y < 256 else 360))**2
            color = mask if 152 <= x <= 360 and abs(y - 152) <= 20 else ink
            if d <= 72**2:
                color = ink if d <= 28**2 else copper
            pixels.extend(color)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", pack(">IIBBBBB", 512, 512, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", compress(pixels, 9)) + chunk(b"IEND", b""))


def build():
    root = Path(__file__).resolve().parent
    manifest = (root / "extension.json").read_bytes()
    meta = json.loads(manifest)
    files = {"extension.json": manifest, "dist/index.js": (root / "index.js").read_bytes(),
             "images/logo.png": icon(), "LICENSE": (root / "LICENSE").read_bytes()}
    assert meta["entry"].removeprefix("./") + ".js" in files
    assert meta["images"]["logo"].removeprefix("./") in files
    out = root / "dist" / (meta["name"] + "_v" + meta["version"] + ".eext")
    out.parent.mkdir(exist_ok=True)
    with ZipFile(out, "w") as archive:
        for name, data in files.items():
            item = ZipInfo(name)
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            archive.writestr(item, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(out) as archive:
        assert archive.testzip() is None and archive.namelist() == list(files)
        assert all(archive.read(k) == v for k, v in files.items())
    print(out.name, out.stat().st_size, "bytes")


if __name__ == "__main__":
    build()
