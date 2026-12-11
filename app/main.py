# Handsgram 1.0 — server. Built from parts: core / auth / profile / chats / messages / social / realtime.
import os
import re
import hmac
import json
import time
import base64
import hashlib
import secrets
import sqlite3
import asyncio
import urllib.request
import urllib.parse
import urllib.error
from collections import defaultdict, deque
from contextlib import contextmanager, asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Optional, List

from fastapi import (FastAPI, HTTPException, Depends, WebSocket, WebSocketDisconnect, Header,
                     UploadFile, File, Form, Request)
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.getenv("DATABASE_PATH", "handsgram.db")
SECRET = os.getenv("HANDSGRAM_SECRET", "dev-only-change-this-secret-before-deploying")
UPLOAD_DIR = os.getenv("UPLOAD_DIR", "uploads")
AVATAR_DIR = os.path.join(UPLOAD_DIR, "avatars")
FILE_DIR = os.path.join(UPLOAD_DIR, "files")
for _d in (AVATAR_DIR, FILE_DIR):
    os.makedirs(_d, exist_ok=True)
SCHEMA_VERSION = 5
VERSION = "1.0.0"

SMS_PROVIDER = os.getenv("SMS_PROVIDER", "console").lower()      # console | twilio | webhook
SMS_DEV_SHOW_CODE = os.getenv("SMS_DEV_SHOW_CODE", "") == "1"    # TESTING ONLY: returns the code to the browser

# ---------------------------------------------------------------- perks / collectibles / gifts
def _parse_perk_users() -> dict:
    raw = os.getenv("HANDSGRAM_PERK_USERS", "one:FOUNDER,dev:DEV")
    out = {}
    for part in raw.split(","):
        if ":" in part:
            name, badge = part.split(":", 1)
            out[name.strip().lower().lstrip("@")] = badge.strip().upper()[:12]
    return out


PERK_USERS = _parse_perk_users()
RESERVED = set(PERK_USERS)
FOUNDER_CODE = os.getenv("HANDSGRAM_FOUNDER_CODE") or secrets.token_urlsafe(9)

COLLECTIBLE_SEED = {  # username: (price in sparks or None = not for sale, tier)
    "one": (None, "legendary"), "dev": (None, "legendary"),
    "king": (2500, "epic"), "vip": (4000, "epic"), "pro": (3500, "epic"), "top": (3500, "epic"),
    "neo": (3500, "epic"), "ace": (3500, "epic"), "max": (3000, "epic"), "fox": (2500, "epic"),
    "hand": (3000, "epic"), "hands": (1500, "rare"), "gold": (1500, "rare"), "star": (1500, "rare"),
    "boss": (1500, "rare"), "moon": (1200, "rare"), "sun": (3500, "epic"),
}
GIFTS = [
    {"code": "heart", "name": "Сердце", "emoji": "❤️", "price": 15, "supply": None, "hue": 350},
    {"code": "teddy", "name": "Мишка", "emoji": "🧸", "price": 25, "supply": None, "hue": 28},
    {"code": "rose", "name": "Роза", "emoji": "🌹", "price": 25, "supply": None, "hue": 345},
    {"code": "cake", "name": "Торт", "emoji": "🎂", "price": 50, "supply": None, "hue": 310},
    {"code": "bouquet", "name": "Букет", "emoji": "💐", "price": 50, "supply": None, "hue": 140},
    {"code": "rocket", "name": "Ракета", "emoji": "🚀", "price": 100, "supply": None, "hue": 210},
    {"code": "trophy", "name": "Кубок", "emoji": "🏆", "price": 100, "supply": None, "hue": 45},
    {"code": "ring", "name": "Кольцо", "emoji": "💍", "price": 250, "supply": None, "hue": 190},
    {"code": "diamond", "name": "Бриллиант", "emoji": "💎", "price": 500, "supply": None, "hue": 195},
    {"code": "crown", "name": "Корона", "emoji": "👑", "price": 1000, "supply": 100, "hue": 45},
    {"code": "hand", "name": "Золотая рука", "emoji": "✋", "price": 2000, "supply": 50, "hue": 40},
    {"code": "dragon", "name": "Дракон", "emoji": "🐉", "price": 5000, "supply": 10, "hue": 150},
]
GIFT_BY_CODE = {g["code"]: g for g in GIFTS}
START_BALANCE, FOUNDER_BALANCE, BONUS_AMOUNT = 100, 10000, 25
ALLOWED_REACTIONS = ("👍", "❤️", "😂", "😮", "😢", "🔥", "👏", "🎉")

_is_bool = lambda v: isinstance(v, bool)
_is_int = lambda lo, hi: (lambda v: isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi)
DEFAULT_SETTINGS = {
    "sound": True, "sound_tone": "chime", "sound_volume": 70, "desktop_notifications": False, "preview": True,
    "last_seen": "everyone", "read_receipts": True, "show_phone": False, "calls": "everyone",
    "theme": "dark", "hue": 209, "wallpaper": "default", "text_size": 15, "enter_send": True,
}
SETTING_RULES = {
    "sound": _is_bool, "sound_tone": lambda v: v in ("chime", "pop", "glass"), "sound_volume": _is_int(0, 100),
    "desktop_notifications": _is_bool, "preview": _is_bool,
    "last_seen": lambda v: v in ("everyone", "nobody"), "read_receipts": _is_bool, "show_phone": _is_bool,
    "calls": lambda v: v in ("everyone", "nobody"),
    "theme": lambda v: v in ("dark", "light", "auto"), "hue": _is_int(0, 360),
    "wallpaper": lambda v: v in ("default", "plain", "dots", "mint", "dusk"),
    "text_size": _is_int(12, 20), "enter_send": _is_bool,
}
DEFAULT_STYLE = {"name_style": 0, "cover": 0, "status_emoji": "", "pattern": ""}
STYLE_RULES = {
    "name_style": _is_int(0, 5), "cover": _is_int(0, 5),
    "status_emoji": lambda v: isinstance(v, str) and len(v) <= 8 and v.isprintable(),
    "pattern": lambda v: isinstance(v, str) and len(v) <= 8 and v.isprintable(),
}

# ---------------------------------------------------------------- in-memory state
COLLECT_OWNER: dict = {}      # username -> owner id (None = for sale / unclaimed)
BLOCKS: set = set()           # (blocker_id, blocked_id)
ws_conns: dict = {}           # user_id -> set(WebSocket)
ws_sid: dict = {}             # WebSocket -> session id
sms_codes: dict = {}          # phone -> {code, exp, tries, sent}
calls: dict = {}              # call_id -> state
user_call: dict = {}          # user_id -> call_id
_hits = defaultdict(deque)


# ---------------------------------------------------------------- database
@contextmanager
def conn():
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    try:
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT UNIQUE, username TEXT UNIQUE, password_hash TEXT,
  display_name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', avatar TEXT, last_seen TEXT,
  settings TEXT NOT NULL DEFAULT '{}', style TEXT NOT NULL DEFAULT '{}', is_premium INTEGER NOT NULL DEFAULT 0,
  balance INTEGER NOT NULL DEFAULT 100, last_bonus TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, device TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, last_active TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, pair_key TEXT UNIQUE, title TEXT NOT NULL DEFAULT '',
  invite_code TEXT UNIQUE, pinned_msg INTEGER, created_by INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_members (
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member', last_read_id INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0, cleared_id INTEGER NOT NULL DEFAULT 0, joined_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, user_id));
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL DEFAULT 'text', body TEXT NOT NULL DEFAULT '',
  media TEXT, fwd TEXT, reply_to INTEGER, gift_id INTEGER, edited_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS message_hidden (user_id INTEGER NOT NULL, message_id INTEGER NOT NULL, PRIMARY KEY (user_id, message_id));
CREATE TABLE IF NOT EXISTS reactions (message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (message_id, user_id));
CREATE TABLE IF NOT EXISTS user_gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id), note TEXT NOT NULL DEFAULT '', number INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS blocks (blocker_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE IF NOT EXISTS collectibles (username TEXT PRIMARY KEY, tier TEXT NOT NULL, price INTEGER, owner_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, id);
CREATE INDEX IF NOT EXISTS idx_members_user ON chat_members(user_id);
CREATE INDEX IF NOT EXISTS idx_gifts_owner ON user_gifts(owner_id, id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
"""


def init_db():
    # An older (0.x) database has a different layout. Keep it as a backup and start clean.
    if os.path.exists(DB_PATH):
        c = sqlite3.connect(DB_PATH)
        try:
            ver = c.execute("PRAGMA user_version").fetchone()[0]
            has_users = c.execute("SELECT 1 FROM sqlite_master WHERE name='users'").fetchone()
        finally:
            c.close()
        if has_users and ver != SCHEMA_VERSION:
            backup = f"{DB_PATH}.old-{int(time.time())}"
            os.replace(DB_PATH, backup)
            for ext in ("-wal", "-shm"):
                if os.path.exists(DB_PATH + ext):
                    os.remove(DB_PATH + ext)
            print(f"[HANDSGRAM] Старая база сохранена как {backup}, создана новая.")
    with conn() as con:
        con.execute("PRAGMA journal_mode = WAL")
        con.executescript(SCHEMA)
        con.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        for name, (price, tier) in COLLECTIBLE_SEED.items():
            con.execute("INSERT OR IGNORE INTO collectibles(username,tier,price) VALUES(?,?,?)", (name, tier, price))
        con.execute("""UPDATE collectibles SET owner_id=(SELECT id FROM users WHERE username=collectibles.username)
                       WHERE owner_id IS NULL AND EXISTS (SELECT 1 FROM users WHERE username=collectibles.username)""")
        COLLECT_OWNER.clear()
        COLLECT_OWNER.update({r["username"]: r["owner_id"] for r in con.execute("SELECT username, owner_id FROM collectibles")})
        BLOCKS.clear()
        BLOCKS.update((r[0], r[1]) for r in con.execute("SELECT blocker_id, blocked_id FROM blocks"))


def announce():
    free = [u for u in sorted(RESERVED) if COLLECT_OWNER.get(u) is None]
    print(f"\n[HANDSGRAM {VERSION}] SMS-провайдер: {SMS_PROVIDER}" + (" (код показывается в приложении — только для тестов!)" if SMS_PROVIDER == "console" and SMS_DEV_SHOW_CODE else ""))
    if free:
        print("[HANDSGRAM] Свободные юзернеймы основателей: " + ", ".join("@" + u for u in free))
        print(f"[HANDSGRAM] Код основателя (Настройки → Коллекционные юзернеймы → «Я основатель»): {FOUNDER_CODE}\n")


@asynccontextmanager
async def lifespan(_app):
    init_db()
    announce()
    yield


app = FastAPI(title="Handsgram API", version=VERSION, lifespan=lifespan)
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")
app.mount("/media/avatars", StaticFiles(directory=AVATAR_DIR), name="avatars")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path == "/" or request.url.path.startswith("/static"):
        resp.headers["Cache-Control"] = "no-cache"
    return resp


# ---------------------------------------------------------------- helpers
def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def safe_json(raw, default=None):
    try:
        v = json.loads(raw) if raw else default
        return v if v is not None else default
    except Exception:
        return default


def get_settings(row) -> dict:
    stored = safe_json(row["settings"], {}) or {}
    return {**DEFAULT_SETTINGS, **{k: v for k, v in stored.items() if k in DEFAULT_SETTINGS}}


def get_style(row) -> dict:
    stored = safe_json(row["style"], {}) or {}
    return {**DEFAULT_STYLE, **{k: v for k, v in stored.items() if k in DEFAULT_STYLE}}


def perks_of(row) -> Optional[dict]:
    badge = PERK_USERS.get(row["username"]) if row["username"] else None
    if not badge and row["is_premium"]:
        badge = "PREMIUM"
    return {"badge": badge, **get_style(row)} if badge else None


def public_user(row) -> dict:
    d = {
        "id": row["id"], "username": row["username"], "display_name": row["display_name"], "bio": row["bio"],
        "avatar": f"/media/avatars/{row['avatar']}" if row["avatar"] else None, "perks": perks_of(row),
        "collectible": bool(row["username"]) and COLLECT_OWNER.get(row["username"]) == row["id"],
    }
    if get_settings(row)["show_phone"]:
        d["phone"] = row["phone"]
    return d


def me_dict(row) -> dict:
    d = public_user(row)
    d.update({"phone": row["phone"], "settings": get_settings(row), "style": get_style(row),
              "has_password": bool(row["password_hash"]), "balance": row["balance"]})
    return d


def presence_of(row, viewer_id=None) -> dict:
    if viewer_id != row["id"] and ((row["id"], viewer_id) in BLOCKS or get_settings(row)["last_seen"] == "nobody"):
        return {"hidden": True, "online": False, "last_seen": None}
    return {"hidden": False, "online": bool(ws_conns.get(row["id"])), "last_seen": row["last_seen"]}


def rate_limit(key: str, limit: int, window: int):
    t = time.time()
    q = _hits[key]
    while q and q[0] < t - window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Слишком много запросов, подождите немного")
    q.append(t)


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "?")


async def push(uid: int, payload: dict):
    for ws in list(ws_conns.get(uid, ())):
        try:
            await ws.send_json(payload)
        except Exception:
            ws_conns.get(uid, set()).discard(ws)


def co_members(con, uid: int) -> list:
    rows = con.execute("""SELECT DISTINCT b.user_id FROM chat_members a
        JOIN chat_members b ON b.chat_id = a.chat_id AND b.user_id <> a.user_id WHERE a.user_id = ?""", (uid,)).fetchall()
    return [r[0] for r in rows]


async def broadcast_presence(uid: int):
    with conn() as con:
        row = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        peers = co_members(con, uid)
    if row:
        for pid in peers:
            await push(pid, {"type": "presence", "user_id": uid, "presence": presence_of(row, pid)})


async def broadcast_profile(uid: int):
    with conn() as con:
        row = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        peers = co_members(con, uid)
    ev = {"type": "profile", "user": public_user(row)}
    for pid in peers + [uid]:
        await push(pid, ev)


def norm_username(raw: str) -> str:
    return (raw or "").strip().lower().lstrip("@")


def check_username(username: str):
    if not re.fullmatch(r"[a-z][a-z0-9_]{2,23}", username):
        raise HTTPException(400, "Username: 3–24 символа, латиница, цифры и _, начинается с буквы")


# ================================================================ auth: SMS, password, sessions
def hash_token(tok: str) -> str:
    return hashlib.sha256((SECRET + tok).encode()).hexdigest()


def hash_password(password: str, salt: Optional[bytes] = None) -> str:
    salt = salt or secrets.token_bytes(16)
    return base64.urlsafe_b64encode(salt + hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)).decode()


def verify_password(password: str, stored: str) -> bool:
    try:
        raw = base64.urlsafe_b64decode(stored.encode())
        return hmac.compare_digest(hashlib.scrypt(password.encode(), salt=raw[:16], n=2**14, r=8, p=1), raw[16:])
    except Exception:
        return False


def device_name(ua: str) -> str:
    ua = ua or ""
    os_ = ("iPhone" if "iPhone" in ua else "iPad" if "iPad" in ua else "Android" if "Android" in ua else
           "Windows" if "Windows" in ua else "Mac" if "Macintosh" in ua else "Linux" if "Linux" in ua else "Устройство")
    br = ("Edge" if "Edg/" in ua else "Opera" if "OPR/" in ua else "Chrome" if ("Chrome/" in ua or "CriOS" in ua) else
          "Firefox" if "Firefox" in ua else "Safari" if "Safari" in ua else "Браузер")
    return f"{br} · {os_}"


def create_session(con, uid: int, request: Request) -> str:
    token = secrets.token_urlsafe(32)
    con.execute("INSERT INTO sessions(user_id,token_hash,device,ip,created_at,last_active) VALUES(?,?,?,?,?,?)",
                (uid, hash_token(token), device_name(request.headers.get("user-agent", "")), client_ip(request), now(), now()))
    return token


def user_from_token(con, token: str):
    return con.execute("SELECT u.*, s.id AS sid FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?",
                       (hash_token(token),)).fetchone()


def current_user(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in required")
    with conn() as con:
        row = user_from_token(con, authorization[7:])
        if not row:
            raise HTTPException(401, "Session expired")
        cutoff = (datetime.now(timezone.utc) - timedelta(seconds=60)).isoformat()
        con.execute("UPDATE sessions SET last_active=? WHERE id=? AND last_active<?", (now(), row["sid"], cutoff))
    return dict(row)


# ---- SMS delivery. Real SMS needs an account with a provider (Twilio or any HTTP gateway).
def normalize_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 11 and digits.startswith("8"):
        digits = "7" + digits[1:]
    if not 8 <= len(digits) <= 15:
        raise HTTPException(400, "Введите номер в международном формате, например +49 151 2345678")
    return "+" + digits


def _post(url: str, body: bytes, headers: dict):
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=12) as r:
        return r.status


def _deliver_sms(phone: str, text: str):
    if SMS_PROVIDER == "twilio":
        sid, tok = os.getenv("TWILIO_ACCOUNT_SID", ""), os.getenv("TWILIO_AUTH_TOKEN", "")
        data = {"To": phone, "Body": text}
        if os.getenv("TWILIO_MESSAGING_SERVICE_SID"):
            data["MessagingServiceSid"] = os.getenv("TWILIO_MESSAGING_SERVICE_SID")
        else:
            data["From"] = os.getenv("TWILIO_FROM", "")
        auth = base64.b64encode(f"{sid}:{tok}".encode()).decode()
        _post(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json", urllib.parse.urlencode(data).encode(),
              {"Authorization": "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded"})
    elif SMS_PROVIDER == "webhook":  # any gateway: we POST {"to","text"} as JSON
        headers = {"Content-Type": "application/json"}
        if os.getenv("SMS_WEBHOOK_TOKEN"):
            headers["Authorization"] = "Bearer " + os.getenv("SMS_WEBHOOK_TOKEN")
        _post(os.getenv("SMS_WEBHOOK_URL", ""), json.dumps({"to": phone, "text": text}).encode(), headers)
    else:
        print(f"\n[HANDSGRAM SMS → {phone}] {text}\n")


async def send_sms(phone: str, text: str):
    try:
        await asyncio.to_thread(_deliver_sms, phone, text)
    except Exception as e:
        print(f"[HANDSGRAM] SMS error: {e!r}")
        raise HTTPException(502, "Не удалось отправить SMS. Проверьте настройки SMS-провайдера.")


class SmsSendBody(BaseModel):
    phone: str = Field(min_length=1, max_length=24)


class SmsVerifyBody(BaseModel):
    phone: str = Field(min_length=1, max_length=24)
    code: str = Field(min_length=4, max_length=8)


class LoginBody(BaseModel):
    username: str
    password: str


@app.get("/")
def home():
    return FileResponse(os.path.join(BASE_DIR, "static", "index.html"))


@app.get("/api/config")
def config():
    try:
        ice = json.loads(os.getenv("HANDSGRAM_ICE_SERVERS", ""))
    except Exception:
        ice = [
            {"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]},
            # free public relay: helps when direct peer-to-peer is impossible; set your own TURN for reliability
            {"urls": ["turn:openrelay.metered.ca:80", "turn:openrelay.metered.ca:443", "turns:openrelay.metered.ca:443?transport=tcp"],
             "username": "openrelayproject", "credential": "openrelayproject"},
        ]
    return {"ice": ice, "sms_provider": SMS_PROVIDER, "version": VERSION, "reserved": sorted(RESERVED)}


@app.post("/api/auth/sms/send")
async def sms_send(data: SmsSendBody, request: Request):
    phone = normalize_phone(data.phone)
    rate_limit("sms-ip:" + client_ip(request), 15, 3600)
    rate_limit("sms:" + phone, 4, 600)
    rec = sms_codes.get(phone)
    if rec and time.time() - rec["sent"] < 30:
        raise HTTPException(429, f"Повторная отправка через {int(30 - (time.time() - rec['sent']))} сек.")
    code = f"{secrets.randbelow(100000):05d}"
    sms_codes[phone] = {"code": code, "exp": time.time() + 300, "tries": 0, "sent": time.time()}
    await send_sms(phone, f"Handsgram: ваш код {code}. Никому его не сообщайте.")
    out = {"ok": True, "retry_in": 30, "provider": SMS_PROVIDER, "phone": phone}
    if SMS_PROVIDER == "console" and SMS_DEV_SHOW_CODE:
        out["dev_code"] = code
    return out


@app.post("/api/auth/sms/verify")
def sms_verify(data: SmsVerifyBody, request: Request):
    phone = normalize_phone(data.phone)
    rec = sms_codes.get(phone)
    if not rec or rec["exp"] < time.time():
        raise HTTPException(400, "Код устарел, запросите новый")
    rec["tries"] += 1
    if rec["tries"] > 5:
        sms_codes.pop(phone, None)
        raise HTTPException(429, "Слишком много попыток, запросите новый код")
    if not hmac.compare_digest(rec["code"], data.code.strip()):
        raise HTTPException(400, "Неверный код")
    sms_codes.pop(phone, None)
    with conn() as con:
        user = con.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
        new_user = user is None
        uid = con.execute("INSERT INTO users(phone,display_name,created_at,balance) VALUES(?,?,?,?)",
                          (phone, "Пользователь", now(), START_BALANCE)).lastrowid if new_user else user["id"]
        token = create_session(con, uid, request)
        row = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    return {"token": token, "new_user": new_user, "user": me_dict(row)}


@app.post("/api/auth/login")
def login(data: LoginBody, request: Request):
    username = norm_username(data.username)
    rate_limit(f"login:{client_ip(request)}:{username}", 8, 300)
    with conn() as con:
        user = con.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        if not user or not user["password_hash"] or not verify_password(data.password, user["password_hash"]):
            raise HTTPException(401, "Неверный логин или пароль")
        token = create_session(con, user["id"], request)
    return {"token": token, "new_user": False, "user": me_dict(user)}


@app.post("/api/auth/logout")
def logout(user=Depends(current_user)):
    with conn() as con:
        con.execute("DELETE FROM sessions WHERE id=?", (user["sid"],))
    return {"ok": True}


@app.get("/api/sessions")
def list_sessions(user=Depends(current_user)):
    with conn() as con:
        rows = con.execute("SELECT id, device, ip, created_at, last_active FROM sessions WHERE user_id=? ORDER BY last_active DESC", (user["id"],)).fetchall()
    return {"sessions": [{**dict(r), "current": r["id"] == user["sid"], "online": any(ws_sid.get(w) == r["id"] for w in ws_conns.get(user["id"], ()))} for r in rows]}


async def kick_session(uid: int, sid: int):
    for ws in list(ws_conns.get(uid, ())):
        if ws_sid.get(ws) == sid:
            try:
                await ws.close(code=4001)
            except Exception:
                pass


@app.delete("/api/sessions/{sid}")
async def end_session(sid: int, user=Depends(current_user)):
    with conn() as con:
        if con.execute("DELETE FROM sessions WHERE id=? AND user_id=?", (sid, user["id"])).rowcount == 0:
            raise HTTPException(404, "Сеанс не найден")
    await kick_session(user["id"], sid)
    return {"ok": True}


@app.delete("/api/sessions")
async def end_other_sessions(user=Depends(current_user)):
    with conn() as con:
        ids = [r[0] for r in con.execute("SELECT id FROM sessions WHERE user_id=? AND id<>?", (user["id"], user["sid"]))]
        con.execute("DELETE FROM sessions WHERE user_id=? AND id<>?", (user["id"], user["sid"]))
    for sid in ids:
        await kick_session(user["id"], sid)
    return {"ok": True, "ended": len(ids)}


# ================================================================ profile, users, settings
class ProfileBody(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    username: Optional[str] = Field(default=None, max_length=25)
    bio: Optional[str] = Field(default=None, max_length=160)
    settings: Optional[dict] = None
    style: Optional[dict] = None


class PasswordBody(BaseModel):
    old_password: str = ""
    new_password: str = Field(min_length=8, max_length=128)


@app.get("/api/me")
def me(user=Depends(current_user)):
    return me_dict(user)


@app.patch("/api/me")
async def update_me(data: ProfileBody, user=Depends(current_user)):
    sets, params = [], []
    if data.display_name is not None:
        name = data.display_name.strip()
        if not name:
            raise HTTPException(400, "Имя не может быть пустым")
        sets.append("display_name=?"); params.append(name)
    if data.bio is not None:
        sets.append("bio=?"); params.append(data.bio.strip())
    if data.username is not None:
        new = norm_username(data.username)
        if new != (user["username"] or ""):
            check_username(new)
            if (new in COLLECT_OWNER or new in RESERVED) and COLLECT_OWNER.get(new) != user["id"]:
                raise HTTPException(403, "Это коллекционный username. Его можно получить в настройках")
            with conn() as con:
                if con.execute("SELECT 1 FROM users WHERE username=? AND id<>?", (new, user["id"])).fetchone():
                    raise HTTPException(409, "Этот username уже занят")
            sets.append("username=?"); params.append(new)
    privacy_changed = False
    if data.settings is not None:
        cur = get_settings(user)
        for k, v in data.settings.items():
            rule = SETTING_RULES.get(k)
            if not rule or not rule(v):
                raise HTTPException(400, f"Неверная настройка: {k}")
            cur[k] = v
        privacy_changed = "last_seen" in data.settings
        sets.append("settings=?"); params.append(json.dumps(cur))
    if data.style is not None:
        if not perks_of(user):
            raise HTTPException(403, "Оформление профиля пока доступно только для @one и @dev (позже — Premium)")
        cur = get_style(user)
        for k, v in data.style.items():
            rule = STYLE_RULES.get(k)
            if not rule or not rule(v):
                raise HTTPException(400, f"Неверное значение: {k}")
            cur[k] = v
        sets.append("style=?"); params.append(json.dumps(cur))
    if sets:
        with conn() as con:
            con.execute(f"UPDATE users SET {', '.join(sets)} WHERE id=?", (*params, user["id"]))
    with conn() as con:
        row = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    if any(s.split("=")[0] in ("display_name", "bio", "username", "style", "settings") for s in sets):
        await broadcast_profile(user["id"])
    if privacy_changed:
        await broadcast_presence(user["id"])
    return me_dict(row)


def sniff_image(b: bytes) -> Optional[str]:
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if b.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if b[:4] == b"GIF8":
        return "gif"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    return None


def _drop_file(directory: str, name: Optional[str]):
    if name:
        try:
            os.remove(os.path.join(directory, os.path.basename(name)))
        except OSError:
            pass


@app.post("/api/me/avatar")
async def upload_avatar(file: UploadFile = File(...), user=Depends(current_user)):
    rate_limit(f"avatar:{user['id']}", 10, 600)
    data = await file.read(3 * 1024 * 1024 + 1)
    if len(data) > 3 * 1024 * 1024:
        raise HTTPException(413, "Файл больше 3 МБ")
    ext = sniff_image(data)
    if not ext:
        raise HTTPException(400, "Поддерживаются PNG, JPEG, GIF и WebP")
    name = f"{user['id']}-{secrets.token_hex(6)}.{ext}"
    with open(os.path.join(AVATAR_DIR, name), "wb") as f:
        f.write(data)
    with conn() as con:
        con.execute("UPDATE users SET avatar=? WHERE id=?", (name, user["id"]))
        row = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    _drop_file(AVATAR_DIR, user["avatar"])
    await broadcast_profile(user["id"])
    return me_dict(row)


@app.delete("/api/me/avatar")
async def delete_avatar(user=Depends(current_user)):
    with conn() as con:
        con.execute("UPDATE users SET avatar=NULL WHERE id=?", (user["id"],))
        row = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    _drop_file(AVATAR_DIR, user["avatar"])
    await broadcast_profile(user["id"])
    return me_dict(row)


@app.post("/api/me/password")
def set_password(data: PasswordBody, user=Depends(current_user)):
    rate_limit(f"pw:{user['id']}", 6, 600)
    if user["password_hash"] and not verify_password(data.old_password, user["password_hash"]):
        raise HTTPException(400, "Текущий пароль неверный")
    if not user["username"]:
        raise HTTPException(400, "Сначала задайте username — по нему вы будете входить")
    with conn() as con:
        con.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(data.new_password), user["id"]))
    return {"ok": True}


@app.get("/api/users/search")
def search_users(q: str, user=Depends(current_user)):
    q = q.strip().lower().lstrip("@")
    if len(q) < 2:
        return {"users": []}
    esc = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    with conn() as con:
        rows = con.execute("""SELECT * FROM users WHERE id<>? AND username IS NOT NULL
            AND (username LIKE ? ESCAPE '\\' OR lower(display_name) LIKE ? ESCAPE '\\')
            ORDER BY (username LIKE ? ESCAPE '\\') DESC, username LIMIT 20""",
                           (user["id"], f"%{esc}%", f"%{esc}%", f"{esc}%")).fetchall()
    return {"users": [public_user(r) for r in rows]}


@app.get("/api/users/{user_id}")
def get_user(user_id: int, user=Depends(current_user)):
    with conn() as con:
        row = con.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Пользователь не найден")
    return {"user": public_user(row), "presence": presence_of(row, user["id"]),
            "blocked_by_me": (user["id"], user_id) in BLOCKS}


# ================================================================ chats
MSG_SQL = """
SELECT m.id, m.chat_id, m.sender_id, m.kind, m.body, m.media, m.fwd, m.reply_to, m.edited_at, m.created_at,
       u.display_name AS sender_name, u.avatar AS sender_avatar,
       r.body AS r_body, r.kind AS r_kind, r.media AS r_media, r.sender_id AS r_sender, ru.display_name AS r_name,
       g.code AS g_code, g.number AS g_number, g.note AS g_note
FROM messages m
JOIN users u ON u.id = m.sender_id
LEFT JOIN messages r ON r.id = m.reply_to
LEFT JOIN users ru ON ru.id = r.sender_id
LEFT JOIN user_gifts g ON g.id = m.gift_id
"""
VISIBLE = "NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)"


def preview_text(kind, body, media) -> str:
    if kind == "image":
        return "Фото" + (", " + body if body else "")
    if kind == "voice":
        return "Голосовое сообщение"
    if kind == "file":
        return "Файл" + (": " + media["name"] if media and media.get("name") else "")
    return body or ""


def gift_view(code, number=None, note=None) -> dict:
    g = GIFT_BY_CODE.get(code)
    if not g:
        return {"code": code, "name": "Подарок", "emoji": "🎁", "hue": 258, "supply": None, "number": None, "note": note or ""}
    return {"code": code, "name": g["name"], "emoji": g["emoji"], "hue": g["hue"], "supply": g["supply"],
            "number": number if g["supply"] else None, "note": note or ""}


def msg_dict(r) -> dict:
    media = safe_json(r["media"])
    d = {
        "id": r["id"], "chat_id": r["chat_id"], "sender_id": r["sender_id"], "sender_name": r["sender_name"],
        "sender_avatar": f"/media/avatars/{r['sender_avatar']}" if r["sender_avatar"] else None,
        "kind": r["kind"], "body": r["body"], "media": media, "fwd": safe_json(r["fwd"]),
        "edited_at": r["edited_at"], "created_at": r["created_at"], "reactions": {}, "reply": None,
        "gift": gift_view(r["g_code"], r["g_number"], r["g_note"]) if r["kind"] == "gift" and r["g_code"] else None,
    }
    if r["reply_to"]:
        if r["r_body"] is None:
            d["reply"] = {"id": r["reply_to"], "deleted": True}
        else:
            d["reply"] = {"id": r["reply_to"], "name": r["r_name"], "sender_id": r["r_sender"],
                          "text": preview_text(r["r_kind"], r["r_body"], safe_json(r["r_media"]))[:140]}
    return d


def reactions_map(con, message_id: int) -> dict:
    out: dict = {}
    for r in con.execute("SELECT emoji, user_id FROM reactions WHERE message_id=? ORDER BY rowid", (message_id,)):
        out.setdefault(r["emoji"], []).append(r["user_id"])
    return out


def attach_reactions(con, msgs: list):
    if not msgs:
        return
    ids = [m["id"] for m in msgs]
    by: dict = {}
    for r in con.execute(f"SELECT message_id, emoji, user_id FROM reactions WHERE message_id IN ({','.join('?' * len(ids))}) ORDER BY rowid", ids):
        by.setdefault(r["message_id"], {}).setdefault(r["emoji"], []).append(r["user_id"])
    for m in msgs:
        m["reactions"] = by.get(m["id"], {})


def load_message(con, mid: int) -> dict:
    d = msg_dict(con.execute(MSG_SQL + " WHERE m.id=?", (mid,)).fetchone())
    attach_reactions(con, [d])
    return d


def insert_message(con, chat_id, sender_id, kind="text", body="", media=None, reply_to=None, fwd=None, gift_id=None) -> int:
    mid = con.execute(
        "INSERT INTO messages(chat_id,sender_id,kind,body,media,fwd,reply_to,gift_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        (chat_id, sender_id, kind, body, json.dumps(media) if media else None, json.dumps(fwd) if fwd else None,
         reply_to, gift_id, now())).lastrowid
    con.execute("UPDATE chat_members SET last_read_id=MAX(last_read_id,?) WHERE chat_id=? AND user_id=?", (mid, chat_id, sender_id))
    return mid


def chat_dict(con, chat_id: int, viewer: int) -> Optional[dict]:
    c = con.execute("""SELECT c.*, m.last_read_id AS my_read, m.muted, m.pinned, m.cleared_id, m.role
                       FROM chats c JOIN chat_members m ON m.chat_id=c.id AND m.user_id=? WHERE c.id=?""", (viewer, chat_id)).fetchone()
    if not c:
        return None
    lm = con.execute(MSG_SQL + f" WHERE m.chat_id=? AND m.id>? AND {VISIBLE} ORDER BY m.id DESC LIMIT 1",
                     (chat_id, c["cleared_id"], viewer)).fetchone()
    unread = con.execute(f"""SELECT COUNT(*) FROM messages m WHERE m.chat_id=? AND m.sender_id<>? AND m.kind<>'system'
                             AND m.id>? AND m.id>? AND {VISIBLE}""", (chat_id, viewer, c["my_read"], c["cleared_id"], viewer)).fetchone()[0]
    members = con.execute("SELECT cm.user_id, cm.last_read_id, u.settings FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.chat_id=?", (chat_id,)).fetchall()
    out = {"id": chat_id, "kind": c["kind"], "title": c["title"], "muted": bool(c["muted"]), "pinned": bool(c["pinned"]),
           "role": c["role"], "unread": unread, "my_read": c["my_read"], "members_count": len(members), "peer": None,
           "presence": None, "peer_read": None, "blocked_by_me": False, "blocked_me": False, "last": None,
           "pinned_msg": None, "invite_code": c["invite_code"] if c["role"] in ("owner", "admin") else None}
    if lm:
        d = msg_dict(lm)
        out["last"] = {"id": d["id"], "kind": d["kind"], "preview": preview_text(d["kind"], d["body"], d["media"]),
                       "sender_id": d["sender_id"], "sender_name": d["sender_name"], "created_at": d["created_at"]}
    if c["kind"] == "private":
        other = next((m for m in members if m["user_id"] != viewer), None)
        if other:
            u = con.execute("SELECT * FROM users WHERE id=?", (other["user_id"],)).fetchone()
            out.update(peer=public_user(u), title=u["display_name"], presence=presence_of(u, viewer),
                       peer_read=other["last_read_id"] if get_settings(u)["read_receipts"] else None,
                       blocked_by_me=(viewer, u["id"]) in BLOCKS, blocked_me=(u["id"], viewer) in BLOCKS)
    elif c["kind"] == "saved":
        out.update(peer=public_user(con.execute("SELECT * FROM users WHERE id=?", (viewer,)).fetchone()), title="Избранное")
    else:
        reads = [m["last_read_id"] for m in members if m["user_id"] != viewer and get_settings(m)["read_receipts"]]
        out["peer_read"] = max(reads) if reads else None
    if c["pinned_msg"]:
        pm = con.execute(MSG_SQL + " WHERE m.id=?", (c["pinned_msg"],)).fetchone()
        if pm:
            d = msg_dict(pm)
            out["pinned_msg"] = {"id": d["id"], "preview": preview_text(d["kind"], d["body"], d["media"])[:120], "sender_name": d["sender_name"]}
    return out


def chat_ctx(con, chat_id: int, uid: int):
    chat = con.execute("SELECT * FROM chats WHERE id=?", (chat_id,)).fetchone()
    if not chat:
        raise HTTPException(404, "Чат не найден")
    members = [dict(m) for m in con.execute("SELECT user_id, role FROM chat_members WHERE chat_id=?", (chat_id,))]
    mine = next((m for m in members if m["user_id"] == uid), None)
    if not mine:
        raise HTTPException(403, "Вы не участник этого чата")
    return chat, members, mine["role"]


def check_can_post(chat, members, uid: int):
    if chat["kind"] != "private":
        return
    for m in members:
        o = m["user_id"]
        if o == uid:
            continue
        if (uid, o) in BLOCKS:
            raise HTTPException(403, "Вы заблокировали этого пользователя")
        if (o, uid) in BLOCKS:
            raise HTTPException(403, "Не удалось отправить сообщение")


async def fanout(chat_id: int, event_type: str, message: dict):
    """Event + a per-recipient chat summary (own unread counter etc.) for every member."""
    with conn() as con:
        members = [r[0] for r in con.execute("SELECT user_id FROM chat_members WHERE chat_id=?", (chat_id,))]
        summaries = {uid: chat_dict(con, chat_id, uid) for uid in members}
    for uid in members:
        await push(uid, {"type": event_type, "message": message, "chat": summaries[uid]})


async def push_chat_updates(chat_id: int, only: Optional[int] = None):
    if not chat_id:
        return
    with conn() as con:
        members = [r[0] for r in con.execute("SELECT user_id FROM chat_members WHERE chat_id=?", (chat_id,))]
        out = {uid: chat_dict(con, chat_id, uid) for uid in members if only in (None, uid)}
    for uid, d in out.items():
        await push(uid, {"type": "chat", "chat": d})


def find_private(con, a: int, b: int):
    r = con.execute("SELECT id FROM chats WHERE pair_key=?", (f"p:{min(a, b)}:{max(a, b)}",)).fetchone()
    return r["id"] if r else None


def get_or_create_private(con, a: int, b: int) -> int:
    found = find_private(con, a, b)
    if found:
        return found
    cid = con.execute("INSERT INTO chats(kind,pair_key,created_by,created_at) VALUES('private',?,?,?)",
                      (f"p:{min(a, b)}:{max(a, b)}", a, now())).lastrowid
    con.executemany("INSERT INTO chat_members(chat_id,user_id,joined_at) VALUES(?,?,?)", [(cid, a, now()), (cid, b, now())])
    return cid


def get_or_create_saved(con, uid: int) -> int:
    r = con.execute("SELECT id FROM chats WHERE pair_key=?", (f"s:{uid}",)).fetchone()
    if r:
        return r["id"]
    cid = con.execute("INSERT INTO chats(kind,pair_key,title,created_by,created_at) VALUES('saved',?,?,?,?)", (f"s:{uid}", "Избранное", uid, now())).lastrowid
    con.execute("INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,'owner',?)", (cid, uid, now()))
    return cid


class PrivateBody(BaseModel):
    user_id: int


class GroupBody(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    members: List[int] = Field(default_factory=list, max_length=200)


class ChatPatch(BaseModel):
    muted: Optional[bool] = None
    pinned: Optional[bool] = None
    title: Optional[str] = Field(default=None, min_length=1, max_length=60)


class MemberBody(BaseModel):
    user_id: int


class RoleBody(BaseModel):
    role: str


class PinBody(BaseModel):
    message_id: Optional[int] = None


def system_message(con, chat_id: int, actor: int, text: str) -> dict:
    return load_message(con, insert_message(con, chat_id, actor, "system", text))


@app.get("/api/chats")
def list_chats(user=Depends(current_user)):
    with conn() as con:
        ids = [r[0] for r in con.execute("SELECT chat_id FROM chat_members WHERE user_id=?", (user["id"],))]
        chats = [d for d in (chat_dict(con, i, user["id"]) for i in ids) if d and d["last"]]
    chats.sort(key=lambda c: (not c["pinned"], -c["last"]["id"]))
    return {"chats": chats}


@app.get("/api/chats/{chat_id}")
def get_chat(chat_id: int, user=Depends(current_user)):
    with conn() as con:
        chat_ctx(con, chat_id, user["id"])
        return {"chat": chat_dict(con, chat_id, user["id"])}


@app.post("/api/chats/private")
def open_private(data: PrivateBody, user=Depends(current_user)):
    with conn() as con:
        if not con.execute("SELECT 1 FROM users WHERE id=?", (data.user_id,)).fetchone():
            raise HTTPException(404, "Пользователь не найден")
        cid = get_or_create_saved(con, user["id"]) if data.user_id == user["id"] else get_or_create_private(con, user["id"], data.user_id)
        return {"chat": chat_dict(con, cid, user["id"])}


@app.post("/api/chats/saved")
def open_saved(user=Depends(current_user)):
    with conn() as con:
        cid = get_or_create_saved(con, user["id"])
        return {"chat": chat_dict(con, cid, user["id"])}


@app.post("/api/groups")
async def create_group(data: GroupBody, user=Depends(current_user)):
    rate_limit(f"grp:{user['id']}", 10, 3600)
    title = data.title.strip()
    if not title:
        raise HTTPException(400, "Введите название группы")
    ids = list(dict.fromkeys(m for m in data.members if m != user["id"]))
    with conn() as con:
        found = {r[0] for r in con.execute(f"SELECT id FROM users WHERE id IN ({','.join('?' * len(ids))})", ids)} if ids else set()
        cid = con.execute("INSERT INTO chats(kind,title,invite_code,created_by,created_at) VALUES('group',?,?,?,?)",
                          (title, secrets.token_urlsafe(9), user["id"], now())).lastrowid
        con.execute("INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,'owner',?)", (cid, user["id"], now()))
        con.executemany("INSERT INTO chat_members(chat_id,user_id,joined_at) VALUES(?,?,?)", [(cid, i, now()) for i in ids if i in found])
        msg = system_message(con, cid, user["id"], f"{user['display_name']} создал(а) группу «{title}»")
    await fanout(cid, "message", msg)
    with conn() as con:
        return {"chat": chat_dict(con, cid, user["id"])}


@app.patch("/api/chats/{chat_id}")
async def patch_chat(chat_id: int, data: ChatPatch, user=Depends(current_user)):
    msg = None
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        if data.pinned:
            n = con.execute("SELECT COUNT(*) FROM chat_members WHERE user_id=? AND pinned=1 AND chat_id<>?", (user["id"], chat_id)).fetchone()[0]
            if n >= 5:
                raise HTTPException(400, "Можно закрепить не больше 5 чатов")
        if data.muted is not None:
            con.execute("UPDATE chat_members SET muted=? WHERE chat_id=? AND user_id=?", (int(data.muted), chat_id, user["id"]))
        if data.pinned is not None:
            con.execute("UPDATE chat_members SET pinned=? WHERE chat_id=? AND user_id=?", (int(data.pinned), chat_id, user["id"]))
        if data.title is not None:
            if chat["kind"] != "group" or role not in ("owner", "admin"):
                raise HTTPException(403, "Название может менять администратор группы")
            title = data.title.strip()
            if title and title != chat["title"]:
                con.execute("UPDATE chats SET title=? WHERE id=?", (title, chat_id))
                msg = system_message(con, chat_id, user["id"], f"{user['display_name']} изменил(а) название на «{title}»")
        out = chat_dict(con, chat_id, user["id"])
    if msg:
        await fanout(chat_id, "message", msg)
    else:
        await push(user["id"], {"type": "chat", "chat": out})
    return {"chat": out}


@app.post("/api/chats/{chat_id}/clear")
async def clear_history(chat_id: int, user=Depends(current_user)):
    with conn() as con:
        chat_ctx(con, chat_id, user["id"])
        mx = con.execute("SELECT COALESCE(MAX(id),0) FROM messages WHERE chat_id=?", (chat_id,)).fetchone()[0]
        con.execute("UPDATE chat_members SET cleared_id=?, last_read_id=MAX(last_read_id,?) WHERE chat_id=? AND user_id=?", (mx, mx, chat_id, user["id"]))
        out = chat_dict(con, chat_id, user["id"])
    await push(user["id"], {"type": "chat", "chat": out})
    return {"chat": out}


@app.get("/api/chats/{chat_id}/members")
def chat_members(chat_id: int, user=Depends(current_user)):
    with conn() as con:
        chat_ctx(con, chat_id, user["id"])
        rows = con.execute("""SELECT u.*, cm.role FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.chat_id=?
                              ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.display_name""", (chat_id,)).fetchall()
    return {"members": [{"user": public_user(r), "role": r["role"], "presence": presence_of(r, user["id"])} for r in rows]}


@app.post("/api/chats/{chat_id}/members")
async def add_member(chat_id: int, data: MemberBody, user=Depends(current_user)):
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        if chat["kind"] != "group":
            raise HTTPException(400, "Участников можно добавлять только в группы")
        target = con.execute("SELECT * FROM users WHERE id=?", (data.user_id,)).fetchone()
        if not target:
            raise HTTPException(404, "Пользователь не найден")
        if any(m["user_id"] == data.user_id for m in members):
            raise HTTPException(409, "Уже в группе")
        if len(members) >= 500:
            raise HTTPException(400, "В группе не может быть больше 500 участников")
        mx = con.execute("SELECT COALESCE(MAX(id),0) FROM messages WHERE chat_id=?", (chat_id,)).fetchone()[0]
        con.execute("INSERT INTO chat_members(chat_id,user_id,last_read_id,joined_at) VALUES(?,?,?,?)", (chat_id, data.user_id, mx, now()))
        msg = system_message(con, chat_id, user["id"], f"{user['display_name']} добавил(а) {target['display_name']}")
    await fanout(chat_id, "message", msg)
    return {"ok": True}


async def remove_from_chat(chat_id: int, target: int, actor: dict, text: str):
    msg, left_empty = None, False
    with conn() as con:
        con.execute("DELETE FROM chat_members WHERE chat_id=? AND user_id=?", (chat_id, target))
        rest = con.execute("SELECT user_id, role FROM chat_members WHERE chat_id=? ORDER BY joined_at", (chat_id,)).fetchall()
        if not rest:
            con.execute("DELETE FROM chats WHERE id=?", (chat_id,))
            left_empty = True
        else:
            if not any(r["role"] == "owner" for r in rest):
                con.execute("UPDATE chat_members SET role='owner' WHERE chat_id=? AND user_id=?", (chat_id, rest[0]["user_id"]))
            msg = system_message(con, chat_id, actor["id"], text)
    await push(target, {"type": "chat_removed", "chat_id": chat_id})
    if msg and not left_empty:
        await fanout(chat_id, "message", msg)


@app.delete("/api/chats/{chat_id}/members/{target}")
async def remove_member(chat_id: int, target: int, user=Depends(current_user)):
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        if chat["kind"] != "group":
            raise HTTPException(400, "Только для групп")
        trole = next((m["role"] for m in members if m["user_id"] == target), None)
        if trole is None:
            raise HTTPException(404, "Не участник")
        name = con.execute("SELECT display_name FROM users WHERE id=?", (target,)).fetchone()[0]
        if target != user["id"]:
            if role not in ("owner", "admin") or trole == "owner" or (trole == "admin" and role != "owner"):
                raise HTTPException(403, "Недостаточно прав")
    await remove_from_chat(chat_id, target, user, f"{user['display_name']} вышел(а) из группы" if target == user["id"] else f"{user['display_name']} удалил(а) {name}")
    return {"ok": True}


@app.patch("/api/chats/{chat_id}/members/{target}")
async def set_role(chat_id: int, target: int, data: RoleBody, user=Depends(current_user)):
    if data.role not in ("admin", "member"):
        raise HTTPException(400, "Неверная роль")
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        if chat["kind"] != "group" or role != "owner":
            raise HTTPException(403, "Назначать администраторов может только владелец")
        if not any(m["user_id"] == target and m["role"] != "owner" for m in members):
            raise HTTPException(404, "Участник не найден")
        con.execute("UPDATE chat_members SET role=? WHERE chat_id=? AND user_id=?", (data.role, chat_id, target))
    await push_chat_updates(chat_id)
    return {"ok": True}


@app.post("/api/chats/{chat_id}/invite")
def rotate_invite(chat_id: int, user=Depends(current_user)):
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        if chat["kind"] != "group" or role not in ("owner", "admin"):
            raise HTTPException(403, "Только администратор группы")
        code = secrets.token_urlsafe(9)
        con.execute("UPDATE chats SET invite_code=? WHERE id=?", (code, chat_id))
    return {"code": code}


@app.get("/api/join/{code}")
def join_preview(code: str, user=Depends(current_user)):
    with conn() as con:
        c = con.execute("SELECT id, title FROM chats WHERE invite_code=? AND kind='group'", (code,)).fetchone()
        if not c:
            raise HTTPException(404, "Ссылка недействительна")
        n = con.execute("SELECT COUNT(*) FROM chat_members WHERE chat_id=?", (c["id"],)).fetchone()[0]
        joined = bool(con.execute("SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?", (c["id"], user["id"])).fetchone())
    return {"title": c["title"], "members_count": n, "joined": joined, "chat_id": c["id"]}


@app.post("/api/join/{code}")
async def join_group(code: str, user=Depends(current_user)):
    with conn() as con:
        c = con.execute("SELECT id FROM chats WHERE invite_code=? AND kind='group'", (code,)).fetchone()
        if not c:
            raise HTTPException(404, "Ссылка недействительна")
        cid = c["id"]
        if con.execute("SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?", (cid, user["id"])).fetchone():
            return {"chat": chat_dict(con, cid, user["id"])}
        mx = con.execute("SELECT COALESCE(MAX(id),0) FROM messages WHERE chat_id=?", (cid,)).fetchone()[0]
        con.execute("INSERT INTO chat_members(chat_id,user_id,last_read_id,joined_at) VALUES(?,?,?,?)", (cid, user["id"], mx, now()))
        msg = system_message(con, cid, user["id"], f"{user['display_name']} присоединился(ась) по ссылке")
    await fanout(cid, "message", msg)
    with conn() as con:
        return {"chat": chat_dict(con, cid, user["id"])}


@app.post("/api/chats/{chat_id}/pin")
async def pin_message(chat_id: int, data: PinBody, user=Depends(current_user)):
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        if chat["kind"] == "group" and role not in ("owner", "admin"):
            raise HTTPException(403, "Закреплять сообщения может администратор")
        if data.message_id and not con.execute("SELECT 1 FROM messages WHERE id=? AND chat_id=?", (data.message_id, chat_id)).fetchone():
            raise HTTPException(404, "Сообщение не найдено")
        con.execute("UPDATE chats SET pinned_msg=? WHERE id=?", (data.message_id, chat_id))
    await push_chat_updates(chat_id)
    return {"ok": True}


# ================================================================ messages, media, forward, reactions, read
class MessageBody(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    reply_to: Optional[int] = None


class EditBody(BaseModel):
    body: str = Field(default="", max_length=4000)


class ReadBody(BaseModel):
    up_to: int = Field(ge=0)


class ReactBody(BaseModel):
    emoji: Optional[str] = None


class ForwardBody(BaseModel):
    from_chat: int
    message_ids: List[int] = Field(min_length=1, max_length=50)
    to_chats: List[int] = Field(min_length=1, max_length=10)


def valid_reply(con, chat_id: int, reply_to: Optional[int]) -> Optional[int]:
    if reply_to and con.execute("SELECT 1 FROM messages WHERE id=? AND chat_id=?", (reply_to, chat_id)).fetchone():
        return reply_to
    return None


@app.get("/api/chats/{chat_id}/messages")
def get_messages(chat_id: int, before: int = 0, after: int = 0, around: int = 0, limit: int = 50, user=Depends(current_user)):
    limit = max(1, min(limit, 100))
    has_more = has_newer = False
    with conn() as con:
        chat_ctx(con, chat_id, user["id"])
        cleared = con.execute("SELECT cleared_id FROM chat_members WHERE chat_id=? AND user_id=?", (chat_id, user["id"])).fetchone()[0]
        base = MSG_SQL + f" WHERE m.chat_id=? AND m.id>? AND {VISIBLE}"
        bp = [chat_id, cleared, user["id"]]
        if around:
            older = con.execute(base + " AND m.id<=? ORDER BY m.id DESC LIMIT 26", bp + [around]).fetchall()
            newer = con.execute(base + " AND m.id>? ORDER BY m.id ASC LIMIT 26", bp + [around]).fetchall()
            has_more, has_newer = len(older) > 25, len(newer) > 25
            rows = list(reversed(older[:25])) + newer[:25]
        elif after:
            fetched = con.execute(base + " AND m.id>? ORDER BY m.id ASC LIMIT ?", bp + [after, limit + 1]).fetchall()
            has_newer, rows, has_more = len(fetched) > limit, fetched[:limit], True
        else:
            sql, params = base, list(bp)
            if before:
                sql += " AND m.id<?"
                params.append(before)
            fetched = con.execute(sql + " ORDER BY m.id DESC LIMIT ?", params + [limit + 1]).fetchall()
            has_more, rows = len(fetched) > limit, list(reversed(fetched[:limit]))
        msgs = [msg_dict(r) for r in rows]
        attach_reactions(con, msgs)
    return {"messages": msgs, "has_more": has_more, "has_newer": has_newer}


@app.get("/api/chats/{chat_id}/search")
def search_chat(chat_id: int, q: str, user=Depends(current_user)):
    q = q.strip()
    if len(q) < 2:
        return {"messages": []}
    esc = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    with conn() as con:
        chat_ctx(con, chat_id, user["id"])
        cleared = con.execute("SELECT cleared_id FROM chat_members WHERE chat_id=? AND user_id=?", (chat_id, user["id"])).fetchone()[0]
        rows = con.execute(MSG_SQL + f" WHERE m.chat_id=? AND m.id>? AND {VISIBLE} AND m.kind IN ('text','image','file') AND m.body LIKE ? ESCAPE '\\' ORDER BY m.id DESC LIMIT 50",
                           (chat_id, cleared, user["id"], f"%{esc}%")).fetchall()
    return {"messages": [msg_dict(r) for r in rows]}


@app.get("/api/chats/{chat_id}/media")
def chat_media(chat_id: int, kind: str = "image", before: int = 0, user=Depends(current_user)):
    if kind not in ("image", "file", "voice"):
        raise HTTPException(400, "Неверный тип")
    with conn() as con:
        chat_ctx(con, chat_id, user["id"])
        cleared = con.execute("SELECT cleared_id FROM chat_members WHERE chat_id=? AND user_id=?", (chat_id, user["id"])).fetchone()[0]
        rows = con.execute(MSG_SQL + f" WHERE m.chat_id=? AND m.id>? AND {VISIBLE} AND m.kind=? AND (?=0 OR m.id<?) ORDER BY m.id DESC LIMIT 60",
                           (chat_id, cleared, user["id"], kind, before, before)).fetchall()
    return {"messages": [msg_dict(r) for r in rows]}


@app.post("/api/chats/{chat_id}/messages")
async def send_message(chat_id: int, data: MessageBody, user=Depends(current_user)):
    rate_limit(f"msg:{user['id']}", 40, 10)
    body = data.body.strip()
    if not body:
        raise HTTPException(400, "Сообщение не может быть пустым")
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        check_can_post(chat, members, user["id"])
        mid = insert_message(con, chat_id, user["id"], "text", body, reply_to=valid_reply(con, chat_id, data.reply_to))
        message = load_message(con, mid)
    await fanout(chat_id, "message", message)
    return message


def sniff_audio(b: bytes) -> Optional[str]:
    if b[:4] == b"\x1a\x45\xdf\xa3":
        return "webm"
    if b[:4] == b"OggS":
        return "ogg"
    if b[4:8] == b"ftyp":
        return "m4a"
    if b[:3] == b"ID3" or b[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "mp3"
    if b[:4] == b"RIFF" and b[8:12] == b"WAVE":
        return "wav"
    return None


SAFE_TYPES = {"jpg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp", "webm": "audio/webm",
              "ogg": "audio/ogg", "m4a": "audio/mp4", "mp3": "audio/mpeg", "wav": "audio/wav"}
MAX_FILE = 25 * 1024 * 1024


@app.post("/api/chats/{chat_id}/media")
async def send_media(chat_id: int, file: UploadFile = File(...), kind: str = Form("file"), caption: str = Form(""),
                     reply_to: Optional[int] = Form(None), w: int = Form(0), h: int = Form(0), dur: float = Form(0),
                     user=Depends(current_user)):
    rate_limit(f"upl:{user['id']}", 20, 60)
    data = await file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE:
        raise HTTPException(413, "Файл больше 25 МБ")
    if not data:
        raise HTTPException(400, "Пустой файл")
    ext, mkind = "bin", "file"
    if kind == "photo" and sniff_image(data):
        ext, mkind = sniff_image(data), "image"
    elif kind == "voice":
        ext = sniff_audio(data)
        if not ext or len(data) > 8 * 1024 * 1024:
            raise HTTPException(400, "Не удалось распознать голосовое сообщение")
        mkind = "voice"
    name = f"{secrets.token_hex(12)}.{ext}"
    orig = os.path.basename((file.filename or "file").replace("\\", "/"))[:120] or "file"
    media = {"url": f"/f/{name}", "name": orig, "size": len(data), "w": max(0, min(w, 10000)), "h": max(0, min(h, 10000)),
             "dur": max(0.0, min(dur, 3600.0))}
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        check_can_post(chat, members, user["id"])
        with open(os.path.join(FILE_DIR, name), "wb") as f:
            f.write(data)
        mid = insert_message(con, chat_id, user["id"], mkind, caption.strip()[:1000], media=media, reply_to=valid_reply(con, chat_id, reply_to))
        message = load_message(con, mid)
    await fanout(chat_id, "message", message)
    return message


@app.get("/f/{name}")
def get_file(name: str):
    if not re.fullmatch(r"[a-f0-9]{24}\.[a-z0-9]{2,4}", name):
        raise HTTPException(404, "Not found")
    path = os.path.join(FILE_DIR, name)
    if not os.path.exists(path):
        raise HTTPException(404, "Файл удалён или недоступен")
    headers = {"Cache-Control": "public, max-age=31536000, immutable"}
    typ = SAFE_TYPES.get(name.rsplit(".", 1)[1])
    if typ:
        return FileResponse(path, media_type=typ, headers=headers)
    return FileResponse(path, media_type="application/octet-stream", headers={**headers, "Content-Disposition": "attachment"})


@app.patch("/api/chats/{chat_id}/messages/{message_id}")
async def edit_message(chat_id: int, message_id: int, data: EditBody, user=Depends(current_user)):
    body = data.body.strip()
    with conn() as con:
        chat_ctx(con, chat_id, user["id"])
        row = con.execute("SELECT sender_id, kind FROM messages WHERE id=? AND chat_id=?", (message_id, chat_id)).fetchone()
        if not row:
            raise HTTPException(404, "Сообщение не найдено")
        if row["sender_id"] != user["id"]:
            raise HTTPException(403, "Можно изменять только свои сообщения")
        if row["kind"] not in ("text", "image", "file"):
            raise HTTPException(400, "Это сообщение нельзя изменить")
        if row["kind"] == "text" and not body:
            raise HTTPException(400, "Сообщение не может быть пустым")
        con.execute("UPDATE messages SET body=?, edited_at=? WHERE id=?", (body, now(), message_id))
        message = load_message(con, message_id)
    await fanout(chat_id, "message_edited", message)
    return message


def _remove_media_file(con, media_json: Optional[str], keep_id: int):
    media = safe_json(media_json)
    if not media or not media.get("url", "").startswith("/f/"):
        return
    name = media["url"][3:]
    if re.fullmatch(r"[a-f0-9]{24}\.[a-z0-9]{2,4}", name) and not con.execute("SELECT 1 FROM messages WHERE id<>? AND media LIKE ?", (keep_id, f"%{name}%")).fetchone():
        _drop_file(FILE_DIR, name)


@app.delete("/api/chats/{chat_id}/messages/{message_id}")
async def delete_message(chat_id: int, message_id: int, scope: str = "all", user=Depends(current_user)):
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        row = con.execute("SELECT sender_id, media FROM messages WHERE id=? AND chat_id=?", (message_id, chat_id)).fetchone()
        if not row:
            raise HTTPException(404, "Сообщение не найдено")
        if scope == "me":
            con.execute("INSERT OR IGNORE INTO message_hidden(user_id,message_id) VALUES(?,?)", (user["id"], message_id))
            out = chat_dict(con, chat_id, user["id"])
        else:
            if row["sender_id"] != user["id"] and not (chat["kind"] == "group" and role in ("owner", "admin")):
                raise HTTPException(403, "Нельзя удалить чужое сообщение у всех")
            con.execute("DELETE FROM messages WHERE id=?", (message_id,))
            con.execute("DELETE FROM reactions WHERE message_id=?", (message_id,))
            con.execute("DELETE FROM message_hidden WHERE message_id=?", (message_id,))
            con.execute("UPDATE chats SET pinned_msg=NULL WHERE id=? AND pinned_msg=?", (chat_id, message_id))
            _remove_media_file(con, row["media"], message_id)
    if scope == "me":
        await push(user["id"], {"type": "message_deleted", "message": {"id": message_id, "chat_id": chat_id}, "chat": out})
    else:
        await fanout(chat_id, "message_deleted", {"id": message_id, "chat_id": chat_id})
    return {"ok": True}


@app.post("/api/forward")
async def forward(data: ForwardBody, user=Depends(current_user)):
    rate_limit(f"fwd:{user['id']}", 20, 60)
    sent = []
    with conn() as con:
        chat_ctx(con, data.from_chat, user["id"])
        ids = sorted(set(data.message_ids))
        rows = con.execute(MSG_SQL + f" WHERE m.chat_id=? AND m.id IN ({','.join('?' * len(ids))}) ORDER BY m.id", (data.from_chat, *ids)).fetchall()
        src = [msg_dict(r) for r in rows if r["kind"] in ("text", "image", "file", "voice")]
        if not src:
            raise HTTPException(400, "Эти сообщения нельзя переслать")
        for to in dict.fromkeys(data.to_chats):
            chat, members, role = chat_ctx(con, to, user["id"])
            check_can_post(chat, members, user["id"])
            for d in src:
                fwd = d["fwd"] or {"name": d["sender_name"], "user_id": d["sender_id"]}
                sent.append((to, load_message(con, insert_message(con, to, user["id"], d["kind"], d["body"], d["media"], None, fwd))))
    for to, m in sent:
        await fanout(to, "message", m)
    return {"ok": True, "count": len(sent)}


@app.post("/api/chats/{chat_id}/messages/{message_id}/react")
async def react(chat_id: int, message_id: int, data: ReactBody, user=Depends(current_user)):
    if data.emoji is not None and data.emoji not in ALLOWED_REACTIONS:
        raise HTTPException(400, "Недопустимая реакция")
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        check_can_post(chat, members, user["id"])
        if not con.execute("SELECT 1 FROM messages WHERE id=? AND chat_id=?", (message_id, chat_id)).fetchone():
            raise HTTPException(404, "Сообщение не найдено")
        cur = con.execute("SELECT emoji FROM reactions WHERE message_id=? AND user_id=?", (message_id, user["id"])).fetchone()
        if data.emoji is None or (cur and cur["emoji"] == data.emoji):
            con.execute("DELETE FROM reactions WHERE message_id=? AND user_id=?", (message_id, user["id"]))
        else:
            con.execute("INSERT OR REPLACE INTO reactions(message_id,user_id,emoji) VALUES(?,?,?)", (message_id, user["id"], data.emoji))
        rx = reactions_map(con, message_id)
    for m in members:
        await push(m["user_id"], {"type": "reaction", "chat_id": chat_id, "message_id": message_id, "reactions": rx})
    return {"reactions": rx}


@app.post("/api/chats/{chat_id}/read")
async def mark_read(chat_id: int, data: ReadBody, user=Depends(current_user)):
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        mx = con.execute("SELECT COALESCE(MAX(id),0) FROM messages WHERE chat_id=?", (chat_id,)).fetchone()[0]
        con.execute("UPDATE chat_members SET last_read_id=MAX(last_read_id,?) WHERE chat_id=? AND user_id=?", (min(data.up_to, mx), chat_id, user["id"]))
        cur = con.execute("SELECT last_read_id FROM chat_members WHERE chat_id=? AND user_id=?", (chat_id, user["id"])).fetchone()[0]
    share = get_settings(user)["read_receipts"]
    ev = {"type": "read", "chat_id": chat_id, "user_id": user["id"], "last_read_id": cur}
    for m in members:
        if m["user_id"] == user["id"] or share:
            await push(m["user_id"], ev)
    return {"ok": True}


# ================================================================ blocks, gifts, collectible usernames
@app.post("/api/users/{target_id}/block")
async def block_user(target_id: int, user=Depends(current_user)):
    if target_id == user["id"]:
        raise HTTPException(400, "Нельзя заблокировать себя")
    with conn() as con:
        if not con.execute("SELECT 1 FROM users WHERE id=?", (target_id,)).fetchone():
            raise HTTPException(404, "Пользователь не найден")
        con.execute("INSERT OR IGNORE INTO blocks(blocker_id, blocked_id) VALUES(?,?)", (user["id"], target_id))
        chat_id = find_private(con, user["id"], target_id)
    BLOCKS.add((user["id"], target_id))
    await push_chat_updates(chat_id)
    await broadcast_presence(user["id"])
    return {"ok": True}


@app.delete("/api/users/{target_id}/block")
async def unblock_user(target_id: int, user=Depends(current_user)):
    with conn() as con:
        con.execute("DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?", (user["id"], target_id))
        chat_id = find_private(con, user["id"], target_id)
    BLOCKS.discard((user["id"], target_id))
    await push_chat_updates(chat_id)
    await broadcast_presence(user["id"])
    return {"ok": True}


@app.get("/api/blocks")
def list_blocks(user=Depends(current_user)):
    with conn() as con:
        rows = con.execute("SELECT u.* FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=? ORDER BY u.display_name", (user["id"],)).fetchall()
    return {"users": [public_user(r) for r in rows]}


class GiftBody(BaseModel):
    code: str = Field(max_length=30)
    note: str = Field(default="", max_length=120)


def _next_bonus(last) -> Optional[str]:
    if not last:
        return None
    nxt = datetime.fromisoformat(last) + timedelta(hours=24)
    return nxt.isoformat() if nxt > datetime.now(timezone.utc) else None


@app.get("/api/gifts")
def gifts_catalog(user=Depends(current_user)):
    with conn() as con:
        sold = {r["code"]: r["n"] for r in con.execute("SELECT code, COUNT(*) AS n FROM user_gifts GROUP BY code")}
        row = con.execute("SELECT balance, last_bonus FROM users WHERE id=?", (user["id"],)).fetchone()
    catalog = []
    for g in GIFTS:
        item = {k: g[k] for k in ("code", "name", "emoji", "price", "supply", "hue")}
        item["left"] = g["supply"] - sold.get(g["code"], 0) if g["supply"] else None
        catalog.append(item)
    return {"catalog": catalog, "balance": row["balance"], "bonus": BONUS_AMOUNT, "next_bonus_at": _next_bonus(row["last_bonus"])}


@app.post("/api/gifts/bonus")
def claim_bonus(user=Depends(current_user)):
    with conn() as con:
        row = con.execute("SELECT last_bonus FROM users WHERE id=?", (user["id"],)).fetchone()
        if _next_bonus(row["last_bonus"]):
            raise HTTPException(429, "Бонус уже получен, возвращайтесь позже")
        con.execute("UPDATE users SET balance=balance+?, last_bonus=? WHERE id=?", (BONUS_AMOUNT, now(), user["id"]))
        bal = con.execute("SELECT balance FROM users WHERE id=?", (user["id"],)).fetchone()[0]
    return {"balance": bal, "bonus": BONUS_AMOUNT}


@app.post("/api/chats/{chat_id}/gifts")
async def send_gift(chat_id: int, data: GiftBody, user=Depends(current_user)):
    rate_limit(f"gift:{user['id']}", 10, 60)
    gift = GIFT_BY_CODE.get(data.code)
    if not gift:
        raise HTTPException(404, "Такого подарка нет")
    note = data.note.strip()
    with conn() as con:
        chat, members, role = chat_ctx(con, chat_id, user["id"])
        if chat["kind"] != "private":
            raise HTTPException(400, "Подарки можно дарить в личных чатах")
        check_can_post(chat, members, user["id"])
        recipient = next(m["user_id"] for m in members if m["user_id"] != user["id"])
        if gift["supply"] and con.execute("SELECT COUNT(*) FROM user_gifts WHERE code=?", (gift["code"],)).fetchone()[0] >= gift["supply"]:
            raise HTTPException(409, "Этот подарок закончился")
        if con.execute("UPDATE users SET balance=balance-? WHERE id=? AND balance>=?", (gift["price"], user["id"], gift["price"])).rowcount == 0:
            raise HTTPException(402, "Не хватает искр")
        gid = con.execute("INSERT INTO user_gifts(code,owner_id,sender_id,note,created_at) VALUES(?,?,?,?,?)",
                          (gift["code"], recipient, user["id"], note, now())).lastrowid
        number = con.execute("SELECT COUNT(*) FROM user_gifts WHERE code=? AND id<=?", (gift["code"], gid)).fetchone()[0]
        if gift["supply"] and number > gift["supply"]:
            raise HTTPException(409, "Этот подарок закончился")  # rolls the purchase back
        con.execute("UPDATE user_gifts SET number=? WHERE id=?", (number, gid))
        mid = insert_message(con, chat_id, user["id"], "gift", f"Подарок «{gift['name']}»", gift_id=gid)
        message = load_message(con, mid)
        balance = con.execute("SELECT balance FROM users WHERE id=?", (user["id"],)).fetchone()[0]
    await fanout(chat_id, "message", message)
    return {"message": message, "balance": balance}


@app.get("/api/users/{user_id}/gifts")
def user_gifts(user_id: int, user=Depends(current_user)):
    with conn() as con:
        rows = con.execute("""SELECT g.code, g.number, g.note, g.created_at, u.display_name AS sender_name
            FROM user_gifts g JOIN users u ON u.id = g.sender_id WHERE g.owner_id=? ORDER BY g.id DESC LIMIT 60""", (user_id,)).fetchall()
    return {"gifts": [{**gift_view(r["code"], r["number"], r["note"]), "sender_name": r["sender_name"], "created_at": r["created_at"]} for r in rows]}


class ClaimBody(BaseModel):
    username: str
    code: str


@app.get("/api/collectibles")
def list_collectibles(user=Depends(current_user)):
    with conn() as con:
        rows = con.execute("""SELECT c.username, c.tier, c.price, c.owner_id, u.display_name AS owner_name
                              FROM collectibles c LEFT JOIN users u ON u.id = c.owner_id""").fetchall()
    order = {"legendary": 0, "epic": 1, "rare": 2}
    items = [{"username": r["username"], "tier": r["tier"], "price": r["price"], "owner_name": r["owner_name"],
              "mine": r["owner_id"] == user["id"], "for_sale": r["owner_id"] is None and r["price"] is not None,
              "claimable": r["owner_id"] is None and r["username"] in RESERVED, "current": r["username"] == user["username"]} for r in rows]
    items.sort(key=lambda i: (order.get(i["tier"], 9), i["price"] or 0, i["username"]))
    return {"items": items, "balance": user["balance"]}


@app.post("/api/collectibles/{username}/buy")
async def buy_collectible(username: str, user=Depends(current_user)):
    username = norm_username(username)
    with conn() as con:
        row = con.execute("SELECT * FROM collectibles WHERE username=?", (username,)).fetchone()
        if not row:
            raise HTTPException(404, "Такого юзернейма нет в коллекции")
        if row["owner_id"] is not None:
            raise HTTPException(409, "Этот юзернейм уже куплен")
        if row["price"] is None:
            raise HTTPException(403, "Этот юзернейм не продаётся")
        if con.execute("UPDATE users SET balance=balance-? WHERE id=? AND balance>=?", (row["price"], user["id"], row["price"])).rowcount == 0:
            raise HTTPException(402, "Не хватает искр")
        if con.execute("UPDATE collectibles SET owner_id=? WHERE username=? AND owner_id IS NULL", (user["id"], username)).rowcount == 0:
            raise HTTPException(409, "Этот юзернейм уже куплен")
        if con.execute("SELECT 1 FROM users WHERE username=? AND id<>?", (username, user["id"])).fetchone():
            raise HTTPException(409, "Юзернейм занят")
        con.execute("UPDATE users SET username=? WHERE id=?", (username, user["id"]))
        out = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    COLLECT_OWNER[username] = user["id"]
    await broadcast_profile(user["id"])
    return me_dict(out)


@app.post("/api/collectibles/claim")
async def claim_collectible(data: ClaimBody, user=Depends(current_user)):
    """Founders' usernames (@one, @dev) are claimed with the founder code instead of being bought."""
    rate_limit(f"claim:{user['id']}", 5, 600)
    username = norm_username(data.username)
    if username not in RESERVED or not hmac.compare_digest(data.code.encode(), FOUNDER_CODE.encode()):
        raise HTTPException(403, "Неверный код основателя")
    with conn() as con:
        if con.execute("UPDATE collectibles SET owner_id=? WHERE username=? AND owner_id IS NULL", (user["id"], username)).rowcount == 0:
            raise HTTPException(409, "Этот юзернейм уже занят")
        if con.execute("SELECT 1 FROM users WHERE username=? AND id<>?", (username, user["id"])).fetchone():
            raise HTTPException(409, "Юзернейм занят")
        con.execute("UPDATE users SET username=?, balance=MAX(balance,?) WHERE id=?", (username, FOUNDER_BALANCE, user["id"]))
        out = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    COLLECT_OWNER[username] = user["id"]
    await broadcast_profile(user["id"])
    return me_dict(out)


# ================================================================ calls (signaling only) and the websocket
async def log_call(call: dict, how: str):
    if call["answered"]:
        secs = int(time.time() - call["answered"])
        text = ("Видеозвонок" if call["video"] else "Звонок") + f" · {secs // 60}:{secs % 60:02d}"
    elif how == "reject":
        text = "Звонок отклонён"
    else:
        text = "Пропущенный звонок"
    with conn() as con:
        mid = insert_message(con, call["chat_id"], call["a"], "call", text)
        message = load_message(con, mid)
    await fanout(call["chat_id"], "message", message)


async def finish_call(cid: str, how: str, by: int):
    call = calls.pop(cid, None)
    if not call:
        return
    user_call.pop(call["a"], None)
    user_call.pop(call["b"], None)
    other = call["b"] if by == call["a"] else call["a"]
    await push(other, {"type": "call", "action": "reject" if how == "reject" else "end", "call_id": cid})
    await log_call(call, how)


async def handle_call(uid: int, msg: dict):
    act, cid = msg.get("action"), str(msg.get("call_id", ""))[:40]
    if not cid:
        return
    if act == "invite":
        try:
            to = int(msg.get("to"))
        except (TypeError, ValueError):
            return
        video, sdp = bool(msg.get("video")), msg.get("sdp")
        if not isinstance(sdp, dict) or len(json.dumps(sdp)) > 30000:
            return
        with conn() as con:
            chat_id = find_private(con, uid, to)
            caller = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            callee = con.execute("SELECT * FROM users WHERE id=?", (to,)).fetchone()
        if not chat_id or not callee or (uid, to) in BLOCKS or (to, uid) in BLOCKS or get_settings(callee)["calls"] == "nobody":
            await push(uid, {"type": "call", "action": "unavailable", "call_id": cid})
            return
        if uid in user_call or to in user_call:
            await push(uid, {"type": "call", "action": "busy", "call_id": cid})
            return
        if not ws_conns.get(to):
            await push(uid, {"type": "call", "action": "unavailable", "call_id": cid})
            await log_call({"a": uid, "b": to, "chat_id": chat_id, "video": video, "answered": None}, "end")
            return
        calls[cid] = {"a": uid, "b": to, "chat_id": chat_id, "video": video, "answered": None}
        user_call[uid] = user_call[to] = cid
        await push(to, {"type": "call", "action": "invite", "call_id": cid, "from": uid, "from_user": public_user(caller), "video": video, "sdp": sdp})
        return
    call = calls.get(cid)
    if not call or uid not in (call["a"], call["b"]):
        return
    other = call["b"] if uid == call["a"] else call["a"]
    if act == "accept" and uid == call["b"]:
        call["answered"] = time.time()
        await push(other, {"type": "call", "action": "accept", "call_id": cid, "sdp": msg.get("sdp")})
    elif act == "ice":
        await push(other, {"type": "call", "action": "ice", "call_id": cid, "candidate": msg.get("candidate")})
    elif act in ("end", "reject"):
        await finish_call(cid, act, uid)


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    try:
        first = await asyncio.wait_for(ws.receive_json(), 10)
        if first.get("type") != "auth":
            raise ValueError()
        with conn() as con:
            row = user_from_token(con, str(first.get("token", "")))
        if not row:
            raise ValueError()
        uid, sid = row["id"], row["sid"]
    except Exception:
        try:
            await ws.close(code=4001)
        except Exception:
            pass
        return
    conns = ws_conns.setdefault(uid, set())
    was_offline = not conns
    conns.add(ws)
    ws_sid[ws] = sid
    try:
        await ws.send_json({"type": "ready", "me": uid})
        if was_offline:
            await broadcast_presence(uid)
        while True:
            try:
                msg = await asyncio.wait_for(ws.receive_json(), 80)
            except asyncio.TimeoutError:
                break
            except ValueError:
                continue
            kind = msg.get("type")
            if kind == "ping":
                await ws.send_json({"type": "pong"})
            elif kind == "call":
                await handle_call(uid, msg)
            elif kind == "typing":
                try:
                    chat_id = int(msg.get("chat_id"))
                except (TypeError, ValueError):
                    continue
                action = "voice" if msg.get("action") == "voice" else "typing"
                with conn() as con:
                    members = [r[0] for r in con.execute("SELECT user_id FROM chat_members WHERE chat_id=?", (chat_id,))]
                if uid in members:
                    for other in members:
                        if other != uid and (uid, other) not in BLOCKS and (other, uid) not in BLOCKS:
                            await push(other, {"type": "typing", "chat_id": chat_id, "user_id": uid, "action": action})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        conns.discard(ws)
        ws_sid.pop(ws, None)
        if not conns:
            ws_conns.pop(uid, None)
            if user_call.get(uid):
                await finish_call(user_call[uid], "end", uid)
            with conn() as con:
                con.execute("UPDATE users SET last_seen=? WHERE id=?", (now(), uid))
            await broadcast_presence(uid)
        try:
            await ws.close()
        except Exception:
            pass
