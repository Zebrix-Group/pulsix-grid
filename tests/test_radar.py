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


def png(raw):
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 3, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


def test_radar_png_and_bounds(monkeypatch):
    monkeypatch.setattr(radar, "WIDTH", 2)
    monkeypatch.setattr(radar, "HEIGHT", 2)
    data = png(bytes([0, 1, 2, 0, 14, 22]))
    assert radar.indices(data) == bytes([1, 2, 14, 22])
    for bad in [
        b"",
        data[:-1],
        data[:22] + b"broken" + data[28:],
        png(bytes([0, 1, 2, 1, 3, 4])),
        png(bytes(500)),
    ]:
        with pytest.raises(ValueError):
            radar.indices(bad)


def test_fixed_recent_radar_route(monkeypatch):
    stamp = 1800000000
    monkeypatch.setattr(radar.time, "time", lambda: stamp + 90)
    calls = []

    def frame(at):
        calls.append(at)
        return gzip.compress(b"grid")

    monkeypatch.setattr(radar, "frame", frame)
    path = "/grid/map/" + radar.PREFIX
    event = {"requestContext": {"http": {"method": "GET"}}, "rawPath": path + str(stamp)}
    r = hosted.handler(event, None)
    assert r["statusCode"] == 200
    assert r["headers"]["content-encoding"] == "gzip"
    assert gzip.decompress(base64.b64decode(r["body"])) == b"grid"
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
