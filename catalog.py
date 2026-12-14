"""Part validation and portable snapshots. Only generated hashes reach the filesystem."""
import hashlib
import io
import json
import re
import sqlite3
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from uuid import uuid4

from PIL import Image, ImageOps

MB = 1024 * 1024
MAX_FILE = 25 * MB
MAX_ARCHIVE = 2 * 1024 * MB
FIELDS = ("name", "category", "subcategory", "location", "manufacturer", "description",
          "supplier", "price", "purchased", "notes", "projects", "code", "properties", "links")
MIMES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "PDF": "application/pdf"}


def check(condition, message="Invalid component data."):
    if not condition:
        raise ValueError(message)


def connect(folder):
    db = sqlite3.connect(folder / "partshelf.db", timeout=15)
    db.execute("CREATE TABLE IF NOT EXISTS parts (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)")
    return db


def all_parts(db):
    return [dict(json.loads(data), id=number)
            for number, data in db.execute("SELECT id, data FROM parts ORDER BY id DESC")]


def validate(data):
    check(isinstance(data, dict))
    part = {}
    for key in FIELDS:
        value = data.get(key, "")
        check(isinstance(value, str) and len(value) <= 100000)
        part[key] = value.strip()
    check(0 < len(part["name"]) <= 150, "Enter a component name (up to 150 characters).")
    part["category"] = part["category"] or "Other"
    for key in ("quantity", "minimum"):
        number = data.get(key, 0)
        check(type(number) is int and 0 <= number <= 999999999, "Use whole numbers from 0 to 999999999.")
        part[key] = number
    for link in part["links"].splitlines():
        if link.strip():
            parsed = urlsplit(link.strip())
            check(parsed.scheme in ("http", "https") and parsed.hostname,
                  "Enter one full http or https address per line.")
    part["favorite"] = data.get("favorite") is True
    part["revision"] = uuid4().hex
    return part


def store_file(folder, name, raw, pdf):
    check(isinstance(name, str) and 0 < len(name) <= 255 and not re.search(r"[\x00-\x1f/\\]", name),
          "Invalid file name.")
    check(0 < len(raw) <= MAX_FILE, "Each file must be between 1 byte and 25 MB.")
    key = hashlib.sha256(raw).hexdigest()
    if pdf:
        check(raw.startswith(b"%PDF-"), "Choose a PDF document.")
        fmt = "PDF"
    else:
        try:
            with Image.open(io.BytesIO(raw), formats=("JPEG", "PNG", "WEBP")) as img:
                # The JPEG decoder can report MPO for a multi-picture camera JPEG.
                # Preview its primary frame and keep the original file intact.
                fmt = "JPEG" if img.format == "MPO" else img.format
                check(fmt in ("JPEG", "PNG", "WEBP"))
                check(img.width * img.height <= 50000000)
                img.thumbnail((720, 720))
                preview = ImageOps.exif_transpose(img).convert("RGBA")
                preview.save(folder / (key + ".png"), format="PNG")
        except (ValueError, OSError, SyntaxError, Image.DecompressionBombError) as exc:
            raise ValueError("Choose a valid JPEG, PNG or WebP image up to 50 megapixels.") from exc
    (folder / key).write_bytes(raw)
    return dict(name=name, key=key, mime=MIMES[fmt])


def record(db, part, number=None):
    if number is None:
        return db.execute("INSERT INTO parts(data) VALUES (?)", (json.dumps(part),)).lastrowid
    db.execute("INSERT OR REPLACE INTO parts(id,data) VALUES (?,?)", (number, json.dumps(part)))
    return number


def publish(staging, folder):
    for path in staging.iterdir():
        target = folder / "files" / path.name
        if not target.exists():
            path.replace(target)


def cleanup(db, folder):
    keep = set()
    for part in all_parts(db):
        for file in part["files"]:
            keep.update((file["key"], file["key"] + ".png"))
    for path in (folder / "files").iterdir():
        if path.name not in keep and re.fullmatch(r"[a-f0-9]{64}(\.png)?", path.name):
            try:
                path.unlink()
            except OSError:
                pass  # A browser may still be reading it on Windows. Retry after the next edit.


def snapshot(db, folder, prefix):
    parts = all_parts(db)
    filename = datetime.now().strftime(prefix + "-%Y%m%d-%H%M%S-%f.zip")
    dest = folder / "backups" / filename
    temp = dest.with_suffix(".tmp")
    try:
        with zipfile.ZipFile(temp, "w") as archive:
            sequence = db.execute("SELECT seq FROM sqlite_sequence WHERE name='parts'").fetchone()
            manifest = dict(partshelf=1, parts=parts, sequence=sequence[0] if sequence else 0)
            encoded = json.dumps(manifest, ensure_ascii=False).encode("utf-8")
            check(len(encoded) <= 64 * MB, "Catalog is too large for ZIP restore. Copy the data folder instead.")
            archive.writestr("catalog.json", encoded)
            for key in sorted({f["key"] for p in parts for f in p["files"]}):
                archive.write(folder / "files" / key, "files/" + key)
        check(temp.stat().st_size <= MAX_ARCHIVE, "Backup exceeds 2 GB. Copy the data folder instead.")
        temp.replace(dest)
        return dest
    finally:
        temp.unlink(missing_ok=True)


def restore(db, folder, stream):
    with TemporaryDirectory(dir=folder) as temp, zipfile.ZipFile(stream) as archive:
        staging = Path(temp)
        check(sum(f.file_size for f in archive.infolist()) <= MAX_ARCHIVE, "Backup exceeds 2 GB.")
        check(archive.getinfo("catalog.json").file_size <= 64 * MB)
        payload = json.loads(archive.read("catalog.json"))
        check(isinstance(payload, dict) and payload.get("partshelf") == 1)
        check(isinstance(payload["parts"], list))
        rebuilt = {}
        for data in payload["parts"]:
            part = validate(data)
            number = data["id"]
            check(type(number) is int and 0 < number < 2**53 and number not in rebuilt)
            part["history"] = history = data["history"]
            check(isinstance(history, list) and history)
            for entry in history:
                check(isinstance(entry, dict) and isinstance(entry["at"], str)
                      and type(entry["quantity"]) is int and type(entry["delta"]) is int)
            check(history[-1]["quantity"] == part["quantity"])
            part["files"] = []
            check(isinstance(data["files"], list))
            for item in data["files"]:
                key = item["key"]
                check(re.fullmatch("[0-9a-f]{64}", key))
                member = "files/" + key
                check(archive.getinfo(member).file_size <= MAX_FILE)
                stored = store_file(staging, item["name"], archive.read(member),
                                    item["mime"] == MIMES["PDF"])
                check(stored["key"] == key and stored["mime"] == item["mime"])
                part["files"].append(stored)
            rebuilt[number] = part
        seq = payload["sequence"]
        check(type(seq) is int and max(rebuilt, default=0) <= seq < 2**53)
        safety = snapshot(db, folder, "before-restore")
        db.execute("DELETE FROM parts")
        db.execute("DELETE FROM sqlite_sequence WHERE name='parts'")
        db.execute("INSERT INTO sqlite_sequence(name,seq) VALUES('parts',?)", (seq,))
        for number, part in rebuilt.items():
            record(db, part, number)
        publish(staging, folder)
        return safety.name


def movement(part, old):
    part["history"] = old.get("history", [])
    delta = part["quantity"] - old.get("quantity", 0)
    if delta or not part["history"]:
        part["history"].append(dict(quantity=part["quantity"], delta=delta,
                                    at=datetime.now(timezone.utc).isoformat()))
