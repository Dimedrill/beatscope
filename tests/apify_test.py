import sys,json,os
from pathlib import Path
from unittest.mock import patch,MagicMock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
import apify_audio
from urllib.parse import urlsplit

def resolve(host, *args):
    ip = "127.0.0.1" if host == "invalid.example" else "93.184.216.34"
    return [(None,None,None,None,(ip,443))]

with patch("socket.getaddrinfo",side_effect=resolve),patch("socket.create_connection") as dial:
    target=urlsplit("https://cdn.example/file")
    assert apify_audio.download_connection(target,True) is None
    c=apify_audio.download_connection(target,False)
    with patch.object(c._context,"wrap_socket") as tls:
        c.connect()
        dial.assert_called_once_with(("93.184.216.34",443),35,None)
        assert tls.call_args.kwargs["server_hostname"]=="cdn.example"
    c.close()
    for bad in ["http://cdn.example", "https://user@cdn.example",
                "https://cdn.example:8080", "https://127.0.0.1", "https://[::1]"]:
        assert apify_audio.download_connection(urlsplit(bad),False) is None

def response(body,status=200,header=None):
    res=MagicMock()
    res.status=status
    res.getheader.return_value=header
    res.read.side_effect=[body,b""]
    return res

link="https://balerion.fastsaver.io/dl?x=sample"
item=json.dumps([dict(ok=True,format="mp3",filename="Бит.mp3",download_url=link)]).encode()
with patch("server.urlopen",side_effect=TimeoutError),patch.dict(os.environ,APIFY_TOKEN="example"),patch("socket.getaddrinfo",side_effect=resolve),patch("apify_audio.http.client.HTTPSConnection") as client:
    conn=client.return_value
    audio=b"ID3"+bytes(500)
    conn.getresponse.side_effect=[response(item),response(audio)]
    reply=server.fetch("DTi8wZ1a1TA")
    assert reply.audio==audio and reply.mime=="audio/mpeg" and reply.title=="Бит"
    assert "example" not in str(conn.request.call_args_list[-1])
    conn.getresponse.side_effect=[response(audio)]
    assert server.fetch("DTi8wZ1a1TA").title=="Бит"
    assert conn.request.call_count==3 and conn.request.call_args.args[0]=="GET"
    conn.getresponse.side_effect=[response(item),response(b"",307,"https://cdn.example/a?sig=sample"),response(audio)]
    assert server.fetch("redirect001").audio==audio
    assert conn.request.call_args.args==("GET","/a?sig=sample")
    assert not conn.request.call_args.kwargs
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
