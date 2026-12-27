import json
from http.client import HTTPConnection
from threading import Thread

from demo import example
from server import Handler, ThreadingHTTPServer


def test_meter_adapter_is_optional_and_rejects_cross_origin():
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as svc:
        thread = Thread(target=svc.serve_forever, daemon=True)
        thread.start()

        def request(**headers):
            conn = HTTPConnection("127.0.0.1", svc.server_port, timeout=5)
            try:
                conn.request("GET", "/api/meters", headers=headers)
                response = conn.getresponse()
                return response.status, response.headers.get("Cache-Control"), response.read()
            finally:
                conn.close()

        try:
            headers = {"Sec-Fetch-Site": "same-origin", "X-Grid-View": "meter-v1"}
            assert request(**headers)[0] == 404
            svc.meter_view = example
            assert request()[0] == 403
            assert request(**headers, Origin="https://example.org")[0] == 403
            status, caching, body = request(**headers)
            assert (status, caching) == (200, "no-store")
            assert len(json.loads(body)["sites"]) == 3

            def expired(_peer, _port):
                raise PermissionError("withheld")

            svc.meter_view = expired
            status, _, body = request(**headers)
            assert status == 503 and b"withheld" not in body
        finally:
            svc.shutdown()
            thread.join(timeout=2)
