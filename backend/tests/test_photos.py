import hashlib
import json

from app.models import MemberPhoto
from tests.conftest import API, new_member

# smallest valid-looking images: correct magic bytes + some payload
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPEG = b"\xff\xd8\xff\xe0" + b"\x01" * 64


def test_create_member_with_photo_and_plan_in_one_request(desk, db):
    data = {"name": "Kavya Rao", "phone": "+91 90000 22222", "gender": "F", "subscription": {"planId": 1, "payment": {"method": "UPI"}}}
    r = desk.post(f"{API}/members/with-photo", data={"data": json.dumps(data)}, files={"photo": ("me.png", PNG, "image/png")})
    assert r.status_code == 201, r.text
    m = r.json()["member"]
    assert m["hasPhoto"] is True and m["photoUrl"].startswith(f"/api/v1/members/{m['id']}/photo?v=")
    assert r.json()["sale"]["invoice"]["status"] == "paid"

    stored = db.get(MemberPhoto, m["id"])
    assert stored.content == PNG and stored.content_type == "image/png" and stored.sha256 == hashlib.sha256(PNG).hexdigest()

    img = desk.get(m["photoUrl"])
    assert img.status_code == 200 and img.content == PNG and img.headers["content-type"] == "image/png"
    assert "immutable" in img.headers["cache-control"]
    again = desk.get(m["photoUrl"], headers={"if-none-match": img.headers["etag"]})
    assert again.status_code == 304 and again.content == b""

    row = desk.get(f"{API}/members", params={"q": "Kavya"}).json()["items"][0]
    assert row["hasPhoto"] is True and row["photoUrl"] == m["photoUrl"]


def test_bad_photo_rolls_back_the_whole_create(desk):
    data = {"name": "Nope", "phone": "+91 90000 33333", "gender": "M", "subscription": {"planId": 1}}
    r = desk.post(f"{API}/members/with-photo", data={"data": json.dumps(data)}, files={"photo": ("x.png", b"GIF89a" + b"0" * 20, "image/png")})
    assert r.status_code == 415  # content-type header lies; the bytes are a GIF
    assert desk.get(f"{API}/members", params={"q": "+91 90000 33333"}).json()["total"] == 0


def test_create_with_photo_validates_json(desk):
    r = desk.post(f"{API}/members/with-photo", data={"data": json.dumps({"name": "x"})})
    assert r.status_code == 422


def test_replace_limit_and_delete(desk, trainer, monkeypatch):
    from app.config import settings

    m = new_member(desk)["member"]
    assert m["hasPhoto"] is False
    assert desk.get(f"{API}/members/{m['id']}/photo").status_code == 404

    up = desk.put(f"{API}/members/{m['id']}/photo", files={"photo": ("a.jpg", JPEG, "image/jpeg")})
    assert up.status_code == 200 and up.json()["contentType"] == "image/jpeg" and up.json()["sizeBytes"] == len(JPEG)
    up2 = desk.put(f"{API}/members/{m['id']}/photo", files={"photo": ("b.png", PNG, "image/png")})
    assert up2.json()["photoUrl"] != up.json()["photoUrl"]  # new version → new cache key
    assert trainer.get(f"{API}/members/{m['id']}/photo").content == PNG  # any staff can view
    assert trainer.put(f"{API}/members/{m['id']}/photo", files={"photo": ("b.png", PNG)}).status_code == 403

    monkeypatch.setattr(settings, "photo_max_bytes", 32)
    assert desk.put(f"{API}/members/{m['id']}/photo", files={"photo": ("big.png", PNG, "image/png")}).status_code == 413

    assert desk.delete(f"{API}/members/{m['id']}/photo").status_code == 204
    assert desk.get(f"{API}/members/{m['id']}").json()["hasPhoto"] is False
    assert desk.delete(f"{API}/members/{m['id']}/photo").status_code == 404
