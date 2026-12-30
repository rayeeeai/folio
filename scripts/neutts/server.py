"""Private Folio speech bridge. One model, one caller, no public listener."""
import hmac
import json
import math
import os
import re
import socketserver
import struct
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler
from pathlib import Path

VOICES = {"zh": {"wei", "lin", "jun"}, "en": {"nora", "arthur"}}
SAMPLE_RATE = 24000


def encode(pcm):
    # A seekable output lets ffmpeg write gapless MP3 delay/padding metadata.
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder) / "clip.mp3"
        subprocess.run([
            "ffmpeg", "-nostdin", "-loglevel", "error", "-f", "f32le",
            "-ar", str(SAMPLE_RATE), "-ac", "1", "-i", "pipe:0", "-threads", "1",
            "-map_metadata", "-1", "-codec:a", "libmp3lame", "-b:a", "32k", str(out)
        ], input=pcm, check=True, timeout=10, stderr=subprocess.DEVNULL)
        return out.read_bytes()


def synthesize(model, text, language, speaker):
    aliases = {"lin": "mei", "jun": "hao", "nora": "amelia"}
    if speaker not in getattr(model, "SPEAKERS", (speaker,)):
        speaker = aliases.get(speaker, speaker)
    wav, words = model.infer_with_words(text, speaker=speaker, language=language, as_written=True)
    if not 0 < len(wav) < 30 * SAMPLE_RATE:
        raise ValueError("invalid or truncated audio")
    # WrittenWord indices count Unicode code points. JS page geometry uses UTF-16.
    offsets = [0]
    for ch in text:
        offsets.append(offsets[-1] + (2 if ord(ch) > 0xffff else 1))
    cues = []
    for word in words:
        if not word.spoken or word.end <= word.start:
            continue
        a, b = word.char_start, word.char_end
        if not (0 <= a < b <= len(text) and text[a:b] == word.text and
                math.isfinite(word.end) and 0 <= word.start < word.end <= 31):
            raise ValueError("invalid timing")
        cues.append([offsets[a], offsets[b], round(word.start, 4), round(word.end, 4)])
    if not cues:
        raise ValueError("missing timings")
    header = json.dumps(cues, separators=(",", ":")).encode()
    return struct.pack(">I", len(header)) + header + encode(wav.astype("<f4", copy=False).tobytes())


class Budget:
    """Single writer. Charge BEFORE responding and never silently reset the counter."""
    def __init__(self, path, limit):
        self.path = path
        self.limit = limit
        self.used = int(self.path.read_text(encoding="ascii"))
        if self.used < 0 or self.limit < 0:
            raise ValueError("invalid budget")

    @property
    def left(self):
        return max(0, self.limit - self.used)

    def reserve(self, size):
        if size > self.left:
            return False
        tmp = self.path.with_suffix(".tmp")
        with tmp.open("w", encoding="ascii") as f:
            f.write(str(self.used + size))
            f.flush()
            os.fsync(f.fileno())
        tmp.replace(self.path)
        self.used += size
        return True


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def log_message(self, *args):
        pass  # Do not log texts, paths, credentials or query strings.

    def reply(self, status, data=b"", kind="application/json"):
        self.send_response(status)
        if self.headers.get("Origin") == self.server.origin:
            self.send_header("Access-Control-Allow-Origin", self.server.origin)
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Vary", "Origin")
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if data:
            self.wfile.write(data)

    def do_OPTIONS(self):
        self.reply(204 if self.headers.get("Origin") == self.server.origin else 403)

    def do_POST(self):
        s = self.server
        if self.headers.get("Origin") != s.origin:
            return self.reply(403)
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode(), s.auth):
            return self.reply(401)
        if self.path not in ("/v1/check", "/v1/speech"):
            return self.reply(404)
        if self.headers.get("Content-Type") != "application/json" or "Transfer-Encoding" in self.headers:
            return self.reply(415)
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if not 0 < n <= 2048:
                return self.reply(413)
            obj = json.loads(self.rfile.read(n))
            if self.path == "/v1/check":
                return self.reply(200, json.dumps({"api": 1, "remaining": s.budget.left}).encode())
            text, lang, speaker = obj["text"], obj["language"], obj["speaker"]
            if (not isinstance(text, str) or not text.strip() or len(text) > 144 or
                    any(ord(c) < 32 for c in text) or speaker not in VOICES[lang]):
                return self.reply(400)
            text.encode("utf-8")
        except (ValueError, KeyError, TypeError, RecursionError):
            return self.reply(400)
        if s.budget.left < 1024:
            return self.reply(429)
        try:
            data = synthesize(s.model, text, lang, speaker)
            if not s.budget.reserve(len(data) + 1024):
                return self.reply(429)
        except Exception:
            return self.reply(503)
        self.reply(200, data, "application/octet-stream")


class PrivateServer(socketserver.UnixStreamServer):
    request_queue_size = 2

    def handle_error(self, request, client_address):
        # Interrupted playback closes the tunnel request. Keep serving quietly.
        pass


def main():
    os.umask(0o077)
    token = Path("/key").read_text(encoding="ascii").strip()
    if not re.fullmatch("[A-Za-z0-9_-]{32,128}", token):
        raise SystemExit("Invalid Folio key")
    budget = Budget(Path("/state/used"), int(os.environ.get("FOLIO_LIMIT_BYTES", "0")))
    if os.getuid() == 0:
        raise SystemExit("Use a non-root user.")
    if budget.left < 1024:
        raise SystemExit("No speech budget. Service disabled.")
    from neutts import NeuTTSMini
    model = NeuTTSMini(backbone_repo="/model", n_threads=1, neural_engine="off", telemetry=False)
    path = Path("/state/speech.sock")
    if path.is_socket():
        path.unlink()
    with PrivateServer(str(path), Handler) as service:
        service.origin = "https://rayeeeai.github.io"
        service.auth = ("Bearer " + token).encode()
        service.budget = budget
        service.model = model
        service.serve_forever()


if __name__ == "__main__":
    main()
