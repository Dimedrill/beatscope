import io, sys, time, threading, urllib.request, urllib.error, subprocess
import json
from urllib.parse import unquote
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
import yt_dlp
from yt_dlp.networking import Response
from yt_dlp.networking.exceptions import HTTPError

assert server.parse_delay("120")==120
assert server.parse_delay("Thu, 01 Jan 1970 00:01:00 GMT",10)==50
assert server.parse_delay("invalid") is None
response=Response(io.BytesIO(), "https://example.invalid", {"Retry-After":"73"},status=429)
with patch.object(yt_dlp.YoutubeDL,"urlopen",side_effect=HTTPError(response)) as upstream:
    errors=io.StringIO()
    with redirect_stderr(errors):
        try:
            server.download("AbCdEfG1234","unused.m4a")
        except SystemExit as exc:
            assert exc.code==75
    assert "PAUSE 73" in errors.getvalue(),errors.getvalue()
    assert upstream.call_count==1

def parallel(limited):
    queue=server.ImportQueue(.01)
    gate=threading.Event()
    calls=[]
    def fake(key):
        calls.append(key)
        if key=="A":
            assert gate.wait(3)
            if limited:return server.Reply(429,"rate_limited",73)
        return server.Reply(200,audio=b"audio")
    with patch("server.fetch",fake),ThreadPoolExecutor(4) as pool:
        tasks=[]
        for key in "AABC":
            tasks.append(pool.submit(queue.submit,key))
            end=time.monotonic()+2
            while key not in queue.pending and time.monotonic()<end:time.sleep(.005)
        assert calls==["A"]
        gate.set()
        results=[a.result(4) for a in tasks]
        assert calls==(["A"] if limited else ["A","B","C"])
        assert [r.status for r in results]==[429 if limited else 200]*4
        if limited:assert all(r.delay==73 for r in results)
parallel(True)
parallel(False)

now=[0]
q=server.ImportQueue(clock=lambda:now[0])
with patch("server.fetch",side_effect=lambda key:server.Reply(429,"rate_limited")) as fn:
    assert q.submit("A").delay==300
    now[0]=200
    assert q.submit("B").delay==100 and fn.call_count==1
    now[0]=301
    assert q.submit("C").delay==600

server.QUEUE=server.ImportQueue(0)
srv=server.ThreadingHTTPServer(("127.0.0.1",0),server.App)
threading.Thread(target=srv.serve_forever,daemon=True).start()
url="http://127.0.0.1:"+str(srv.server_port)
def post(data):
    req=urllib.request.Request(url+"/api/audio",data,{"Content-Type":"application/json","Origin":server.ORIGIN})
    try:
        resp=urllib.request.urlopen(req,timeout=5)
    except urllib.error.HTTPError as ex:
        resp=ex
    with resp:
        assert resp.headers["Access-Control-Allow-Origin"]==server.ORIGIN
        if resp.status==200:
            assert unquote(resp.headers["X-Video-Title"])=="Тест / 100%"
            assert "X-Video-Title" in resp.headers["Access-Control-Expose-Headers"]
        return resp.status,resp.read(),resp.headers.get("Retry-After")
valid=b'{"id":"AbCdEfG1234"}'
assert post(b'{"id":"invalid"}')[0]==400
with patch("server.subprocess.run") as proc,patch("server.urlopen") as metadata:
    metadata.return_value.__enter__.return_value.read.return_value=json.dumps({"title":"Тест / 100%"}).encode()
    def fake(args,**kw):
        Path(args[-1]).write_bytes(b"audio")
        return subprocess.CompletedProcess(args,0,stderr=b"")
    proc.side_effect=fake
    assert post(valid)[:2]==(200,b"audio")
    proc.side_effect=None
    proc.return_value=subprocess.CompletedProcess([],75,stderr=b"PAUSE 73")
    for i in range(2):
        status,body,delay=post(valid)
        assert status==429 and int(delay) in (72,73)
    assert proc.call_count==2
srv.shutdown()
srv.server_close()
print("PASS: header, HTTP date, single upstream call, FIFO, deduplication, pause, recovery and API")
