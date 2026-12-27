import io
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch
from imageio_ffmpeg import get_ffmpeg_exe

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import apify_audio as api

ff = [get_ffmpeg_exe(), "-nostdin", "-v", "error"]

def packets(path):
    return subprocess.check_output(ff + ["-i", str(path), "-map", "0:a:0",
                                        "-c:a", "copy", "-f", "adts", "-"])

with tempfile.TemporaryDirectory() as tmp:
    src, dst = Path(tmp)/"source.mp4", Path(tmp)/"output.m4a"
    subprocess.run(ff + ["-f", "lavfi", "-i", "color=size=64x64",
                         "-f", "lavfi", "-i", "sine=frequency=440",
                         "-t", "1", "-c:v", "mpeg4", "-c:a", "aac", str(src)], check=True)
    video = src.read_bytes()
    status, track = api.extract_track(io.BytesIO(video), str(len(video)))
    assert status == "ok" and track[4:8] == b"ftyp"
    dst.write_bytes(track)
    assert packets(src) == packets(dst)
    assert api.extract_track(io.BytesIO(video), str(len(video)+1))[0] == "download_error"

with patch.object(api, "request_track", side_effect=[("no_track", None), ("ok", b"ID3")]) as call:
    assert api.run("test", "example") == ("ok", b"ID3")
    assert [c.args[2] for c in call.call_args_list] == ["480p", "mp3"]
print("PASS: bit-identical AAC, incomplete download and MP3 fallback")
