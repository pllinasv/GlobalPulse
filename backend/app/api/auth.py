"""JWT authentication and role protected account management."""

import hashlib
import os
import uuid
from datetime import timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, select, update

from app.db import engine, init_db, now, refresh_tokens, users

router = APIRouter(prefix="/api", tags=["accounts"])
hasher = PasswordHasher()


class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=80, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=128)


class ProfileUpdate(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=80, pattern=r"^[a-zA-Z0-9_.-]+$")


class RoleUpdate(BaseModel):
    role: str = Field(pattern=r"^(user|admin)$")


class TokenRequest(BaseModel):
    refresh_token: str


def _secret() -> str:
    value = os.getenv("JWT_SECRET")
    if not value or len(value) < 32:
        raise HTTPException(503, "JWT_SECRET must be configured with at least 32 characters")
    return value


def _token(user_id: int, role: str, kind: str, minutes: int) -> tuple[str, str]:
    identifier = str(uuid.uuid4())
    token = jwt.encode({"sub": str(user_id), "role": role, "type": kind, "jti": identifier,
                        "exp": now() + timedelta(minutes=minutes)}, _secret(), algorithm="HS256")
    return token, identifier


def _decode(token: str, kind: str) -> dict:
    try:
        claims = jwt.decode(token, _secret(), algorithms=["HS256"], options={"require": ["sub", "type", "jti", "exp"]})
        if claims["type"] != kind:
            raise ValueError("Wrong token type")
        return claims
    except (jwt.PyJWTError, ValueError) as error:
        raise HTTPException(401, "Invalid or expired token") from error


def current_user(authorization: str | None = Header(default=None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Authentication required")
    claims = _decode(authorization[7:], "access")
    with engine.connect() as connection:
        user = connection.execute(select(users).where(and_(users.c.id == int(claims["sub"]), users.c.deleted.is_(False)))).mappings().first()
    if not user:
        raise HTTPException(401, "Account unavailable")
    return dict(user)


def require_admin(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Admin access required")
    return user


def _public(user: dict) -> dict:
    return {"id": user["id"], "username": user["username"], "role": user["role"]}


@router.post("/auth/register", status_code=201)
def register(body: Credentials) -> dict:
    init_db()
    with engine.begin() as connection:
        if connection.execute(select(users.c.id).where(users.c.username == body.username)).first():
            raise HTTPException(409, "Username already exists")
        result = connection.execute(users.insert().values(username=body.username, password_hash=hasher.hash(body.password), role="user", deleted=False, created_at=now()))
        user_id = result.inserted_primary_key[0]
    return {"id": user_id, "username": body.username, "role": "user"}


@router.post("/auth/login")
def login(body: Credentials) -> dict:
    init_db()
    with engine.connect() as connection:
        user = connection.execute(select(users).where(and_(users.c.username == body.username, users.c.deleted.is_(False)))).mappings().first()
    try:
        valid = hasher.verify(user["password_hash"] if user else hasher.hash("unknown-user-placeholder"), body.password)
    except VerifyMismatchError:
        valid = False
    if not user or not valid:
        raise HTTPException(401, "Invalid credentials")
    access, _ = _token(user["id"], user["role"], "access", 30)
    refresh, identifier = _token(user["id"], user["role"], "refresh", 60 * 24 * 7)
    with engine.begin() as connection:
        connection.execute(refresh_tokens.insert().values(jti_hash=hashlib.sha256(identifier.encode()).hexdigest(), user_id=user["id"], expires_at=now() + timedelta(days=7), revoked=False))
    return {"access_token": access, "refresh_token": refresh, "expires_in": 1800, "role": user["role"], "token_type": "bearer"}


@router.post("/auth/refresh")
def refresh(body: TokenRequest) -> dict:
    claims = _decode(body.refresh_token, "refresh")
    key = hashlib.sha256(claims["jti"].encode()).hexdigest()
    with engine.connect() as connection:
        row = connection.execute(select(refresh_tokens).where(refresh_tokens.c.jti_hash == key)).mappings().first()
        user = connection.execute(select(users).where(users.c.id == int(claims["sub"]))).mappings().first()
    if not row or row["revoked"] or not user or user["deleted"]:
        raise HTTPException(401, "Invalid refresh token")
    access, _ = _token(user["id"], user["role"], "access", 30)
    return {"access_token": access, "expires_in": 1800, "role": user["role"], "token_type": "bearer"}


@router.post("/auth/logout", status_code=204)
def logout(body: TokenRequest) -> Response:
    claims = _decode(body.refresh_token, "refresh")
    key = hashlib.sha256(claims["jti"].encode()).hexdigest()
    with engine.begin() as connection:
        result = connection.execute(update(refresh_tokens).where(and_(refresh_tokens.c.jti_hash == key, refresh_tokens.c.revoked.is_(False))).values(revoked=True))
    if not result.rowcount:
        raise HTTPException(401, "Invalid refresh token")
    return Response(status_code=204)


def _profile(user_id: int, actor: dict) -> dict:
    if actor["id"] != user_id and actor["role"] != "admin":
        raise HTTPException(403, "Own account or admin only")
    with engine.connect() as connection:
        user = connection.execute(select(users).where(and_(users.c.id == user_id, users.c.deleted.is_(False)))).mappings().first()
    if not user:
        raise HTTPException(404, "User not found")
    return dict(user)


@router.get("/users/{user_id}")
def get_user(user_id: int, actor: dict = Depends(current_user)) -> dict:
    return _public(_profile(user_id, actor))


@router.put("/users/{user_id}")
def update_user(user_id: int, body: ProfileUpdate, actor: dict = Depends(current_user)) -> dict:
    _profile(user_id, actor)
    if body.username:
        with engine.begin() as connection:
            if connection.execute(select(users.c.id).where(and_(users.c.username == body.username, users.c.id != user_id))).first():
                raise HTTPException(409, "Username already exists")
            connection.execute(update(users).where(users.c.id == user_id).values(username=body.username))
    return _public(_profile(user_id, actor))


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: int, actor: dict = Depends(current_user)) -> Response:
    _profile(user_id, actor)
    with engine.begin() as connection:
        connection.execute(update(users).where(users.c.id == user_id).values(deleted=True))
        connection.execute(update(refresh_tokens).where(refresh_tokens.c.user_id == user_id).values(revoked=True))
    return Response(status_code=204)


@router.get("/users")
def list_users(page: int = 1, limit: int = 20, role: str | None = None, actor: dict = Depends(require_admin)) -> dict:
    if page < 1 or limit < 1 or limit > 100 or role not in (None, "user", "admin"):
        raise HTTPException(400, "Invalid pagination or role")
    condition = users.c.deleted.is_(False)
    if role:
        condition = and_(condition, users.c.role == role)
    with engine.connect() as connection:
        total = connection.scalar(select(func.count()).select_from(users).where(condition))
        rows = connection.execute(select(users).where(condition).order_by(users.c.id).limit(limit).offset((page - 1) * limit)).mappings()
        return {"items": [_public(dict(row)) for row in rows], "total": total, "page": page, "limit": limit}


@router.put("/users/{user_id}/role")
def change_role(user_id: int, body: RoleUpdate, actor: dict = Depends(require_admin)) -> dict:
    _profile(user_id, actor)
    with engine.begin() as connection:
        connection.execute(update(users).where(users.c.id == user_id).values(role=body.role))
    return _public(_profile(user_id, actor))
