"""Member photos, stored as BLOBs in `member_photos`."""

import hashlib

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Member, MemberPhoto, Trainer, TrainerPhoto
from app.models.enums import ActivityKind
from app.services.common import AppError, log


class PhotoTooLarge(AppError):
    status = 413


class UnsupportedPhoto(AppError):
    status = 415


def sniff(data: bytes) -> str | None:
    """Trust the bytes, not the filename or the client's Content-Type."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def validate(data: bytes) -> str:
    if not data:
        raise AppError("The photo is empty")
    if len(data) > settings.photo_max_bytes:
        raise PhotoTooLarge(f"Photo is {len(data) / 1024 / 1024:.1f} MB; the limit is {settings.photo_max_bytes / 1024 / 1024:.0f} MB")
    kind = sniff(data)
    if not kind:
        raise UnsupportedPhoto("Upload a JPEG, PNG or WebP image")
    return kind


def set_photo(db: Session, member: Member, data: bytes, actor_id: int | None) -> MemberPhoto:
    kind = validate(data)
    digest = hashlib.sha256(data).hexdigest()
    photo = db.get(MemberPhoto, member.id)
    if photo is None:
        photo = MemberPhoto(member_id=member.id)
        db.add(photo)
    photo.content = data
    photo.content_type = kind
    photo.size_bytes = len(data)
    photo.sha256 = digest
    photo.uploaded_by_id = actor_id
    db.flush()
    log(db, ActivityKind.member, f"Photo updated for {member.name}", actor_id)
    return photo


def delete_photo(db: Session, member: Member, actor_id: int | None) -> bool:
    photo = db.get(MemberPhoto, member.id)
    if not photo:
        return False
    db.delete(photo)
    log(db, ActivityKind.member, f"Photo removed for {member.name}", actor_id)
    return True


def photo_url(member_id: int, sha256: str | None) -> str | None:
    """Versioned URL, so browsers can cache it forever and still see a new upload."""
    return f"/api/v1/members/{member_id}/photo?v={sha256[:12]}" if sha256 else None


# ── Trainers ───────────────────────────────────────────────────────────────


def set_trainer_photo(db: Session, trainer: Trainer, data: bytes, actor_id: int | None) -> TrainerPhoto:
    kind = validate(data)
    digest = hashlib.sha256(data).hexdigest()
    photo = db.get(TrainerPhoto, trainer.id)
    if photo is None:
        photo = TrainerPhoto(trainer_id=trainer.id)
        db.add(photo)
    photo.content = data
    photo.content_type = kind
    photo.size_bytes = len(data)
    photo.sha256 = digest
    photo.uploaded_by_id = actor_id
    trainer.photo_sha256 = digest
    db.flush()
    return photo


def trainer_photo_url(trainer_id: int, sha256: str | None) -> str | None:
    return f"/api/v1/trainers/{trainer_id}/photo?v={sha256[:12]}" if sha256 else None
