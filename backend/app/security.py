from datetime import UTC, datetime, timedelta
from typing import Annotated

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import StaffUser
from app.models.enums import ROLE_RANK, Role

ALGORITHM = "HS256"
_bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


def create_token(user: StaffUser) -> tuple[str, int]:
    expires = settings.jwt_expires_minutes * 60
    payload = {
        "sub": str(user.id),
        "role": user.role.value,
        "exp": datetime.now(UTC) + timedelta(seconds=expires),
        "iat": datetime.now(UTC),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGORITHM), expires


def _unauthorized(detail: str = "Not authenticated") -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail, headers={"WWW-Authenticate": "Bearer"})


def current_user(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Annotated[Session, Depends(get_db)],
) -> StaffUser:
    if not creds:
        raise _unauthorized()
    try:
        payload = jwt.decode(creds.credentials, settings.jwt_secret, algorithms=[ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise _unauthorized("Session expired") from None
    except jwt.PyJWTError:
        raise _unauthorized("Invalid token") from None
    user = db.get(StaffUser, int(payload["sub"]))
    if not user or not user.is_active:
        raise _unauthorized("User disabled")
    return user


def require(min_role: Role):
    """Dependency: the caller must hold `min_role` or higher (trainer < frontdesk < manager < owner)."""

    def dep(user: Annotated[StaffUser, Depends(current_user)]) -> StaffUser:
        if ROLE_RANK[user.role] < ROLE_RANK[min_role]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Requires {min_role.value} access")
        return user

    return dep


DB = Annotated[Session, Depends(get_db)]
AnyStaff = Annotated[StaffUser, Depends(current_user)]
Desk = Annotated[StaffUser, Depends(require(Role.frontdesk))]
Manager = Annotated[StaffUser, Depends(require(Role.manager))]
Owner = Annotated[StaffUser, Depends(require(Role.owner))]
