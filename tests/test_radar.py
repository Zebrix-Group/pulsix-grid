import base64
import gzip
import struct
import zlib

import pytest

import hosted
import radar
import weather


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def png(raw, width=2, height=2):
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 16, 0, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


CONUS = bytes.fromhex(radar.AREAS["conus"][3])


def grib(image, grid=CONUS, scale=radar.SCALE):
    def section(number, body):
        return struct.pack(">IB", len(body) + 5, number) + body

    body = (
        section(1, bytes(7) + struct.pack(">HBBBBB", 2026, 12, 29, 0, 10, 0) + bytes(2))
        + section(3, bytes(15) + grid)
        + section(4, bytes(29))
        + section(5, bytes(4) + b"\x00\x29" + scale + bytes(1))
        + section(6, b"\xff")
        + section(7, image)
    )
    return b"GRIB" + bytes(3) + b"\x02" + struct.pack(">Q", len(body) + 20) + body + b"7777"


@pytest.fixture
def tiny(monkeypatch):
    small = {k: (v[0], 2, 2, v[3]) for k, v in radar.AREAS.items()}
    monkeypatch.setattr(radar, "AREAS", small)
    return bytes(range(10))


def test_radar_scan_keeps_time_and_rows(tiny):
    body = radar.scan(grib(png(tiny)))
    assert body[:4] == b"MRMS"
    assert struct.unpack(">I", body[4:8])[0] == weather.instant("2026-12-29T00:10:00Z") / 1000
    assert zlib.decompress(body[8:]) == tiny


def test_radar_rejects_a_changed_format(tiny):
    good = png(tiny)
    for bad in [
        b"",
        good[:-1],
        good[:22] + b"broken" + good[28:],
        png(tiny[:-1]),
        png(bytes(5000)),
        png(tiny, width=3),
    ]:
        with pytest.raises(ValueError):
            radar.scan(grib(bad))
    for bad in [
        b"",
        grib(good)[:-1],
        grib(good, grid=CONUS[:-1] + b"\x01"),
        grib(good, scale=bytes(9)),
    ]:
        with pytest.raises(ValueError):
            radar.scan(bad)


@pytest.mark.parametrize("area", ["alaska", "hawaii"])
def test_radar_covers_each_state_with_its_own_grid(tiny, monkeypatch, area):
    body = grib(png(tiny), grid=bytes.fromhex(radar.AREAS[area][3]))
    assert zlib.decompress(radar.scan(body, area)[8:]) == tiny
    # A scan of one area must never be drawn over another.
    with pytest.raises(ValueError, match="grid"):
        radar.scan(body)
    asked = []
    monkeypatch.setattr(radar.time, "time", lambda: 1800000000)
    monkeypatch.setattr(radar, "frame", lambda *a: asked.append(a) or b"rows")
    assert radar.get(f"{radar.PREFIX}{area}/1799999700") == b"rows"
    assert radar.get(f"{radar.PREFIX}guam/1799999700") is None
    assert asked == [(1799999700, area)]


def test_radar_falls_back_one_scan(monkeypatch):
    stamp = 1800000300
    asked = []

    def read(url, limit):
        asked.append(url)
        if len(asked) == 1:
            raise OSError("404")
        return gzip.compress(b"")

    monkeypatch.setattr(radar, "read", read)
    even = stamp - stamp % 120 - 120
    monkeypatch.setattr(radar, "scan", lambda *_: b"MRMS" + struct.pack(">I", even) + b"rows")
    radar.frame.cache_clear()
    assert radar.frame(stamp).endswith(b"rows")
    assert len(asked) == 2
    radar.frame.cache_clear()


def test_fixed_recent_radar_route(monkeypatch):
    stamp = 1800000000
    monkeypatch.setattr(radar.time, "time", lambda: stamp + 90)
    calls = []

    def frame(at, area):
        assert area == "conus"
        calls.append(at)
        return b"grid"

    monkeypatch.setattr(radar, "frame", frame)
    path = "/grid/map/" + radar.PREFIX
    event = {"requestContext": {"http": {"method": "GET"}}, "rawPath": path + str(stamp)}
    r = hosted.handler(event, None)
    assert r["statusCode"] == 200
    assert "content-encoding" not in r["headers"]
    assert base64.b64decode(r["body"]) == b"grid"
    for val in ["../", "secret", str(stamp - 4800), str(stamp + 300), str(stamp - 5)]:
        assert hosted.handler({**event, "rawPath": path + val}, None)["statusCode"] == 404
    assert calls == [stamp]


def test_national_surface_uses_freshest_per_cell(monkeypatch):
    csv = b"""raw_text,station_id,longitude,latitude,observation_time,temp_c,wind_speed_kt
a,KAAA,-99.5,35.4,2026-06-05T15:30:00Z,2,1
b,KBBB,-99.4,35.6,2026-06-05T15:50:00Z,10,10
c,CXXX,-96.4,35.6,2026-06-05T15:50:00Z,10,10
d,KDDD,-95.4,35.6,2026-06-05T17:50:00Z,50,30
"""
    monkeypatch.setattr(weather, "read", lambda url: gzip.compress(csv))
    data = weather.load("national/stations", weather.instant("2026-06-05T16:00:00Z") / 1000)
    assert data["expected"] == 1
    assert data["stations"][0]["id"] == "kbbb"
    assert data["stations"][0]["rows"][0][1:] == [50, 11.5]
    assert {k for k in weather.TTL if k.startswith("national/")} == {
        "national/stations",
        "national/storms",
        "national/solar",
    }
