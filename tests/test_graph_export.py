import json
from http.client import HTTPConnection
from threading import Thread

import pytest

from graph_export import POINTER, PROFILES, REPORTS, encode, project
from server import Handler, ThreadingHTTPServer

RELEASE = "US-" + "a" * 64


class Catalog:
    def __init__(self):
        self.releases = iter([RELEASE, RELEASE])
        self.reports = [{"profile": "1-TX", "plant": "123", "kv": 138, "ignore": "private"}]

    def run(self, query, **params):
        if query == POINTER:
            assert not params
            return self
        assert params == {"release": RELEASE}
        if query == PROFILES:
            return [{"profile": "1-TX", "name": "Utility", "rates": 1, "programs": 2}]
        assert query == REPORTS
        return self.reports

    def single(self, *, strict):
        assert strict
        return {"release": next(self.releases)}


def test_verified_projection_excludes_extra_properties():
    assert json.loads(project(Catalog())) == {
        "version": 1,
        "release": RELEASE,
        "profiles": {"1-TX": ["Utility", 1, 2]},
        "reports": {"123": ["1-TX", 138]},
    }


def test_changing_release_and_duplicate_or_unknown_matches_fail_closed():
    tx = Catalog()
    tx.releases = iter([RELEASE, "US-" + "b" * 64])
    with pytest.raises(ValueError):
        project(tx)
    tx = Catalog()
    tx.reports *= 2
    with pytest.raises(ValueError):
        project(tx)
    tx = Catalog()
    tx.reports[0]["profile"] = "2-TX"
    with pytest.raises(ValueError):
        project(tx)


@pytest.mark.parametrize(
    "change",
    [
        {"version": True},
        {"twins": []},
        {"release": "unverified"},
        {"profiles": {"1-TX": ["Utility", 1, 2, "extra"]}},
        {"reports": {"123": ["1-TX", float("nan")]}},
        {"reports": {"meter:1": ["1-TX", 138]}},
    ],
)
def test_invalid_snapshot_is_rejected(change):
    with pytest.raises(ValueError):
        encode(json.loads(project(Catalog())) | change)


def test_relationships_endpoint_is_optional_and_requires_same_origin():
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as svc:
        thread = Thread(target=svc.serve_forever, daemon=True)
        thread.start()

        def request(**headers):
            conn = HTTPConnection("127.0.0.1", svc.server_port, timeout=5)
            try:
                conn.request("GET", "/api/relationships", headers=headers)
                response = conn.getresponse()
                return response.status, response.headers.get("Cache-Control"), response.read()
            finally:
                conn.close()

        try:
            headers = {"Sec-Fetch-Site": "same-origin", "X-Grid-View": "relationships-v1"}
            assert request(**headers)[0] == 404
            svc.relationships = project(Catalog())
            assert request()[0] == 403
            assert request(**headers, Origin="https://example.org")[0] == 403
            assert request(**(headers | {"Sec-Fetch-Site": "cross-site"}))[0] == 403
            assert request(**headers) == (200, "no-store", svc.relationships)
        finally:
            svc.shutdown()
            thread.join(timeout=2)
