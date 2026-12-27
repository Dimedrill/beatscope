import http.client
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from urllib.parse import quote, urlencode
from urllib.request import urlopen
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ORIGIN = "https://dimedrill.github.io"
import math
import time
from collections import deque
from email.utils import parsedate_to_datetime
from concurrent.futures import Future
from dataclasses import dataclass

def parse_delay(value, now=None):
    value = (value or "").strip()
    if re.fullmatch(r"[0-9]{1,12}", value):
        return max(1, int(value))
    try:
        until = parsedate_to_datetime(value).timestamp()
        return max(1, math.ceil(until - (time.time() if now is None else now)))
    except (ValueError, TypeError, OverflowError, OSError):
        return None


def download(video, target):
    # This subprocess exits immediately on the first upstream 429.
    import yt_dlp
    from yt_dlp.networking.exceptions import HTTPError

    class RespectLimits(yt_dlp.YoutubeDL):
        def urlopen(self, req):
            try:
                return super().urlopen(req)
            except HTTPError as exc:
                if exc.status != 429:
                    raise
                delay = parse_delay(exc.response.headers.get("Retry-After"))
                print("PAUSE", delay or 0, file=sys.stderr, flush=True)
                raise SystemExit(75)

    options = dict(quiet=True, noprogress=True, cachedir=False, noplaylist=True,
                   js_runtimes={"node": {}}, socket_timeout=12, max_filesize=32*1024**2,
                   retries=0, extractor_retries=0, fragment_retries=0,
                   match_filter=yt_dlp.utils.match_filter_func("duration <= 600 & !is_live"),
                   format="bestaudio[ext=m4a][protocol=https]", outtmpl=target)
    with RespectLimits(options) as client:
        return client.download(["https://www.youtube.com/watch?v=" + video])


@dataclass
class Reply:
    status: int
    error: str = ""
    delay: int = 0
    audio: bytes = b""


    mime: str = "audio/mp4"
    title: str = ""


def video_title(video, fallback=""):
    query = urlencode({"url": "https://www.youtube.com/watch?v=" + video, "format": "json"})
    try:
        with urlopen("https://www.youtube.com/oembed?" + query, timeout=3) as response:
            title = json.loads(response.read(65536)).get("title")
            if isinstance(title, str) and title.strip():
                return title.strip()
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        pass
    return fallback if isinstance(fallback, str) else ""

def fetch(video):
    token = os.environ.get("APIFY_TOKEN","").strip()
    if token:
        from apify_audio import run
        try:
            metadata = {}
            code, data = run(video, token, metadata)
        except TimeoutError:
            return Reply(504, "timeout")
        except Exception as exc:
            print("Apify:",type(exc).__name__,flush=True)
            return Reply(502,"actor_error")
        if code == "ok":
            mime = "audio/mp4" if data[4:8] == b"ftyp" else "audio/mpeg"
            print("Audio source", mime, len(data), flush=True)
            return Reply(200,audio=data,mime=mime,title=video_title(video, metadata.get("title")))
        if code == "rate_limited":
            return Reply(429,code,parse_delay(data) or 0)
        return Reply(502,code)

    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "audio.m4a"
        try:
            proc = subprocess.run([sys.executable, str(ROOT / "server.py"), "--fetch", video, str(target)],
                                  timeout=100, stderr=subprocess.PIPE, stdout=subprocess.DEVNULL)
        except subprocess.TimeoutExpired:
            return Reply(504, "timeout")
        detail = proc.stderr.lower()
        pause = re.search(rb"pause (\d+)", detail)
        if proc.returncode == 75 or pause or b"429: too many requests" in detail:
            return Reply(429, "rate_limited", int(pause[1]) if pause else 0)
        if proc.returncode:
            for token, code in [(b"not a bot","verification"), (b"sign in","verification"),
                                (b"format is not available","format"), (b"403","denied"),
                                (b"video unavailable","unavailable"), (b"private video","private"),
                                (b"timed out","timeout"), (b"failed to resolve","dns")]:
                if token in detail:
                    return Reply(502, code)
            return Reply(502, "source_error")
        if not target.exists() or not 0 < target.stat().st_size <= 32*1024**2:
            return Reply(502, "limits")
        return Reply(200, audio=target.read_bytes(), title=video_title(video))


class ImportQueue:
    def __init__(self, gap=5, clock=time.monotonic):
        self.cv = threading.Condition()
        self.pending = {}
        self.order = deque()
        self.clock, self.gap = clock, gap
        self.resume = self.next_start = self.strikes = 0

    def remaining(self):
        return max(0, math.ceil(self.resume - self.clock()))

    def submit(self, video):
        with self.cv:
            if self.remaining():
                return Reply(429, "rate_limited", self.remaining())
            shared = self.pending.get(video)
            if shared is None:
                if len(self.order) >= 5:
                    return Reply(429, "queue_full", 30)
                job = self.pending[video] = Future()
                self.order.append(video)
                deadline = self.clock() + 110
                while self.order[0] != video or self.clock() < self.next_start:
                    if job.done():
                        return job.result()
                    left = deadline - self.clock()
                    if left <= 0:
                        self.order.remove(video)
                        self.pending.pop(video)
                        job.set_result(Reply(429, "queue_full", 30))
                        self.cv.notify_all()
                        return job.result()
                    self.cv.wait(left if self.order[0] != video else min(left, max(0,self.next_start-self.clock())))
                    if job.done():
                        return job.result()
        if shared is not None:
            return shared.result()
        try:
            result = fetch(video)
        except Exception:
            result = Reply(502, "source_error")
        with self.cv:
            self.order.popleft()
            self.pending.pop(video)
            self.next_start = self.clock() + self.gap
            if result.error == "rate_limited":
                self.strikes = min(5, self.strikes + 1)
                result.delay = max(self.gap, result.delay or min(3600, 300 * 2**(self.strikes-1)))
                self.resume = self.clock() + result.delay
                for waiting in self.pending.values():
                    waiting.set_result(result)
                self.pending.clear()
                self.order.clear()
            elif result.status == 200:
                self.strikes = 0
            job.set_result(result)
            self.cv.notify_all()
        return result


QUEUE = ImportQueue()
SLOTS = threading.BoundedSemaphore(10)



class App(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(ROOT / "docs"))

    def end_headers(self):
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Expose-Headers", "Retry-After, X-Video-Title")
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
            return self.reply(Reply(429, "queue_full", 30))
        try:
            self.reply(QUEUE.submit(video))
        finally:
            SLOTS.release()

    def reply(self, result):
        if result.error:
            print("Import failed", result.status, result.error, flush=True)
        body = result.audio or json.dumps({"error": result.error, "retryAfter": result.delay}).encode()
        self.send_response(result.status)
        if result.delay:
            self.send_header("Retry-After", str(result.delay))
        self.send_header("Content-Type",result.mime if result.audio else "application/json")
        self.send_header("Content-Length",str(len(body)))
        if result.title:
            self.send_header("X-Video-Title", quote(result.title[:200], safe="", errors="replace"))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--fetch":
        sys.exit(download(sys.argv[2], sys.argv[3]))
    ThreadingHTTPServer((os.getenv("HOST", "127.0.0.1"), int(os.getenv("PORT", "8080"))), App).serve_forever()
