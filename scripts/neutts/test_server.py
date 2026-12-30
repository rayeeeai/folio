"""No model, external network, credentials or GPU required."""
import http.client
import json
import socket
import struct
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace

from server import Budget, Handler, SAMPLE_RATE


class Silence:
    def __len__(self):
        return SAMPLE_RATE * 3

    def astype(self, *args, **kwargs):
        return self

    def tobytes(self):
        return bytes(len(self)*4)


class FakeModel:
    calls = 0

    def infer_with_words(self, text, **kwargs):
        assert kwargs.get("as_written") is True
        self.calls += 1
        chars = [(i,c) for i,c in enumerate(text) if not c.isspace()]
        dt = 3/len(chars)
        return Silence(), [SimpleNamespace(text=c, char_start=i, char_end=i+1,
                            start=j*dt, end=(j+1)*dt, spoken=True)
                           for j,(i,c) in enumerate(chars)]


class ApiTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.counter = Path(tmp.name)/"used"
        self.counter.write_text("0", encoding="ascii")
        self.api = SimpleNamespace(origin="https://example.org", auth=b"Bearer test",
                                   budget=Budget(self.counter, 40000), model=FakeModel())

    def query(self, path="speech", text="😀 山海", token="test", origin="https://example.org",
              voice="lin", method="POST"):
        data = json.dumps(dict(text=text, speaker=voice, language="zh")).encode()
        a, b = socket.socketpair()
        with a, b:
            a.sendall((f"{method} /v1/{path} HTTP/1.0\r\nOrigin: {origin}\r\n"
                       f"Authorization: Bearer {token}\r\nContent-Type: application/json\r\n"
                       f"Content-Length: {len(data)}\r\n\r\n").encode() + data)
            a.settimeout(5)
            worker = threading.Thread(target=Handler, args=(b, None, self.api), daemon=True)
            worker.start()
            res = http.client.HTTPResponse(a)
            res.begin()
            result = res.status, res.headers, res.read()
            worker.join(5)
            return result

    def test_auth_validation_and_no_text_check(self):
        self.assertEqual(self.query(origin="https://other.org")[0], 403)
        self.assertEqual(self.query(token="wrong")[0], 401)
        self.assertEqual(self.query(voice="bad")[0], 400)
        self.assertEqual(self.query(text="a"*145)[0], 400)
        self.assertEqual(self.query(method="OPTIONS")[0], 204)
        self.assertEqual(json.loads(self.query(path="check")[2]), {"api": 1, "remaining": 40000})
        self.assertEqual(self.api.model.calls, 0)

    def test_utf16_and_encoded_audio(self):
        status, headers, data = self.query()
        self.assertEqual(status, 200)
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(headers["Access-Control-Allow-Origin"], self.api.origin)
        n = struct.unpack(">I", data[:4])[0]
        self.assertEqual(json.loads(data[4:4+n]), [[0,2,0,1],[3,4,1,2],[4,5,2,3]])
        self.assertTrue(data[4+n:].startswith(b"ID3"))
        self.assertEqual(Budget(self.counter, 40000).used, len(data)+1024)

    def test_exhausted_budget_fails_closed(self):
        self.api.budget = Budget(self.counter, 0)
        self.assertEqual(self.query()[0], 429)
        self.assertEqual(self.api.model.calls, 0)
        self.api.budget = Budget(self.counter, 1024)
        self.assertEqual(self.query()[0], 429)
        self.assertEqual(self.api.budget.used, 0)


if __name__ == "__main__":
    unittest.main()
