"""Apify Actor client. Never forward the bearer token to a download host."""
import http.client
import json
from urllib.parse import urlsplit, urljoin

PATH = ("/v2/actors/WzOol1rY8axvAo8Pg/run-sync-get-dataset-items"
        "?timeout=85&maxTotalChargeUsd=0.01&memory=256&limit=1")
LIMIT = 32 * 1024**2


def run(video, token):
    conn = http.client.HTTPSConnection("api.apify.com", timeout=90)
    try:
        payload = {"urls": ["https://www.youtube.com/watch?v=" + video], "format": "mp3"}
        conn.request("POST", PATH, json.dumps(payload), {
            "Content-Type":"application/json", "Authorization":"Bearer " + token})
        resp = conn.getresponse()
        if resp.status == 429:
            return "rate_limited", resp.getheader("Retry-After")
        if resp.status in (401,403):
            return "access", None
        if resp.status == 402:
            return "quota", None
        if not 200 <= resp.status < 300:
            return "actor_error", None
        rows = json.loads(resp.read(262144))
    finally:
        conn.close()
    if not isinstance(rows,list) or not rows or not isinstance(rows[0],dict):
        return "unavailable", None
    item = rows[0]
    if not item.get("ok") or item.get("format") != "mp3" or not item.get("download_url"):
        return "unavailable", None
    return retrieve(item["download_url"])


def retrieve(address):
    for _ in range(4):
        u = urlsplit(address)
        if (u.scheme != "https" or u.port not in (443,None) or u.username is not None
                or not u.hostname or not (u.hostname == "fastsaver.io" or u.hostname.endswith(".fastsaver.io"))):
            return "download_host", None
        conn = http.client.HTTPSConnection(u.hostname, timeout=35)
        try:
            conn.request("GET",u.path + ("?" + u.query if u.query else ""))
            resp = conn.getresponse()
            if resp.status in (301,302,303,307,308):
                address = urljoin(address,resp.getheader("Location",""))
                continue
            if resp.status != 200:
                return "download_error", None
            expected = resp.getheader("Content-Length")
            if expected and int(expected)>LIMIT:
                return "limits", None
            audio = resp.read(LIMIT+1)
            if len(audio)>LIMIT:
                return "limits", None
            if (expected and int(expected)!=len(audio)) or len(audio)<100 or not (
                    audio.startswith(b"ID3") or (audio[0]==255 and audio[1]&224==224)):
                return "invalid_audio", None
            return "ok",audio
        finally:
            conn.close()
    return "download_error",None
