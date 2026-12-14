"""PartShelf local web app."""
import argparse
import json
import os
import socket
import webbrowser
import zipfile
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import RLock

from flask import Flask, abort, jsonify, render_template, request, send_file
from waitress import serve
from werkzeug.exceptions import HTTPException

import catalog as cat

ROOT = Path(__file__).resolve().parent


def data_folder():
    config = ROOT / "local-data.txt"
    default = ROOT / config.read_text(encoding="utf-8").strip() if config.exists() else Path.home() / "PartShelf"
    return Path(os.getenv("PARTSHELF_DATA", default)).expanduser().resolve()


def create_app(folder=None, lan=False):
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = cat.MAX_ARCHIVE + cat.MB
    folder = Path(folder or data_folder())
    for name in ("files", "backups"):
        (folder / name).mkdir(parents=True, exist_ok=True)
    lock = RLock()

    @contextmanager
    def catalog(write=False):
        with lock, closing(cat.connect(folder)) as db:
            with db:
                if write:
                    db.execute("BEGIN IMMEDIATE")
                yield db
            if write:
                cat.cleanup(db, folder)

    @app.errorhandler(HTTPException)
    def error(exc):
        return jsonify(error=exc.description), exc.code

    @app.errorhandler(ValueError)
    def invalid(exc):
        return jsonify(error=str(exc)), 400

    @app.before_request
    def local_requests():
        # Require the app's custom header on writes to prevent cross-site form posts.
        if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("X-PartShelf") != "1":
            abort(403)
        if not lan and request.host.split(":")[0] not in ("localhost", "127.0.0.1"):
            abort(403)

    @app.after_request
    def headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'")
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/")
    def index():
        return render_template("index.html", lan=lan)

    @app.get("/api/parts")
    def parts():
        with catalog() as db:
            return jsonify(cat.all_parts(db))

    @app.post("/api/parts")
    @app.post("/api/parts/<int:number>")
    def save(number=None):
        request.max_content_length = 110 * cat.MB
        data = json.loads(request.form.get("data", "{}"))
        part = cat.validate(data)
        with TemporaryDirectory(dir=folder) as temp, catalog(True) as db:
            staging = Path(temp)
            old = current(db, number, data.get("revision")) if number is not None else {}
            cat.movement(part, old)
            selected = data.get("keep", [])
            cat.check(isinstance(selected, list) and all(type(i) is int and
                      0 <= i < len(old.get("files", [])) for i in selected))
            files = [old["files"][i] for i in selected]
            for upload in request.files.getlist("files"):
                files.append(cat.store_file(staging, upload.filename, upload.read(cat.MAX_FILE + 1),
                                            upload.filename.lower().endswith(".pdf")))
            cover = data.get("cover")
            if cover is not None:
                cat.check(type(cover) is int and 0 <= cover < len(files)
                          and files[cover]["mime"].startswith("image/"), "Invalid cover photo.")
                files.insert(0, files.pop(cover))
            part["files"] = files
            cat.publish(staging, folder)
            number = cat.record(db, part, number)
        return jsonify(dict(part, id=number))

    def current(db, number, revision):
        row = db.execute("SELECT data FROM parts WHERE id=?", (number,)).fetchone()
        if not row:
            abort(404, "Component no longer exists. Reload the library.")
        old = json.loads(row[0])
        if old["revision"] != revision:
            abort(409, "This component changed elsewhere. Reload the library before editing.")
        return old

    @app.delete("/api/parts/<int:number>")
    def delete(number):
        with catalog(True) as db:
            current(db, number, request.args.get("revision"))
            db.execute("DELETE FROM parts WHERE id=?", (number,))
        return jsonify(ok=True)

    @app.get("/files/<int:number>/<int:index>/<kind>")
    def attachment(number, index, kind):
        with catalog() as db:
            row = db.execute("SELECT data FROM parts WHERE id=?", (number,)).fetchone()
            if not row or kind not in ("thumb", "original"):
                abort(404)
            files = json.loads(row[0])["files"]
            if index >= len(files):
                abort(404)
            item = files[index]
            path = folder / "files" / item["key"]
            if kind == "thumb":
                if not item["mime"].startswith("image/"):
                    abort(404)
                return send_file(path.with_suffix(".png"), mimetype="image/png")
            return send_file(path, mimetype=item["mime"], download_name=item["name"])

    @app.get("/api/backups")
    def backups():
        return jsonify(path=str(folder), files=sorted(
            (p.name for p in (folder / "backups").glob("*.zip")), reverse=True))

    @app.post("/api/backups")
    def backup():
        with catalog() as db:
            return jsonify(name=cat.snapshot(db, folder, "partshelf").name)

    @app.get("/backups/<name>")
    def download(name):
        if name not in {p.name for p in (folder / "backups").glob("*.zip")}:
            abort(404)
        return send_file(folder / "backups" / name, as_attachment=True)

    @app.post("/api/restore")
    def restore():
        upload = request.files.get("backup")
        if not upload:
            abort(400, "Choose a PartShelf ZIP backup.")
        try:
            with catalog(True) as db:
                safety = cat.restore(db, folder, upload.stream)
        except (zipfile.BadZipFile, KeyError, TypeError, ValueError, RuntimeError, EOFError, IndexError):
            abort(400, "Invalid or incomplete PartShelf backup. No changes were made.")
        return jsonify(safety=safety)

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run PartShelf on this computer.")
    parser.add_argument("--lan", action="store_true", help="Allow unauthenticated network access")
    parser.add_argument("--open", action="store_true", help="Open the browser on startup")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    url = f"http://127.0.0.1:{args.port}/"
    application = create_app(lan=args.lan)
    print(f"PartShelf   {url}\nData        {data_folder()}\nPress Ctrl+C to stop.", flush=True)
    if args.lan:
        print("Network access enabled. Anyone who can reach this computer can edit the library.")
        for address in socket.gethostbyname_ex(socket.gethostname())[2]:
            if not address.startswith("127."):
                print(f"Phone       http://{address}:{args.port}/", flush=True)
    if args.open:
        from threading import Timer
        Timer(1, webbrowser.open, args=(url,)).start()
    serve(application, host="0.0.0.0" if args.lan else "127.0.0.1", port=args.port,
          max_request_body_size=cat.MAX_ARCHIVE + cat.MB)
