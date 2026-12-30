import io
import json
from collections import deque
from urllib.parse import parse_qs, urlsplit

import pytest

import address
import hosted

HEADERS = {
    "origin": "https://pulsixenergy.ai",
    "sec-fetch-site": "same-origin",
    "x-grid-view": "address-v1",
    "content-type": "application/json",
}
BODY = json.dumps({"address": "301 W 2nd St, Austin, TX 78701"})


def request(body=BODY, **kwargs):
    event = {
        "requestContext": {"http": {"method": "POST"}, "domainName": "pulsixenergy.ai"},
        "rawPath": "/grid/map/api/address",
        "headers": HEADERS,
        "body": body,
    }
    return hosted.handler(event | kwargs, None)


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    monkeypatch.setattr(address, "_recent", deque())
    monkeypatch.setattr(
        address, "urlopen", lambda *a, **k: pytest.fail("Unexpected network request")
    )


def test_fixed_census_lookup_retains_only_match_fields(monkeypatch):
    def fake(url, timeout):
        parsed = urlsplit(url)
        assert parsed.hostname == "geocoding.geo.census.gov"
        assert parse_qs(parsed.query)["address"] == [json.loads(BODY)["address"]]
        hit = {
            "coordinates": {"x": -97.74, "y": 30.26},
            "matchedAddress": "City Hall",
            "addressComponents": {"state": "TX"},
            "extra": "omit",
        }
        return io.BytesIO(json.dumps({"result": {"addressMatches": [hit]}}).encode())

    monkeypatch.setattr(address, "urlopen", fake)
    r = request()
    assert r["statusCode"] == 200 and r["headers"]["cache-control"] == "no-store"
    assert json.loads(r["body"]) == {
        "matches": [{"xy": [-97.74, 30.26], "label": "City Hall", "state": "TX"}]
    }


@pytest.mark.parametrize(
    "body",
    [
        "",
        "[]",
        "{",
        json.dumps({"address": "1 Main St", "twin": 1}),
        "x" * 1025,
        json.dumps({"address": "https://example.org"}),
    ],
)
def test_malformed_address(body):
    assert request(body)["statusCode"] == 400


def test_denied_requests():
    for header in HEADERS:
        assert request(headers=HEADERS | {header: "unexpected"})["statusCode"] == 403
    assert request(queryStringParameters={"address": "test"})["statusCode"] == 400
    assert request(isBase64Encoded=True)["statusCode"] == 400


def test_timeout_and_throttle_do_not_echo_input(monkeypatch):
    def fail(*args, **kwargs):
        raise TimeoutError(BODY)

    monkeypatch.setattr(address, "urlopen", fail)
    for _ in range(30):
        r = request()
        assert r["statusCode"] == 503 and "Austin" not in r["body"]
    assert request()["statusCode"] == 429


def test_address_origin_bound_to_gateway_domain():
    context = {"http": {"method": "POST"}, "domainName": "pulsixgrid.ai"}
    headers = HEADERS | {"origin": "https://pulsixgrid.ai"}
    # An invalid payload reaches parsing only for a matching origin.
    assert request("{}", requestContext=context, headers=headers)["statusCode"] == 400
    assert request(requestContext=context)["statusCode"] == 403
    assert request(headers=headers | {"x-forwarded-host": "pulsixgrid.ai"})["statusCode"] == 403
    context["domainName"] = "pulsixgrid.com"
    assert request(requestContext=context)["statusCode"] == 405
    context["domainName"] = "other.example"
    assert request(requestContext=context)["statusCode"] == 403
