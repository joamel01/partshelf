import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from PIL import Image

from app import create_app

WRITE = {"X-PartShelf": "1"}


def photo(color):
    data = io.BytesIO()
    Image.new("RGB", (850, 300), color).save(data, format="PNG")
    return data.getvalue()


class PartShelfTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.client = create_app(self.root).test_client()

    def save(self, data, files=(), status=200):
        path = "/api/parts" + ("/" + str(data["id"]) if "id" in data else "")
        res = self.client.post(path, headers=WRITE, data={
            "data": json.dumps(data), "files": [(io.BytesIO(raw), name) for name, raw in files]
        })
        self.assertEqual(res.status_code, status, res.data)
        return res.json

    def get_bytes(self, path):
        with self.client.get(path) as res:
            self.assertEqual(res.status_code, 200)
            return res.data

    def library(self):
        return self.client.get("/api/parts").json

    def upload_backup(self, data):
        return self.client.post("/api/restore", headers=WRITE,
                                data={"backup": (io.BytesIO(data), "backup.zip")})

    def test_create_update_history_and_conflict(self):
        self.assertEqual(self.library(), [])
        p = self.save(dict(name="Temperatur", location="Låda ö", quantity=5, properties="I²C"))
        changed = self.save(dict(p, quantity=2, favorite=True))
        self.assertEqual([h["delta"] for h in changed["history"]], [5, -3])
        self.save(dict(p, name="Stale"), status=409)
        self.assertEqual(self.library(), [changed])
        self.assertEqual(create_app(self.root).test_client().get("/api/parts").json, [changed])

    def test_validation(self):
        for attrs in [dict(name=" "), dict(quantity=-1), dict(quantity=0.1), dict(minimum=True),
                      dict(links="javascript:alert(1)"), dict(keep=[-1])]:
            self.save({"name": "Sensor", **attrs}, status=400)
        for filename in ["bad.jpg", "bad.pdf", "../file.png"]:
            self.save(dict(name="Test"), [(filename, b"wrong")], status=400)
        self.assertEqual(self.library(), [])
        self.assertEqual(list((self.root / "files").iterdir()), [])

    def test_attachments_cover_and_shared_file(self):
        red, blue = photo("red"), photo("blue")
        first = self.save(dict(name="A", cover=1), [("red.png", red), ("blue.png", blue)])
        second = self.save(dict(name="B"), [("photo.png", blue)])
        self.assertEqual(self.get_bytes("/files/1/0/original"), blue)
        with Image.open(io.BytesIO(self.get_bytes("/files/1/0/thumb"))) as image:
            self.assertEqual(image.width, 720)
        self.save(dict(first, keep=[1]))
        self.assertEqual(self.get_bytes("/files/1/0/original"), red)
        self.assertEqual(self.get_bytes("/files/2/0/original"), blue)
        self.client.delete("/api/parts/2?revision=" + second["revision"], headers=WRITE)
        self.assertEqual(len(list((self.root / "files").iterdir())), 2)

    def test_multi_picture_jpeg_on_existing_part(self):
        buf = io.BytesIO()
        primary = Image.new("RGB", (1200, 800), "red")
        secondary = Image.new("RGB", (600, 400), "blue")
        primary.save(buf, format="MPO", save_all=True, append_images=[secondary])
        original = buf.getvalue()
        with Image.open(io.BytesIO(original)) as image:
            self.assertEqual(image.format, "MPO")
        part = self.save(dict(name="Sensor", quantity=2))
        saved = self.save(dict(part, cover=0), [("sensor.jpg", original)])
        self.assertEqual(saved["files"][0]["mime"], "image/jpeg")
        self.assertEqual(saved["history"], part["history"])
        self.assertEqual(self.get_bytes("/files/1/0/original"), original)
        with Image.open(io.BytesIO(self.get_bytes("/files/1/0/thumb"))) as preview:
            self.assertEqual(preview.size, (720, 480))
            self.assertGreater(preview.getpixel((0, 0))[0], 240)
        name = self.client.post("/api/backups", headers=WRITE).json["name"]
        backup = self.get_bytes("/backups/" + name)
        self.save(dict(saved, keep=[]))
        self.assertEqual(self.upload_backup(backup).status_code, 200)
        self.assertEqual(self.get_bytes("/files/1/0/original"), original)

    def test_restore_with_originals_and_safety_copy(self):
        raw = photo("green")
        doc = b"%PDF-1.4\n%%EOF"
        part = self.save(dict(name="Green"), [("foto.png", raw), ("manual.pdf", doc)])
        name = self.client.post("/api/backups", headers=WRITE).json["name"]
        data = self.get_bytes("/backups/" + name)
        self.client.delete("/api/parts/1?revision=" + part["revision"], headers=WRITE)
        new = self.save(dict(name="Temporary"))
        res = self.upload_backup(data)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.library()[0]["name"], "Green")
        self.assertEqual(self.get_bytes("/files/1/0/original"), raw)
        self.assertEqual(self.get_bytes("/files/1/1/original"), doc)
        self.assertEqual(self.upload_backup(self.get_bytes("/backups/" + res.json["safety"])).status_code, 200)
        self.assertEqual(self.library()[0]["id"], new["id"])
        self.assertEqual(self.save(dict(name="New"))["id"], 3)

    def test_invalid_archive_preserves_existing_data(self):
        p = self.save(dict(name="Keep"), [("image.png", photo("red"))])
        self.assertEqual(self.upload_backup(b"corrupt").status_code, 400)
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as archive:
            archive.writestr("catalog.json", json.dumps(dict(partshelf=1, parts=[p], sequence=1)))
            archive.writestr("files/" + p["files"][0]["key"], photo("blue"))
        self.assertEqual(self.upload_backup(stream.getvalue()).status_code, 400)
        self.assertEqual(self.library(), [p])

    def test_local_default(self):
        self.assertEqual(self.client.get("/", headers={"Host": "example.org"}).status_code, 403)
        self.assertEqual(self.client.post("/api/backups").status_code, 403)
        self.assertIn(b"Local only", self.get_bytes("/"))
        self.assertIn(b"LAN access", create_app(self.root, lan=True).test_client().get("/").data)


if __name__ == "__main__":
    unittest.main()
