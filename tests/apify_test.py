import sys,json,os
from pathlib import Path
from unittest.mock import patch,MagicMock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server

def response(body,status=200,header=None):
    res=MagicMock()
    res.status=status
    res.getheader.return_value=header
    res.read.return_value=body
    return res

link="https://balerion.fastsaver.io/dl?x=sample"
item=json.dumps([dict(ok=True,format="mp3",download_url=link)]).encode()
with patch.dict(os.environ,APIFY_TOKEN="example"),patch("apify_audio.http.client.HTTPSConnection") as client:
    conn=client.return_value
    audio=b"ID3"+bytes(500)
    conn.getresponse.side_effect=[response(item),response(audio)]
    reply=server.fetch("DTi8wZ1a1TA")
    assert reply.audio==audio and reply.mime=="audio/mpeg"
    assert "example" not in str(conn.request.call_args_list[-1])
    conn.getresponse.side_effect=[response(audio)]
    assert server.fetch("DTi8wZ1a1TA").audio==audio
    assert conn.request.call_count==3 and conn.request.call_args.args[0]=="GET"
    conn.getresponse.side_effect=[response(item),response(b"",302,"https://invalid.example/")]
    assert server.fetch("DTi8wZ1a1TA").error=="download_host"
    conn.getresponse.side_effect=[response(b"",429,"120")]
    assert server.fetch("DTi8wZ1a1TA").delay==120
    conn.getresponse.side_effect=[response(item),response(b"HTML")]
    assert server.fetch("DTi8wZ1a1TA").error=="invalid_audio"
    conn.getresponse.side_effect=[response(audio)]
    assert server.fetch("DTi8wZ1a1TA").audio==audio
    conn.getresponse.side_effect=[response(item),response(b"",503),response(audio)]
    assert server.fetch("DTi8wZ1a1TA").error=="download_error"
    assert server.fetch("DTi8wZ1a1TA").audio==audio
    print("PASS: MP3, bearer isolation, redirect rejection, 429, bad media")
