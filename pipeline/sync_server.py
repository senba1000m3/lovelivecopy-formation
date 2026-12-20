import base64
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import numpy as np
from scipy import signal

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data/output"
PUBLIC = ROOT / "web/public"
FS = 3000
PORT = 18762
ORIGINS = {"https://formation.kannkannna.com", "https://senba1000m3.github.io",
           "http://localhost:5173", "http://127.0.0.1:5173"}
BUSY = threading.Lock()


def video_id(url):
    parsed = urlsplit(url.strip())
    if parsed.scheme not in ("http", "https"):
        raise ValueError
    host = parsed.hostname
    path = parsed.path.strip("/").split("/")
    if host in ("bilibili.com", "www.bilibili.com", "m.bilibili.com") and len(path) == 2 and path[0] == "video":
        if re.fullmatch("BV[a-zA-Z0-9]{10}", path[1]) and parse_qs(parsed.query).get("p", ["1"]) == ["1"]:
            return path[1]
    if host == "youtu.be":
        key = path[0]
    elif host in ("youtube.com", "www.youtube.com", "m.youtube.com"):
        key = path[1] if len(path) == 2 and path[0] in ("shorts", "embed", "live") else parse_qs(parsed.query).get("v", [""])[0]
    else:
        raise ValueError
    if not re.fullmatch(r"[a-zA-Z0-9_-]{11}", key):
        raise ValueError
    return key


def browser_audio(url, folder):
    from playwright.sync_api import sync_playwright, Error
    try:
        with sync_playwright() as driver:
            browser = driver.chromium.launch()
            page = browser.new_page()
            def is_audio(response):
                parsed = urlsplit(response.url)
                return (response.status == 206 and parsed.scheme == "https"
                        and (parsed.hostname or "").endswith(".bilivideo.com")
                        and re.search(r"-302[0-9]{2}[.]m4s$", parsed.path))
            with page.expect_response(is_audio, timeout=18000) as found:
                page.goto(url, wait_until="domcontentloaded")
            response = found.value
            size = int(response.headers["content-range"].split("/")[-1])
            if not 0 < size <= 50000000:
                raise OSError
            encoded = page.evaluate("""async ([url, size]) => {
              const r = await fetch(url, {headers: {Range: "bytes=0-" + (size - 1)}, signal: AbortSignal.timeout(45000)});
              if (!r.ok) throw Error("Audio unavailable");
              const blob = await r.blob();
              return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result.split(",")[1]);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
              });
            }""", [response.url, size])
            raw = base64.b64decode(encoded)
            if len(raw) != size:
                raise OSError
            Path(folder, "track.m4a").write_bytes(raw)
    except (Error, KeyError) as exc:
        raise OSError from exc


def audio(key):
    if not re.fullmatch(r"[a-zA-Z0-9_-]{11}|BV[a-zA-Z0-9]{10}", key):
        raise ValueError
    paths = [PUBLIC / "videos" / (key + ".mp4"), OUTPUT / key / (key + ".wav"),
             *OUTPUT.glob("*/ref_" + key + ".wav"), *OUTPUT.glob(key + ".ref.*"),
             OUTPUT / (key + ".m4a"), OUTPUT / (key + ".mp4")]
    with tempfile.TemporaryDirectory() as folder:
        path = next((p for p in paths if p.is_file()), None)
        if not path:
            url = ("https://www.bilibili.com/video/" if len(key) == 12 else "https://www.youtube.com/watch?v=") + key
            if len(key) == 12:
                try:
                    browser_audio(url, folder)
                except (ImportError, OSError):
                    pass
            if not Path(folder, "track.m4a").is_file():
                subprocess.run(["yt-dlp", "--ignore-config", "--quiet", "--no-warnings", "--no-playlist",
                                "--max-filesize", "50M", "--match-filter", "duration < 1200", "--retries", "1",
                                "-f", "ba/b", "-o", "track.%(ext)s", url], cwd=folder, timeout=100, check=True)
            path = next(Path(folder).glob("track.*"), None)
            if not path:
                raise OSError
        ffmpeg = shutil.which("ffmpeg")
        if not ffmpeg:
            from imageio_ffmpeg import get_ffmpeg_exe
            ffmpeg = get_ffmpeg_exe()
        raw = subprocess.check_output([ffmpeg, "-nostdin", "-loglevel", "error", "-i", str(path),
                                       "-t", "1200", "-ar", str(FS), "-ac", "1", "-f", "f32le", "-"], timeout=35)
    return np.frombuffer(raw, np.float32)


def features(x):
    spec = abs(signal.stft(x, FS, nperseg=240, noverlap=210)[2])[2:114]
    bands = np.log(spec.reshape(28, 4, -1).mean(1) + .0001)
    bands -= bands.mean(1, keepdims=True)
    bands -= bands.mean(0, keepdims=True)
    return bands / (np.linalg.norm(bands, axis=0) + .01)


def align(x, y, start=0, end=None):
    if min(len(x), len(y)) < 8 * FS:
        raise ValueError
    a, b = features(x), features(y)
    stop = min(len(x) / FS, end or len(x) / FS)
    points = []
    windows = range(round(start * 100), int(stop * 100) - 299, 250)
    for i in windows:
        corr = signal.fftconvolve(b, a[:, i:i+300][:, ::-1], mode="valid", axes=1).sum(0) / 300
        j = int(corr.argmax())
        if corr[j] >= .37:
            points.append(((i + 150) / 100, (j - i) / 100))
    groups = []
    for t, offset in points:
        if not groups or abs(offset - groups[-1][-1][1]) > .14:
            groups.append([])
        groups[-1].append((t, offset))
    groups = [g for g in groups if len(g) >= 2]
    if sum(map(len, groups)) < 3:
        raise LookupError
    longest = max(groups, key=len)
    slope = 0
    if longest[-1][0] - longest[0][0] > 25:
        times, offsets = np.array(longest).T
        dt = times[:, None] - times
        far = dt > np.ptp(times) / 3
        slope = float(np.median((offsets[:, None] - offsets)[far] / dt[far]))
        if abs(slope) < .00015 or abs(slope) > .01:
            slope = 0
    def lag(g):
        return round(float(np.median([o - slope*t for t, o in g])), 4)
    cuts = [dict(at=round((prev[-1][0]+g[0][0])/2, 2), offsetSec=lag(g))
            for prev, g in zip(groups, groups[1:]) if abs(lag(g)-lag(prev)) > .06]
    first = groups[0][0][0]
    last = groups[-1][-1][0]
    return dict(offsetSec=lag(groups[0]), driftPerSec=round(slope, 7), syncCuts=cuts,
                clipStartSec=max(0, round((first-1.5)*(1+slope)+lag(groups[0]), 3)) if first-start > 5 and abs(lag(groups[0])) > 5 else 0,
                clipEndSec=round(min(len(y)/FS, (last+1.5)*(1+slope)+lag(groups[-1])) if stop-last > 5 else len(y)/FS, 3),
                coverage=round(100 * sum(map(len, groups)) / len(windows)))


def analyze_request(req):
    try:
        key = video_id(req["url"])
        songs = json.loads((PUBLIC / "songs/index.json").read_text(encoding="utf8"))
        song = next(s for s in songs if s["id"] == req["song"])
        result = align(audio(song["id"]), audio(key), song.get("trimStartSec", 0), song.get("trimEndSec"))
        result["id"] = key
        result["bilibiliId" if len(key) == 12 else "youtubeId"] = key
        return 200, result
    except (ValueError, KeyError, AttributeError, TypeError, StopIteration):
        return (400, {"error": "曲とURLを確認してください。BilibiliはBV形式の動画URLに対応しています。"})
    except LookupError:
        return (422, {"error": "一致する音声が不足しています。別の映像をお試しください。"})
    except (OSError, subprocess.SubprocessError):
        return (502, {"error": "音声を取得できません。公開設定とyt-dlp、ffmpegを確認してください。"})


class Handler(BaseHTTPRequestHandler):
    def allowed(self):
        return (self.path == "/sync" and self.headers.get("Host") == f"127.0.0.1:{PORT}"
                and self.headers.get("Origin") in ORIGINS)

    def reply(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
        self.send_header("Access-Control-Allow-Methods", "POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if not self.allowed():
            return self.send_error(403)
        self.reply(200, {})

    def do_POST(self):
        if not self.allowed() or self.headers.get_content_type() != "application/json":
            return self.send_error(403)
        if not BUSY.acquire(False):
            return self.reply(429, {"error": "別の映像を解析中です。"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 4096:
                raise ValueError
            req = json.loads(self.rfile.read(size))
            self.reply(*analyze_request(req))
        except ValueError:
            self.reply(400, {"error": "リクエストを確認してください。"})
        finally:
            BUSY.release()


if __name__ == "__main__":
    if sys.argv[1:] == ["--once"]:
        print(json.dumps(analyze_request(json.loads(sys.stdin.buffer.read(4097)))))
    else:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
