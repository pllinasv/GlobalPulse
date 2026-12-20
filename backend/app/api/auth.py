"""Access tokens and single-use refresh sessions backed by MongoDB."""

import os
from datetime import timedelta
from typing import Literal
from uuid import uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pymongo.errors import DuplicateKeyError

from app.db import database, now

router = APIRouter(tags=["accounts"])
hasher = PasswordHasher()
dummy = hasher.hash(uuid4().hex)
bearer = HTTPBearer(auto_error=False)
Role = Literal["user", "admin"]
ACCESS = 900
REFRESH = 604800


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: str = Field(max_length=128)


class Register(Credentials):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    password: str = Field(min_length=10, max_length=128)
    role: Role = "user"


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=80, pattern=r"\S")
    email: EmailStr | None = None
    password: str | None = Field(default=None, min_length=10, max_length=128)


class RoleChange(BaseModel):
    role: Role


class Refresh(BaseModel):
    refresh_token: str


def key():
    value = os.environ["JWT_SECRET"]
    if len(value) < 32:
        raise RuntimeError("JWT_SECRET must be at least 32 characters")
    return value


def public(user):
    return {"id": user["_id"], **{k: user[k] for k in ("name", "role", "email")}}


def create(form):
    user = {
        "_id": uuid4().hex,
        "email": form.email.lower(),
        "name": form.name.strip(),
        "role": form.role,
        "hash": hasher.hash(form.password),
        "active": True,
        "version": 1,
    }
    try:
        database().users.insert_one(user)
    except DuplicateKeyError:
        raise HTTPException(409, "Email already registered")
    return public(user)


def bootstrap():
    key()
    db = database()
    db.users.create_index("email", unique=True)
    db.sessions.create_index("expires", expireAfterSeconds=0)
    if os.getenv("ADMIN_PASSWORD") and not db.users.find_one(
        {"role": "admin", "active": True}
    ):
        create(
            Register(
                name="Administrator",
                email=os.environ["ADMIN_EMAIL"],
                password=os.environ["ADMIN_PASSWORD"],
                role="admin",
            )
        )


def decode(token, kind):
    try:
        data = jwt.decode(
            token or "",
            key(),
            algorithms=["HS256"],
            issuer="globalpulse",
            options={"require": ["exp", "sub", "jti", "kind", "version"]},
        )
        if data["kind"] == kind:
            return data
    except jwt.InvalidTokenError:
        pass
    raise HTTPException(401, "Invalid or expired session")


def lookup(data):
    user = database().users.find_one(
        {"_id": data["sub"], "active": True, "version": data["version"]}
    )
    if not user:
        raise HTTPException(401, "Invalid or expired session")
    return user


def current(
    request: Request, auth: HTTPAuthorizationCredentials | None = Depends(bearer)
):
    token = auth.credentials if auth else request.cookies.get("access")
    user = lookup(decode(token, "access"))
    request.state.user_id = user["_id"]
    return user


def admin(user=Depends(current)):
    if user["role"] != "admin":
        raise HTTPException(403, "Administrator required")
    return user


def issue(user, response):
    tokens = {}
    for kind, ttl in [("access", ACCESS), ("refresh", REFRESH)]:
        expiry = now() + timedelta(seconds=ttl)
        sid = uuid4().hex
        token = jwt.encode(
            {
                "iss": "globalpulse",
                "sub": user["_id"],
                "jti": sid,
                "version": user["version"],
                "kind": kind,
                "iat": now(),
                "exp": expiry,
            },
            key(),
            algorithm="HS256",
        )
        if kind == "refresh":
            database().sessions.insert_one(
                {"_id": sid, "user": user["_id"], "expires": expiry}
            )
        response.set_cookie(
            kind,
            token,
            max_age=ttl,
            path="/api",
            httponly=True,
            samesite="strict",
            secure=os.getenv("COOKIE_SECURE") == "true",
        )
        tokens[kind + "_token"] = token
    response.headers["Cache-Control"] = "no-store"
    return {**tokens, "expires_in": ACCESS, "role": user["role"], "user": public(user)}


@router.post("/auth/register", status_code=201)
def register(
    form: Register,
    request: Request,
    auth: HTTPAuthorizationCredentials | None = Depends(bearer),
):
    if form.role == "admin":
        admin(current(request, auth))
    return create(form)


@router.post("/auth/login")
def login(form: Credentials, response: Response):
    user = database().users.find_one({"email": form.email.lower(), "active": True})
    try:
        if hasher.verify(user["hash"] if user else dummy, form.password) and user:
            return issue(user, response)
    except VerificationError:
        pass
    raise HTTPException(401, "Invalid email or password")


def consume(request, form):
    data = decode(
        form.refresh_token if form else request.cookies.get("refresh"), "refresh"
    )
    if not database().sessions.find_one_and_delete(
        {"_id": data["jti"], "user": data["sub"]}
    ):
        raise HTTPException(401, "Invalid or expired session")
    return lookup(data)


@router.post("/auth/refresh")
def refresh(request: Request, response: Response, form: Refresh | None = None):
    return issue(consume(request, form), response)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, form: Refresh | None = None):
    for kind in ("access", "refresh"):
        response.delete_cookie(kind, path="/api")
    consume(request, form)


@router.get("/auth/me")
def me(user=Depends(current)):
    return public(user)


@router.get("/users")
def users(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    role: Role | None = None,
    _=Depends(admin),
):
    q = {"active": True}
    if role:
        q["role"] = role
    store = database().users
    return {
        "total": store.count_documents(q),
        "items": [
            public(u)
            for u in store.find(q).sort("email").skip((page - 1) * limit).limit(limit)
        ],
    }


def permitted(user_id: str, user=Depends(current)):
    if user["_id"] != user_id and user["role"] != "admin":
        raise HTTPException(403, "Access denied")
    target = database().users.find_one({"_id": user_id, "active": True})
    if not target:
        raise HTTPException(404, "User not found")
    return target


@router.get("/users/{user_id}")
def profile(target=Depends(permitted)):
    return public(target)


def update(target, fields):
    if not fields:
        raise HTTPException(400, "No changes supplied")
    if target["role"] == "admin" and (
        fields.get("active") == False or fields.get("role") == "user"
    ):
        if database().users.count_documents({"active": True, "role": "admin"}) < 2:
            raise HTTPException(409, "Keep at least one active administrator")
    patch = {"$set": fields}
    if fields.keys() & {"hash", "active", "role"}:
        patch["$inc"] = {"version": 1}
    try:
        result = database().users.find_one_and_update(
            {"_id": target["_id"], "active": True}, patch, return_document=True
        )
    except DuplicateKeyError:
        raise HTTPException(409, "Email already registered")
    if not result:
        raise HTTPException(404, "User not found")
    return public(result)


@router.put("/users/{user_id}")
def edit(form: Edit, target=Depends(permitted)):
    fields = form.model_dump(exclude_none=True)
    if "email" in fields:
        fields["email"] = fields["email"].lower()
    if "password" in fields:
        fields["hash"] = hasher.hash(fields.pop("password"))
    return update(target, fields)


@router.put("/users/{user_id}/role", dependencies=[Depends(admin)])
def role(form: RoleChange, target=Depends(permitted)):
    return update(target, {"role": form.role})


@router.delete("/users/{user_id}", status_code=204)
def remove(target=Depends(permitted)):
    update(target, {"active": False})
