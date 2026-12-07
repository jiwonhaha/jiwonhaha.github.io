"""Run from any directory with python3 gausscraft/local/server.py."""
import argparse
import functools
import http.server
import json
import re
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import unquote, urlsplit

from fit_gaussians import fit

HERE = Path(__file__).resolve().parent
SITE = HERE.parent.parent
LIMIT = 512 * 1024**2
EXTENSIONS = {"jpg", "jpeg", "png", "heic", "heif"}
API = "/api/scenes"
active = threading.BoundedSemaphore(1)
lock = threading.Lock()
jobs = {}


def publish(key, **state):
    with lock:
        jobs[key] = {**state, "updated": time.monotonic()}


def reconstruct(key, folder, executable, images):
    try:
        model = folder / "model"
        model.mkdir()
        with subprocess.Popen([executable, images, model], stdout=subprocess.PIPE,
                              text=True) as worker:
            for line in worker.stdout:
                if match := re.fullmatch(r"progress (\d+)\n", line):
                    publish(key, phase="working", percent=int(match[1]) * 60 // 100)
            if worker.wait():
                raise ValueError("Too few views could be matched. Try sharper photos with more overlap.")
        obj = next(model.glob("*.obj"))
        material = next(model.glob("*.mtl"))
        if not any(line.startswith("map_Kd ") for line in material.read_text().splitlines()):
            raise ValueError("Reconstruction produced no photo texture. Try more overlapping views.")
        def fit_progress(done, total):
            publish(key, phase="fitting", percent=60 + 40 * done // max(total, 1))
        fit_progress(0, 1)
        splats, views = fit(obj, material, images, fit_progress)
        publish(key, phase="ready", obj=obj.name, mtl=material.name, gaussians=splats, views=views)
    except Exception as error:
        publish(key, phase="failed", message=str(error) or "No mesh was recovered from these photos.")
    finally:
        shutil.rmtree(folder / "images", ignore_errors=True)
        active.release()


def read_exact(stream, size):
    data = stream.read(size)
    if len(data) != size:
        raise ValueError("The photo upload was interrupted.")
    return data


def receive_photos(stream, length, folder):
    # The blob contains a length-prefixed JSON file table followed by the images.
    size, = struct.unpack(">I", read_exact(stream, 4))
    if not 0 < size <= min(32768, length - 4):
        raise ValueError("Invalid photo list.")
    entries = json.loads(read_exact(stream, size))
    if not isinstance(entries, list) or not 3 <= len(entries) <= 200:
        raise ValueError("Choose between 3 and 200 photos.")
    total = 4 + size
    for entry in entries:
        if (not isinstance(entry, dict) or entry.get("ext") not in EXTENSIONS
                or type(entry.get("size")) is not int or entry["size"] <= 0):
            raise ValueError("Choose JPEG, PNG, or HEIC photos.")
        total += entry["size"]
    if total != length:
        raise ValueError("The photo sizes do not match the upload.")
    folder.mkdir()
    for index, entry in enumerate(entries):
        with (folder / f"{index:04}.{entry['ext']}").open("wb") as output:
            left = entry["size"]
            while left:
                chunk = read_exact(stream, min(left, 1024**2))
                output.write(chunk)
                left -= len(chunk)


class Handler(http.server.SimpleHTTPRequestHandler):
    def reply(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        lego = self.path == API + "/lego"
        if not lego and self.path != API:
            return self.reply(404, {"message": "Unknown endpoint."})
        hosts = {f"{host}:{self.server.server_port}" for host in ("localhost", "127.0.0.1")}
        host = self.headers.get("Host")
        if host not in hosts or self.headers.get("Origin", f"http://{host}") != f"http://{host}":
            return self.reply(403, {"message": "Open the editor on localhost."})
        if not lego and self.headers.get("Content-Type") != "application/octet-stream":
            return self.reply(415, {"message": "Expected a photo upload."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if lego and length != 0:
            return self.reply(400, {"message": "The LEGO dataset is already on this Mac."})
        if not lego and not 4 < length <= LIMIT:
            return self.reply(413, {"message": "Choose up to 512 MB of photos."})
        if not active.acquire(blocking=False):
            return self.reply(409, {"message": "A reconstruction is running. Try again when it finishes."})
        key = uuid.uuid4().hex
        folder = self.server.storage / key
        try:
            with lock:
                expired = [k for k, job in jobs.items() if time.monotonic() - job["updated"] > 3600]
                for k in expired:
                    del jobs[k]
            for k in expired:
                shutil.rmtree(self.server.storage / k, ignore_errors=True)
            folder.mkdir()
            if lego:
                images = SITE / "gausscraft/studio/samples/lego"
            else:
                images = folder / "images"
                receive_photos(self.rfile, length, images)
            publish(key, phase="working", percent=0)
            threading.Thread(target=reconstruct, args=(key, folder, self.server.worker, images), daemon=True).start()
        except (OSError, ValueError, TypeError) as error:
            active.release()
            shutil.rmtree(folder, ignore_errors=True)
            return self.reply(400, {"message": str(error)})
        self.reply(202, {"id": key})

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == API:
            return self.reply(200, {"available": True})
        if path.startswith(API + "/"):
            parts = path[len(API) + 1:].split("/")
            with lock:
                job = jobs.get(parts[0])
            if not job:
                return self.reply(404, {"message": "This reconstruction has expired."})
            if len(parts) == 1:
                return self.reply(200, {k: v for k, v in job.items() if k != "updated"})
            if len(parts) == 2 and job["phase"] == "ready" and re.fullmatch(r"[\w.-]+\.(obj|mtl|png|jpg|bin)", parts[1]):
                file = self.server.storage / parts[0] / "model" / parts[1]
                if file.is_file():
                    with file.open("rb") as data:
                        self.send_response(200)
                        self.send_header("Content-Type", self.guess_type(file.name))
                        self.send_header("Content-Length", str(file.stat().st_size))
                        self.end_headers()
                        shutil.copyfileobj(data, self.wfile)
                    return
            return self.reply(404, {"message": "Unknown reconstruction asset."})
        if any(part.startswith(".") for part in Path(path).parts):
            return self.send_error(404)
        super().do_GET()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    if not (HERE / "node_modules/three/build/three.module.js").exists():
        parser.exit(1, f"Install the editor dependency first: npm ci --prefix {HERE}\n")
    with tempfile.TemporaryDirectory(prefix="gausscraft-") as storage:
        worker = Path(storage) / "reconstruct"
        subprocess.run(["swiftc", "-parse-as-library", HERE / "reconstruct.swift", "-o", worker], check=True)
        handler = functools.partial(Handler, directory=SITE)
        with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
            server.storage = Path(storage)
            server.worker = worker
            print(f"Photo editor: http://127.0.0.1:{args.port}/gausscraft/studio/", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
