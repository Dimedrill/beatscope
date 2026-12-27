import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ORIGIN = "https://dimedrill.github.io"
SLOTS = threading.BoundedSemaphore(2)


class App(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(ROOT / "docs"))

    def end_headers(self):
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        if self.path != "/api/audio" or self.headers.get_content_type() != "application/json":
            return self.send_error(400)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length < 128:
                raise ValueError()
            video = json.loads(self.rfile.read(length))["id"]
            if not re.fullmatch(r"[a-zA-Z0-9_-]{11}", video):
                raise ValueError()
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)
        if not SLOTS.acquire(False):
            return self.send_error(429)
        try:
            with tempfile.TemporaryDirectory() as tmp:
                target = Path(tmp) / "audio.m4a"
                args = [sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-playlist",
                        "--no-cache-dir", "--no-progress", "--quiet", "--js-runtimes", "node",
                        "--match-filter", "duration <= 600 & !is_live", "--max-filesize", "32M",
                        "--retries", "1", "--socket-timeout", "12", "-f", "bestaudio[ext=m4a][protocol=https]",
                        "-o", str(target), "https://www.youtube.com/watch?v=" + video]
                proc = subprocess.run(args, timeout=100, stderr=subprocess.PIPE)
                if proc.returncode or not target.exists() or not 0 < target.stat().st_size <= 32*1024**2:
                    detail = proc.stderr.lower() if isinstance(proc.stderr, bytes) else b""
                    if detail:
                        diagnostic = re.sub(rb"https?://\S+|[\w-]{11,}", b"[...]", detail.replace(video.encode().lower(), b"[id]"))
                        print("Audio import:", diagnostic[-750:].decode("utf-8","replace"), flush=True)
                    # Expose only fixed categories. Never return video URLs or raw logs.
                    reason = "source_error" if proc.returncode else "limits"
                    for token, code in [(b"429: too many requests","rate_limited"), (b"not a bot","verification"), (b"sign in","verification"),
                                        (b"format is not available","format"), (b"403","denied"),
                                        (b"video unavailable","unavailable"), (b"private video","private"),
                                        (b"timed out","timeout"), (b"failed to resolve","dns"),
                                        (b"invalid filter","filter"), (b"no module named","module")]:
                        if token in detail:
                            reason = code
                            break
                    body = json.dumps({"error":reason}).encode()
                    self.send_response(503 if reason == "rate_limited" else 502)
                    self.send_header("Content-Type","application/json")
                    self.send_header("Content-Length",str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_response(200)
                self.send_header("Content-Type", "audio/mp4")
                self.send_header("Content-Length", str(target.stat().st_size))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                with target.open("rb") as stream:
                    self.copyfile(stream, self.wfile)
        except subprocess.TimeoutExpired:
            self.send_error(504)
        finally:
            SLOTS.release()


if __name__ == "__main__":
    ThreadingHTTPServer((os.getenv("HOST", "127.0.0.1"), int(os.getenv("PORT", "8080"))), App).serve_forever()
