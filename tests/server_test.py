import sys,threading,urllib.request,urllib.error,subprocess
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
server.ThreadingHTTPServer.daemon_threads=False
srv=server.ThreadingHTTPServer(('127.0.0.1',0),server.App)
threading.Thread(target=srv.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(srv.server_port)
assert urllib.request.urlopen(url).status==200
def post(data):
 try:
  with urllib.request.urlopen(urllib.request.Request(url+'/api/audio',data,{'Content-Type':'application/json','Origin':server.ORIGIN})) as resp:
   assert resp.headers['Access-Control-Allow-Origin']==server.ORIGIN
   return resp.status,resp.read()
 except urllib.error.HTTPError as ex:return ex.code,None
assert post(b'{"id":"https://invalid.example"}')[0]==400
valid=b'{"id":"AbCdEfG1234"}'
with patch('server.subprocess.run') as proc:
 proc.return_value.returncode=1
 assert post(valid)[0]==502
 proc.return_value.stderr=b"HTTP Error 429: Too Many Requests"
 assert post(valid)[0]==503
 def fake(args,**kw):
  global path
  path=Path(args[-2])
  path.write_bytes(b'audio')
  return subprocess.CompletedProcess(args,0)
 proc.side_effect=fake
 assert post(valid)==(200,b'audio')
 srv.shutdown()
 srv.server_close()
 assert not path.exists()
srv.shutdown()
