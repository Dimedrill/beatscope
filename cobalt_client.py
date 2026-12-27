"""Private, same-container Cobalt API client. No third-party API hosts."""
import http.client
import json
import re
from urllib.parse import urlsplit

LIMIT = 32 * 1024**2
HOST = "127.0.0.1:9000"


def download(video, target):
    conn = http.client.HTTPConnection(HOST, timeout=40)
    try:
        body = json.dumps({
            "url": "https://www.youtube.com/watch?v=" + video,
            "downloadMode": "audio", "audioFormat": "best", "alwaysProxy": True,
            "localProcessing": "disabled", "disableMetadata": True,
        })
        conn.request("POST", "/", body, {"Accept": "application/json", "Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status == 429:
            return ("rate_limited", response.getheader("Retry-After"))
        data = json.loads(response.read(65536))
        if data.get("status") != "tunnel":
            code = data.get("error", {}).get("code", "unexpected")
            if not isinstance(code, str) or not re.fullmatch(r"[a-z0-9._-]{1,90}", code):
                code = "unexpected"
            print("Cobalt:", code, flush=True)
            if code.endswith(("fetch.rate","rate_limit","rate_limit_exceeded")):
                return ("rate_limited", response.getheader("Retry-After"))
            if code.endswith("youtube.login"):
                return ("verification", None)
            if code.endswith("video.unavailable"):
                return ("unavailable", None)
            if code.endswith("too_long"):
                return ("limits", None)
            return ("source_error", None)

        # Never follow external redirects or allow the response to choose a host.
        url = urlsplit(data["url"])
        if url.scheme != "http" or url.netloc != HOST or url.path != "/tunnel":
            return ("source_error", None)
        conn.close()
        conn.request("GET", "/tunnel?" + url.query)
        stream = conn.getresponse()
        if stream.status == 429:
            return ("rate_limited", stream.getheader("Retry-After"))
        if stream.status != 200:
            return ("source_error", None)
        total = 0
        with open(target, "wb") as out:
            while chunk := stream.read(65536):
                total += len(chunk)
                if total > LIMIT:
                    return ("limits", None)
                out.write(chunk)
        return ("ok" if total else "source_error", None)
    except (OSError, KeyError, ValueError, http.client.HTTPException) as exc:
        print("Cobalt:", type(exc).__name__, flush=True)
        return ("source_error", None)
    finally:
        conn.close()
