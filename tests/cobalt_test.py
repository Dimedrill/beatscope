import io, json, sys, tempfile
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import cobalt_client as c

class Response(io.BytesIO):
    def __init__(self, value, status=200):
        super().__init__(value if isinstance(value,bytes) else json.dumps(value).encode())
        self.status=status
    def getheader(self,key):
        return "120"

with tempfile.TemporaryDirectory() as tmp, patch.object(c.http.client,"HTTPConnection") as http:
    target=Path(tmp)/"test"
    def attempt(*responses):
        http.return_value.getresponse.side_effect=responses
        return c.download("BaW_jenozKc",target)
    valid=Response(dict(status="tunnel",url="http://127.0.0.1:9000/tunnel?id=a"))
    assert attempt(valid,Response(b"data"))==("ok",None)
    assert target.read_bytes()==b"data"
    assert attempt(Response({},429))==("rate_limited","120")
    assert attempt(Response(dict(status="error",error=dict(code="error.api.youtube.login"))))[0]=="verification"
    assert attempt(Response(dict(status="tunnel",url="https://invalid.example/tunnel")))[0]=="source_error"
    print("Cobalt client OK")
