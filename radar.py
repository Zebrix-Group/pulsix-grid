"""Recent Iowa Environmental Mesonet N0R mosaics, fixed grid and source."""

import gzip
import re
import struct
import threading
import time
import zlib
from datetime import UTC, datetime
from functools import lru_cache

from weather import ERRORS, read

PREFIX = "api/weather/radar/"
WIDTH, HEIGHT = 6000, 2600
_LOCKS = [threading.Lock() for _ in range(2)]


def indices(data):
    """Extract palette indices, never RGB colors. Reject changed PNG encoding."""
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Missing PNG")
    pos = 8
    chunks = bytearray()
    header = struct.pack(">IIBBBBB", WIDTH, HEIGHT, 8, 3, 0, 0, 0)
    while pos + 12 <= len(data):
        length, tag = struct.unpack_from(">I4s", data, pos)
        end = pos + 8 + length
        if (
            end + 4 > len(data)
            or zlib.crc32(data[pos + 4 : end]) != struct.unpack_from(">I", data, end)[0]
        ):
            raise ValueError("Bad radar chunk")
        if pos == 8 and (tag != b"IHDR" or data[pos + 8 : end] != header):
            raise ValueError("Unexpected radar format")
        if tag == b"IDAT":
            chunks.extend(data[pos + 8 : end])
        if tag == b"IEND":
            break
        pos = end + 4
    else:
        raise ValueError("Truncated radar")
    size = (WIDTH + 1) * HEIGHT
    decoder = zlib.decompressobj()
    rows = decoder.decompress(chunks, size + 1)
    if not decoder.eof or len(rows) != size or any(rows[:: WIDTH + 1]):
        raise ValueError("Unexpected radar scanlines")
    # PNG filter byte zero per scanline. Keep all original pixels for max pooling.
    return b"".join(rows[i + 1 : i + WIDTH + 1] for i in range(0, size, WIDTH + 1))


@lru_cache(maxsize=16)
def frame(stamp):
    dt = datetime.fromtimestamp(stamp, UTC)
    url = f"https://mesonet.agron.iastate.edu/archive/data/{dt:%Y/%m/%d}/GIS/uscomp/n0r_{dt:%Y%m%d%H%M}.png"
    body = gzip.compress(indices(read(url, limit=5_000_000)), compresslevel=2)
    if len(body) > 4_200_000:
        raise ValueError("Oversize radar")
    return body


def get(path):
    if not re.fullmatch(PREFIX + r"[0-9]{10}", path):
        return None
    stamp = int(path.removeprefix(PREFIX))
    age = time.time() - stamp
    if stamp % 300 or not 60 <= age <= 4800:
        return None
    try:
        with _LOCKS[(stamp // 300) % 2]:
            return frame(stamp)
    except (*ERRORS, zlib.error, struct.error):
        return None
