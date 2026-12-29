"""Recent NOAA MRMS seamless reflectivity scans, fixed grid and source."""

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
WIDTH, HEIGHT = 7000, 3500
MAGIC = b"MRMS"
# 0.01° rows from 54.995°N 129.995°W, scanned west to east then north to south.
GRID = bytes.fromhex(
    "0001010060ff2700001b5800000dac00000001000f4240034728380db59908300131408911e18f76000027100000271000"
)
# Decimal scale 1, 16-bit values, reference −9990. dBZ is (value − 9990) / 10.
SCALE = bytes.fromhex("c61c18000000000110")
_LOCKS = [threading.Lock() for _ in range(2)]


def scanlines(png):
    """Return the compressed rows of a 16-bit grey PNG after checking its layout."""
    if not png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Missing PNG")
    pos = 8
    rows = bytearray()
    header = struct.pack(">IIBBBBB", WIDTH, HEIGHT, 16, 0, 0, 0, 0)
    while pos + 12 <= len(png):
        length, tag = struct.unpack_from(">I4s", png, pos)
        end = pos + 8 + length
        if (
            end + 4 > len(png)
            or zlib.crc32(png[pos + 4 : end]) != struct.unpack_from(">I", png, end)[0]
        ):
            raise ValueError("Bad radar chunk")
        if pos == 8 and (tag != b"IHDR" or png[pos + 8 : end] != header):
            raise ValueError("Unexpected radar format")
        if tag == b"IDAT":
            rows.extend(png[pos + 8 : end])
        if tag == b"IEND":
            break
        pos = end + 4
    else:
        raise ValueError("Truncated radar")
    # The browser inflates the rows. Check the size here without keeping them.
    decoder = zlib.decompressobj()
    size, data = 0, bytes(rows)
    while data and not decoder.eof:
        size += len(decoder.decompress(data, 1 << 20))
        data = decoder.unconsumed_tail
        if size > (2 * WIDTH + 1) * HEIGHT:
            break
    size += len(decoder.flush()) if decoder.eof else 0
    if not decoder.eof or size != (2 * WIDTH + 1) * HEIGHT:
        raise ValueError("Unexpected radar scanlines")
    return bytes(rows)


def scan(grib):
    """Convert one GRIB2 message to the viewer format: tag, time, zlib rows."""
    if grib[:4] != b"GRIB" or grib[7:8] != b"\x02" or grib[-4:] != b"7777":
        raise ValueError("Missing GRIB2")
    pos, parts = 16, {}
    while pos < len(grib) - 4:
        length, number = struct.unpack_from(">IB", grib, pos)
        if length < 5 or pos + length > len(grib) - 4 or number in parts:
            raise ValueError("Bad GRIB2 section")
        parts[number] = grib[pos + 5 : pos + length]
        pos += length
    if not {1, 3, 5, 6, 7} <= parts.keys():
        raise ValueError("Incomplete GRIB2")
    # Skip the ellipsoid, which does not move any grid point.
    if not parts[3].endswith(GRID[6:]) or not parts[5][6:].startswith(SCALE):
        raise ValueError("Unexpected radar grid")
    if parts[5][4:6] != b"\x00\x29" or parts[6] != b"\xff":
        raise ValueError("Unexpected radar packing")
    at = datetime(*struct.unpack_from(">HBBBBB", parts[1], 7), tzinfo=UTC)
    return MAGIC + struct.pack(">I", int(at.timestamp())) + scanlines(parts[7])


@lru_cache(maxsize=16)
def frame(stamp):
    """The scan at a five-minute stamp. MRMS runs on even minutes, a minute behind."""
    even = stamp - stamp % 120
    for at in (even, even - 120):
        dt = datetime.fromtimestamp(at, UTC)
        url = (
            "https://noaa-mrms-pds.s3.amazonaws.com/CONUS/SeamlessHSR_00.00/"
            f"{dt:%Y%m%d}/MRMS_SeamlessHSR_00.00_{dt:%Y%m%d-%H%M%S}.grib2.gz"
        )
        try:
            grib = gzip.decompress(read(url, limit=4_500_000))
        except OSError:
            if at != even:
                raise
            continue
        body = scan(grib)
        if struct.unpack_from(">I", body, 4)[0] != at:
            raise ValueError("Unexpected scan time")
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
