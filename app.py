"""Ledger CRM: Flask + SQLite backend.

Modules: auth and roles, leads, contacts, companies, deals, tasks, activities,
products, quotes, dashboard, reports, search, CSV import and export, demo data,
automations, webhooks, bulk operations, saved filters, forecast, job runner.
"""
import csv
import hashlib
import hmac
import io
import json as _json
import os
import random
import secrets
import sqlite3
import threading
import time
import urllib.request as _urllib
import uuid
from datetime import date, datetime, timedelta
from functools import wraps

from flask import Flask, Response, g, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

APP_VERSION = "1.4.1"
STARTED_AT = time.time()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("CRM_DB", os.path.join(BASE_DIR, "crm.db"))


def _secret():
    if os.environ.get("SECRET_KEY"):
        return os.environ["SECRET_KEY"]
    path = os.path.join(BASE_DIR, ".secret_key")
    if not os.path.exists(path):
        with open(path, "w") as f:
            f.write(secrets.token_hex(32))
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    with open(path) as f:
        return f.read().strip()


app = Flask(__name__, static_folder="static", static_url_path="/static")
app.secret_key = _secret()
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    PERMANENT_SESSION_LIFETIME=timedelta(days=14),
)

STAGES = ["new", "qualified", "proposal", "negotiation", "won", "lost"]
STAGE_PROB = {"new": 10, "qualified": 25, "proposal": 50, "negotiation": 75, "won": 100, "lost": 0}
LEAD_STATUSES = ["new", "contacted", "qualified", "unqualified", "converted"]
PRIORITIES = ["low", "medium", "high"]
ROLES = ["admin", "manager", "rep"]
ACT_TYPES = ["note", "call", "meeting", "email"]
QUOTE_STATUSES = ["draft", "sent", "accepted", "rejected"]
SETTING_KEYS = ["business_name", "business_address", "business_email", "business_phone", "tax_id", "quote_terms", "monthly_target"]
SETTING_DEFAULTS = {
    "business_name": "Your Business Pvt Ltd",
    "business_address": "",
    "business_email": "",
    "business_phone": "",
    "tax_id": "",
    "quote_terms": "Payment due within 15 days of acceptance. Prices are valid until the date shown.",
    "monthly_target": "500000",
}


# ---------------------------------------------------------------- helpers
class ApiError(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg)
        self.msg, self.code = msg, code


def today():
    return date.today().isoformat()


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH, timeout=15)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
        g.db.execute("PRAGMA busy_timeout = 15000")
    return g.db


def qall(sql, params=()):
    return [dict(r) for r in db().execute(sql, params).fetchall()]


def qone(sql, params=()):
    r = db().execute(sql, params).fetchone()
    return dict(r) if r else None


def run(sql, params=()):
    return db().execute(sql, params)


def ins(table, **kw):
    cols = list(kw)
    cur = run(f"INSERT INTO {table} ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})", list(kw.values()))
    return cur.lastrowid


def json_dumps(v):
    return _json.dumps(v)


def json_loads(s):
    try:
        return _json.loads(s or "{}")
    except Exception:
        return {}


# ---------------------------------------------------------------- errors
@app.errorhandler(ApiError)
def _api_error(e):
    return jsonify({"error": e.msg}), e.code


@app.errorhandler(sqlite3.IntegrityError)
def _integrity(e):
    app.logger.warning("integrity error: %s", e)
    if "users.email" in str(e):
        return jsonify({"error": "That email is already in use."}), 400
    return jsonify({"error": "A linked record doesn't exist, or the value is already in use."}), 400


@app.errorhandler(404)
def _not_found(_e):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Not found."}), 404
    return send_from_directory(app.static_folder, "index.html")


@app.errorhandler(500)
def _server_error(_e):
    return jsonify({"error": "Something went wrong on the server."}), 500


# ---------------------------------------------------------------- request middleware
_RATE = {}
_RATE_LOCK = threading.Lock()


def _client_ip():
    if os.environ.get("LEDGER_TRUST_PROXY") == "1":
        return request.headers.get("X-Forwarded-For", request.remote_addr or "").split(",")[0].strip()
    return request.remote_addr or ""


@app.before_request
def _req_id():
    g.req_id = uuid.uuid4().hex[:12]


@app.before_request
def _rate_limit():
    if request.path.startswith("/api/") and request.method != "OPTIONS":
        ip = _client_ip()
        now_t = time.time()
        with _RATE_LOCK:
            if len(_RATE) > 2000:
                for k in [k for k, v in _RATE.items() if not v or now_t - v[-1] > 300]:
                    del _RATE[k]
            hits = _RATE.setdefault(ip, [])
            hits[:] = [t for t in hits if now_t - t < 300]
            hits.append(now_t)
            n = len(hits)
        if n > 300:
            resp = jsonify({"error": "Too many requests. Slow down."})
            resp.status_code = 429
            resp.headers["Retry-After"] = "300"
            return resp


@app.before_request
def _guard():
    if request.path.startswith("/api/") and request.method in ("POST", "PUT", "PATCH") and not request.is_json:
        raise ApiError("Request must be JSON.", 415)


@app.after_request
def _after(resp):
    conn = g.pop("db", None)
    if conn is not None:
        if request.method != "GET" and resp.status_code < 400:
            conn.commit()
        else:
            conn.rollback()
        conn.close()
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "same-origin"
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src https://fonts.gstatic.com; img-src 'self' data:; script-src 'self'; frame-ancestors 'none'"
    )
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    rid = getattr(g, "req_id", None)
    if rid:
        resp.headers["X-Request-ID"] = rid
    return resp


# ---------------------------------------------------------------- schema
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'rep', active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, industry TEXT DEFAULT '', website TEXT DEFAULT '',
  phone TEXT DEFAULT '', email TEXT DEFAULT '', address TEXT DEFAULT '', city TEXT DEFAULT '', size TEXT DEFAULT '',
  tags TEXT DEFAULT '', notes TEXT DEFAULT '', owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT DEFAULT '', phone TEXT DEFAULT '',
  job_title TEXT DEFAULT '', company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  source TEXT DEFAULT '', tags TEXT DEFAULT '', notes TEXT DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT DEFAULT '', phone TEXT DEFAULT '',
  company TEXT DEFAULT '', source TEXT DEFAULT '', status TEXT DEFAULT 'new', score INTEGER DEFAULT 0,
  value REAL DEFAULT 0, tags TEXT DEFAULT '', notes TEXT DEFAULT '', converted_contact_id INTEGER,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  value REAL DEFAULT 0, stage TEXT DEFAULT 'new', probability INTEGER DEFAULT 10, expected_close TEXT DEFAULT '',
  lost_reason TEXT DEFAULT '', notes TEXT DEFAULT '', closed_at TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT DEFAULT (datetime('now','localtime')),
  deleted_at TEXT DEFAULT '', deleted_by INTEGER);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT DEFAULT '', due_date TEXT DEFAULT '',
  priority TEXT DEFAULT 'medium', contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE, deal_id INTEGER REFERENCES deals(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE, done INTEGER DEFAULT 0,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, subject TEXT DEFAULT '', body TEXT DEFAULT '',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE, company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  deal_id INTEGER REFERENCES deals(id) ON DELETE CASCADE, lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sku TEXT DEFAULT '', price REAL DEFAULT 0,
  tax_percent REAL DEFAULT 18, description TEXT DEFAULT '', active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE,
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL, contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL, status TEXT DEFAULT 'draft',
  issue_date TEXT DEFAULT '', valid_until TEXT DEFAULT '', discount REAL DEFAULT 0, notes TEXT DEFAULT '',
  total REAL DEFAULT 0, owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS quote_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  description TEXT NOT NULL, qty REAL DEFAULT 1, price REAL DEFAULT 0, tax_percent REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS automations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, trigger TEXT NOT NULL, action TEXT NOT NULL,
  conditions TEXT DEFAULT '{}', config TEXT DEFAULT '{}', active INTEGER DEFAULT 1,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, events TEXT DEFAULT '',
  active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS filters (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, entity TEXT NOT NULL, qs TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE INDEX IF NOT EXISTS idx_deals_stage ON deals(stage);
CREATE INDEX IF NOT EXISTS idx_deals_owner ON deals(owner_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_act_contact ON activities(contact_id);
CREATE INDEX IF NOT EXISTS idx_act_deal ON activities(deal_id);
CREATE INDEX IF NOT EXISTS idx_automations_trigger ON automations(trigger);
"""


def init_db():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    try:
        conn.execute("PRAGMA journal_mode = WAL")
    except sqlite3.DatabaseError as e:
        print("note: could not enable WAL:", e)
    conn.executescript(SCHEMA)
    conn.commit()
    # lightweight migration for older DBs
    try:
        cols = {r[1] for r in conn.execute("PRAGMA table_info(deals)").fetchall()}
        if "deleted_at" not in cols:
            conn.execute("ALTER TABLE deals ADD COLUMN deleted_at TEXT DEFAULT ''")
        if "deleted_by" not in cols:
            conn.execute("ALTER TABLE deals ADD COLUMN deleted_by INTEGER")
        if "tags" not in cols:
            conn.execute("ALTER TABLE deals ADD COLUMN tags TEXT DEFAULT ''")
        acols = {r[1] for r in conn.execute("PRAGMA table_info(automations)").fetchall()}
        if "runs" not in acols:
            conn.execute("ALTER TABLE automations ADD COLUMN runs INTEGER DEFAULT 0")
        if "last_run" not in acols:
            conn.execute("ALTER TABLE automations ADD COLUMN last_run TEXT DEFAULT ''")
        conn.commit()
    except Exception as e:
        print("migration note:", e)
    conn.close()


# ---------------------------------------------------------------- auth
def current_user():
    uid = session.get("uid")
    if not uid:
        return None
    if "cu" not in g:
        g.cu = qone("SELECT id, name, email, role, active FROM users WHERE id = ?", (uid,))
    u = g.cu
    return u if u and u["active"] else None


def login_required(f):
    @wraps(f)
    def wrapper(*a, **kw):
        if not current_user():
            raise ApiError("Sign in to continue.", 401)
        return f(*a, **kw)
    return wrapper


def roles_required(*roles):
    def deco(f):
        @wraps(f)
        def wrapper(*a, **kw):
            u = current_user()
            if not u:
                raise ApiError("Sign in to continue.", 401)
            if u["role"] not in roles:
                raise ApiError("You don't have permission to do that.", 403)
            return f(*a, **kw)
        return wrapper
    return deco


def is_rep():
    return current_user()["role"] == "rep"


def own(alias):
    if is_rep():
        return f" AND {alias}.owner_id = ?", [current_user()["id"]]
    return "", []


def public_user(u):
    return {k: u[k] for k in ("id", "name", "email", "role")} if u else None


FAILS = {}


def check_throttle(key):
    rec = FAILS.get(key)
    if rec and rec[0] >= 5 and time.time() - rec[1] < 300:
        raise ApiError("Too many attempts. Try again in a few minutes.", 429)
    if rec and time.time() - rec[1] >= 300:
        FAILS.pop(key, None)


def valid_password(pw):
    if not isinstance(pw, str) or len(pw) < 8:
        raise ApiError("Password must be at least 8 characters.")


def valid_email(email):
    if not email or "@" not in email or "." not in email.split("@")[-1]:
        raise ApiError("Enter a valid email address.")


@app.get("/api/auth/status")
def auth_status():
    n = qone("SELECT COUNT(*) AS n FROM users")["n"]
    return jsonify({"setup_needed": n == 0, "user": public_user(current_user())})


@app.post("/api/auth/setup")
def auth_setup():
    if qone("SELECT COUNT(*) AS n FROM users")["n"] > 0:
        raise ApiError("Setup is already complete.", 403)
    d = request.get_json(silent=True) or {}
    name, email = (d.get("name") or "").strip(), (d.get("email") or "").strip().lower()
    if not name:
        raise ApiError("Name is required.")
    valid_email(email)
    valid_password(d.get("password"))
    uid = ins("users", name=name, email=email, password_hash=generate_password_hash(d["password"]), role="admin")
    for k, v in SETTING_DEFAULTS.items():
        run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))
    if (d.get("business_name") or "").strip():
        run("UPDATE settings SET value = ? WHERE key = 'business_name'", (d["business_name"].strip(),))
    session.clear()
    session.permanent = True
    session["uid"] = uid
    if d.get("sample"):
        seed_demo(uid)
    return jsonify({"user": {"id": uid, "name": name, "email": email, "role": "admin"}}), 201


@app.post("/api/auth/login")
def auth_login():
    d = request.get_json(silent=True) or {}
    email = (d.get("email") or "").strip().lower()
    key = (request.remote_addr, email)
    check_throttle(key)
    u = qone("SELECT * FROM users WHERE email = ?", (email,))
    if not u or not u["active"] or not check_password_hash(u["password_hash"], d.get("password") or ""):
        rec = FAILS.get(key, (0, time.time()))
        FAILS[key] = (rec[0] + 1, rec[1])
        raise ApiError("Email or password is incorrect.", 401)
    FAILS.pop(key, None)
    session.clear()
    session.permanent = True
    session["uid"] = u["id"]
    return jsonify({"user": public_user(u)})


@app.post("/api/auth/logout")
def auth_logout():
    session.clear()
    return jsonify({"ok": True})


@app.put("/api/auth/profile")
@login_required
def auth_profile():
    name = ((request.get_json(silent=True) or {}).get("name") or "").strip()
    if not name:
        raise ApiError("Name is required.")
    run("UPDATE users SET name = ? WHERE id = ?", (name, current_user()["id"]))
    return jsonify({"ok": True, "name": name})


@app.post("/api/auth/password")
@login_required
def auth_password():
    d = request.get_json(silent=True) or {}
    u = qone("SELECT * FROM users WHERE id = ?", (current_user()["id"],))
    if not check_password_hash(u["password_hash"], d.get("current") or ""):
        raise ApiError("Current password is incorrect.")
    valid_password(d.get("new"))
    run("UPDATE users SET password_hash = ? WHERE id = ?", (generate_password_hash(d["new"]), u["id"]))
    return jsonify({"ok": True})


# ---------------------------------------------------------------- users
@app.get("/api/users")
@login_required
def users_list():
    return jsonify(qall("SELECT id, name, email, role, active, created_at FROM users ORDER BY active DESC, name COLLATE NOCASE"))


@app.post("/api/users")
@roles_required("admin")
def users_create():
    d = request.get_json(silent=True) or {}
    name, email, role = (d.get("name") or "").strip(), (d.get("email") or "").strip().lower(), d.get("role", "rep")
    if not name:
        raise ApiError("Name is required.")
    valid_email(email)
    valid_password(d.get("password"))
    if role not in ROLES:
        raise ApiError("Unknown role.")
    uid = ins("users", name=name, email=email, password_hash=generate_password_hash(d["password"]), role=role)
    return jsonify(qone("SELECT id, name, email, role, active, created_at FROM users WHERE id = ?", (uid,))), 201


@app.put("/api/users/<int:uid>")
@roles_required("admin")
def users_update(uid):
    d = request.get_json(silent=True) or {}
    u = qone("SELECT * FROM users WHERE id = ?", (uid,))
    if not u:
        raise ApiError("User not found.", 404)
    sets = {}
    if "name" in d:
        if not str(d["name"]).strip():
            raise ApiError("Name is required.")
        sets["name"] = str(d["name"]).strip()
    if "role" in d:
        if d["role"] not in ROLES:
            raise ApiError("Unknown role.")
        sets["role"] = d["role"]
    if "active" in d:
        sets["active"] = 1 if d["active"] else 0
    if d.get("password"):
        valid_password(d["password"])
        sets["password_hash"] = generate_password_hash(d["password"])
    new_role, new_active = sets.get("role", u["role"]), sets.get("active", u["active"])
    if u["role"] == "admin" and (new_role != "admin" or not new_active):
        others = qone("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id != ?", (uid,))["n"]
        if others == 0:
            raise ApiError("Keep at least one active admin.")
    if sets:
        run(f"UPDATE users SET {', '.join(k + ' = ?' for k in sets)} WHERE id = ?", [*sets.values(), uid])
    return jsonify(qone("SELECT id, name, email, role, active, created_at FROM users WHERE id = ?", (uid,)))


# ---------------------------------------------------------------- settings
def get_settings():
    out = dict(SETTING_DEFAULTS)
    for r in qall("SELECT key, value FROM settings"):
        out[r["key"]] = r["value"]
    return out


@app.get("/api/settings")
@login_required
def settings_get():
    return jsonify(get_settings())


@app.put("/api/settings")
@roles_required("admin")
def settings_put():
    d = request.get_json(silent=True) or {}
    for k in SETTING_KEYS:
        if k in d:
            v = str(d[k]).strip()
            if k == "monthly_target":
                try:
                    v = str(max(0, float(v or 0)))
                except ValueError:
                    raise ApiError("Monthly target must be a number.")
            run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (k, v))
    return jsonify(get_settings())


# ---------------------------------------------------------------- generic entities
ENT = {
    "companies": dict(
        cols=["name", "industry", "website", "phone", "email", "address", "city", "size", "tags", "notes", "owner_id"],
        req="name", search=["name", "industry", "city", "tags", "email"], owned=True, enums={},
        select="t.*, u.name AS owner_name, (SELECT COUNT(*) FROM contacts x WHERE x.company_id = t.id) AS contact_count, "
               "(SELECT COUNT(*) FROM deals x WHERE x.company_id = t.id) AS deal_count, "
               "(SELECT COALESCE(SUM(x.value), 0) FROM deals x WHERE x.company_id = t.id AND x.stage = 'won') AS won_value",
        joins="LEFT JOIN users u ON u.id = t.owner_id", order="t.name COLLATE NOCASE"),
    "contacts": dict(
        cols=["name", "email", "phone", "job_title", "company_id", "source", "tags", "notes", "owner_id"],
        req="name", search=["name", "email", "phone", "job_title", "tags"], owned=True, enums={},
        select="t.*, co.name AS company_name, u.name AS owner_name, "
               "(SELECT COUNT(*) FROM deals x WHERE x.contact_id = t.id) AS deal_count",
        joins="LEFT JOIN companies co ON co.id = t.company_id LEFT JOIN users u ON u.id = t.owner_id",
        order="t.name COLLATE NOCASE"),
    "leads": dict(
        cols=["name", "email", "phone", "company", "source", "status", "score", "value", "tags", "notes", "owner_id"],
        req="name", search=["name", "email", "phone", "company", "tags"], owned=True, enums={"status": LEAD_STATUSES},
        select="t.*, u.name AS owner_name", joins="LEFT JOIN users u ON u.id = t.owner_id",
        order="t.created_at DESC, t.id DESC"),
    "deals": dict(
        cols=["title", "contact_id", "company_id", "value", "stage", "probability", "expected_close",
              "lost_reason", "notes", "tags", "owner_id"],
        req="title", search=["title", "notes", "tags"], owned=True, enums={"stage": STAGES},
        select="t.*, c.name AS contact_name, co.name AS company_name, u.name AS owner_name",
        joins="LEFT JOIN contacts c ON c.id = t.contact_id LEFT JOIN companies co ON co.id = t.company_id "
              "LEFT JOIN users u ON u.id = t.owner_id",
        order="t.updated_at DESC, t.id DESC"),
    "tasks": dict(
        cols=["title", "description", "due_date", "priority", "contact_id", "company_id", "deal_id", "lead_id", "done", "owner_id"],
        req="title", search=["title", "description"], owned=True, enums={"priority": PRIORITIES},
        select="t.*, c.name AS contact_name, d.title AS deal_title, l.name AS lead_name, u.name AS owner_name",
        joins="LEFT JOIN contacts c ON c.id = t.contact_id LEFT JOIN deals d ON d.id = t.deal_id "
              "LEFT JOIN leads l ON l.id = t.lead_id LEFT JOIN users u ON u.id = t.owner_id",
        order="t.done ASC, CASE WHEN t.due_date = '' THEN 1 ELSE 0 END, t.due_date ASC, t.id DESC"),
    "products": dict(
        cols=["name", "sku", "price", "tax_percent", "description", "active"],
        req="name", search=["name", "sku", "description"], owned=False, enums={},
        select="t.*", joins="", order="t.name COLLATE NOCASE"),
}
FK_INT = {"company_id", "contact_id", "deal_id", "lead_id", "owner_id"}
NUM = {"value", "price", "tax_percent"}
INT = {"score", "probability"}
BOOL = {"done", "active"}


def clean_payload(table, data, partial=False):
    cfg, out = ENT[table], {}
    for c in cfg["cols"]:
        if c not in data:
            continue
        v = data[c]
        if isinstance(v, str):
            v = v.strip()
        try:
            if c in FK_INT:
                v = int(v) if v not in (None, "") else None
            elif c in NUM:
                v = float(v) if v not in (None, "") else 0.0
                if v < 0:
                    raise ApiError(f"{c.replace('_', ' ').capitalize()} can't be negative.")
            elif c in INT:
                v = int(float(v)) if v not in (None, "") else 0
                v = max(0, min(100, v))
            elif c in BOOL:
                v = 1 if v else 0
        except (TypeError, ValueError):
            raise ApiError(f"{c.replace('_', ' ').capitalize()} must be a number.")
        if c in cfg["enums"] and v not in cfg["enums"][c]:
            raise ApiError(f"Unknown {c}.")
        if c == "tags" and v:
            v = ", ".join(t.strip() for t in str(v).split(",") if t.strip())
        out[c] = v if v is not None else (None if c in FK_INT else "")
    req = cfg["req"]
    if (not partial or req in out) and not out.get(req):
        raise ApiError(f"{req.replace('_', ' ').capitalize()} is required.")
    return out


def fetch_one(name, rid):
    cfg = ENT[name]
    return qone(f"SELECT {cfg['select']} FROM {name} t {cfg['joins']} WHERE t.id = ?", (rid,))


def get_scoped(name, rid):
    cfg = ENT[name]
    row = qone(f"SELECT t.* FROM {name} t WHERE t.id = ?", (rid,))
    if not row:
        raise ApiError("Record not found.", 404)
    if cfg["owned"] and is_rep() and row.get("owner_id") != current_user()["id"]:
        raise ApiError("You don't have access to this record.", 403)
    return row


def log_system(subject, **links):
    ins("activities", type="system", subject=subject, user_id=current_user()["id"] if current_user() else None,
        created_at=now(), **links)


def make_list(name):
    @login_required
    def view():
        cfg = ENT[name]
        sql = f"SELECT {cfg['select']} FROM {name} t {cfg['joins']} WHERE 1=1"
        params = []
        if name == "deals":
            sql += " AND COALESCE(t.deleted_at,'') = ''"
        if cfg["owned"]:
            s, p = own("t")
            sql, params = sql + s, params + p
        for c in cfg["cols"] + ["id"]:
            if request.args.get(c, "") != "":
                sql += f" AND t.{c} = ?"
                params.append(request.args[c])
        qs = request.args.get("q", "").strip()
        if qs:
            sql += " AND (" + " OR ".join(f"t.{c} LIKE ?" for c in cfg["search"]) + ")"
            params += [f"%{qs}%"] * len(cfg["search"])
        return jsonify(qall(sql + " ORDER BY " + cfg["order"], params))
    return view


def make_get(name):
    @login_required
    def view(rid):
        get_scoped(name, rid)
        return jsonify(fetch_one(name, rid))
    return view


def make_create(name):
    @login_required
    def view():
        cfg, u = ENT[name], current_user()
        if name == "products" and u["role"] == "rep":
            raise ApiError("Only managers and admins can edit products.", 403)
        p = clean_payload(name, request.get_json(silent=True) or {})
        if cfg["owned"] and (u["role"] == "rep" or not p.get("owner_id")):
            p["owner_id"] = u["id"]
        if name == "deals":
            p.setdefault("stage", "new")
            if "probability" not in p:
                p["probability"] = STAGE_PROB[p["stage"]]
            if p.get("contact_id") and not p.get("company_id"):
                c = qone("SELECT company_id FROM contacts WHERE id = ?", (p["contact_id"],))
                p["company_id"] = c["company_id"] if c else None
            p["closed_at"] = today() if p["stage"] in ("won", "lost") else ""
            p["created_at"] = p["updated_at"] = now()
        rid = ins(name, **p)
        if name == "deals":
            log_system(f"Deal created in {p['stage']}", deal_id=rid, contact_id=p.get("contact_id"), company_id=p.get("company_id"))
        elif name == "leads":
            run_automations("lead_created", {"lead_id": rid, "owner_id": p.get("owner_id"),
                                              "status": p.get("status"), "score": p.get("score"),
                                              "source": p.get("source")})
        return jsonify(fetch_one(name, rid)), 201
    return view


def make_update(name):
    @login_required
    def view(rid):
        u = current_user()
        if name == "products" and u["role"] == "rep":
            raise ApiError("Only managers and admins can edit products.", 403)
        row = get_scoped(name, rid) if ENT[name]["owned"] else qone("SELECT * FROM products WHERE id = ?", (rid,))
        if not row:
            raise ApiError("Record not found.", 404)
        p = clean_payload(name, request.get_json(silent=True) or {}, partial=True)
        if u["role"] == "rep":
            p.pop("owner_id", None)
        after_save = None
        if name == "deals":
            p["updated_at"] = now()
            if "stage" in p and p["stage"] != row["stage"]:
                if "probability" not in p:
                    p["probability"] = STAGE_PROB[p["stage"]]
                p["closed_at"] = today() if p["stage"] in ("won", "lost") else ""
                if p["stage"] != "lost":
                    p.setdefault("lost_reason", "")
                log_system(f"Stage changed from {row['stage']} to {p['stage']}", deal_id=rid,
                           contact_id=row["contact_id"], company_id=row["company_id"])
                after_save = ("deal_stage_changed", {
                    "deal_id": rid, "stage": p["stage"], "from_stage": row["stage"],
                    "owner_id": p.get("owner_id") or row["owner_id"],
                    "company_id": row["company_id"], "contact_id": row["contact_id"],
                })
        if not p:
            raise ApiError("Nothing to update.")
        run(f"UPDATE {name} SET {', '.join(k + ' = ?' for k in p)} WHERE id = ?", [*p.values(), rid])
        if after_save:
            run_automations(*after_save)
        return jsonify(fetch_one(name, rid))
    return view


def make_delete(name):
    @login_required
    def view(rid):
        if name == "products" and is_rep():
            raise ApiError("Only managers and admins can edit products.", 403)
        if ENT[name]["owned"]:
            get_scoped(name, rid)
        elif not qone(f"SELECT id FROM {name} WHERE id = ?", (rid,)):
            raise ApiError("Record not found.", 404)
        run(f"DELETE FROM {name} WHERE id = ?", (rid,))
        return jsonify({"ok": True})
    return view


for _n in ENT:
    app.add_url_rule(f"/api/{_n}", f"list_{_n}", make_list(_n), methods=["GET"])
    app.add_url_rule(f"/api/{_n}", f"create_{_n}", make_create(_n), methods=["POST"])
    app.add_url_rule(f"/api/{_n}/<int:rid>", f"get_{_n}", make_get(_n), methods=["GET"])
    app.add_url_rule(f"/api/{_n}/<int:rid>", f"update_{_n}", make_update(_n), methods=["PUT"])
    app.add_url_rule(f"/api/{_n}/<int:rid>", f"delete_{_n}", make_delete(_n), methods=["DELETE"])


# ---------------------------------------------------------------- activities
LINKS = {"contact_id": "contacts", "company_id": "companies", "deal_id": "deals", "lead_id": "leads"}


@app.get("/api/activities")
@login_required
def activities_list():
    sql = ("SELECT a.*, u.name AS user_name, c.name AS contact_name, d.title AS deal_title, l.name AS lead_name, "
           "co.name AS company_name FROM activities a LEFT JOIN users u ON u.id = a.user_id "
           "LEFT JOIN contacts c ON c.id = a.contact_id LEFT JOIN deals d ON d.id = a.deal_id "
           "LEFT JOIN leads l ON l.id = a.lead_id LEFT JOIN companies co ON co.id = a.company_id WHERE 1=1")
    params, filtered = [], False
    for col, table in LINKS.items():
        if request.args.get(col):
            get_scoped(table, int(request.args[col]))
            sql += f" AND a.{col} = ?"
            params.append(int(request.args[col]))
            filtered = True
    if not filtered and is_rep():
        sql += " AND a.user_id = ?"
        params.append(current_user()["id"])
    limit = min(int(request.args.get("limit", 60)), 200)
    return jsonify(qall(sql + " ORDER BY a.created_at DESC, a.id DESC LIMIT ?", params + [limit]))


@app.post("/api/activities")
@login_required
def activities_create():
    d = request.get_json(silent=True) or {}
    if d.get("type") not in ACT_TYPES:
        raise ApiError("Unknown activity type.")
    subject, body = (d.get("subject") or "").strip(), (d.get("body") or "").strip()
    if not subject and not body:
        raise ApiError("Add a subject or some notes.")
    links = {}
    for col, table in LINKS.items():
        if d.get(col):
            get_scoped(table, int(d[col]))
            links[col] = int(d[col])
    if not links:
        raise ApiError("Link the activity to a record.")
    aid = ins("activities", type=d["type"], subject=subject, body=body, user_id=current_user()["id"], created_at=now(), **links)
    return jsonify(qone("SELECT a.*, u.name AS user_name FROM activities a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ?", (aid,))), 201


@app.delete("/api/activities/<int:aid>")
@login_required
def activities_delete(aid):
    a = qone("SELECT * FROM activities WHERE id = ?", (aid,))
    if not a:
        raise ApiError("Activity not found.", 404)
    u = current_user()
    if a["user_id"] != u["id"] and u["role"] == "rep":
        raise ApiError("You can only delete your own activities.", 403)
    run("DELETE FROM activities WHERE id = ?", (aid,))
    return jsonify({"ok": True})


# ---------------------------------------------------------------- lead conversion
@app.post("/api/leads/<int:lid>/convert")
@login_required
def lead_convert(lid):
    lead = get_scoped("leads", lid)
    if lead["status"] == "converted":
        raise ApiError("This lead is already converted.")
    d = request.get_json(silent=True) or {}
    owner = lead["owner_id"] or current_user()["id"]
    company_id = None
    if lead["company"]:
        c = qone("SELECT id FROM companies WHERE lower(name) = lower(?)", (lead["company"],))
        company_id = c["id"] if c else ins("companies", name=lead["company"], owner_id=owner, created_at=now())
    contact_id = ins("contacts", name=lead["name"], email=lead["email"], phone=lead["phone"], company_id=company_id,
                     source=lead["source"], tags=lead["tags"], notes=lead["notes"], owner_id=owner, created_at=now())
    deal_id = None
    if d.get("create_deal"):
        title = (d.get("deal_title") or "").strip() or f"{lead['company'] or lead['name']} deal"
        try:
            value = float(d.get("deal_value") if d.get("deal_value") not in (None, "") else lead["value"])
        except (TypeError, ValueError):
            raise ApiError("Deal value must be a number.")
        deal_id = ins("deals", title=title, contact_id=contact_id, company_id=company_id, value=value, stage="new",
                      probability=STAGE_PROB["new"], owner_id=owner, created_at=now(), updated_at=now())
        log_system("Deal created from lead", deal_id=deal_id, contact_id=contact_id, company_id=company_id)
    run("UPDATE leads SET status = 'converted', converted_contact_id = ? WHERE id = ?", (contact_id, lid))
    run("UPDATE activities SET contact_id = ?, company_id = ? WHERE lead_id = ?", (contact_id, company_id, lid))
    log_system("Converted from lead", contact_id=contact_id, company_id=company_id, lead_id=lid)
    return jsonify({"contact_id": contact_id, "company_id": company_id, "deal_id": deal_id})


# ---------------------------------------------------------------- quotes
def quote_totals(items, discount):
    sub = sum(i["qty"] * i["price"] for i in items)
    disc = sub * discount / 100.0
    tax = sum(i["qty"] * i["price"] * (1 - discount / 100.0) * i["tax_percent"] / 100.0 for i in items)
    return {"subtotal": sub, "discount_amount": disc, "tax": tax, "total": sub - disc + tax}


def clean_items(raw):
    items = []
    for r in raw or []:
        desc = (r.get("description") or "").strip()
        if not desc:
            continue
        try:
            qty, price, tax = float(r.get("qty") or 0), float(r.get("price") or 0), float(r.get("tax_percent") or 0)
        except (TypeError, ValueError):
            raise ApiError("Line item numbers are invalid.")
        if qty <= 0 or price < 0 or tax < 0:
            raise ApiError("Quantity must be above zero, and price and tax can't be negative.")
        items.append({"description": desc, "qty": qty, "price": price, "tax_percent": tax})
    if not items:
        raise ApiError("Add at least one line item.")
    return items


QUOTE_SELECT = ("SELECT q.*, c.name AS contact_name, c.email AS contact_email, co.name AS company_name, "
                "d.title AS deal_title, u.name AS owner_name FROM quotes q "
                "LEFT JOIN contacts c ON c.id = q.contact_id LEFT JOIN companies co ON co.id = q.company_id "
                "LEFT JOIN deals d ON d.id = q.deal_id LEFT JOIN users u ON u.id = q.owner_id")


def quote_full(qid):
    q = qone(QUOTE_SELECT + " WHERE q.id = ?", (qid,))
    q["items"] = qall("SELECT description, qty, price, tax_percent FROM quote_items WHERE quote_id = ? ORDER BY id", (qid,))
    q.update(quote_totals(q["items"], q["discount"]))
    return q


def quote_scoped(qid):
    row = qone("SELECT * FROM quotes WHERE id = ?", (qid,))
    if not row:
        raise ApiError("Quote not found.", 404)
    if is_rep() and row["owner_id"] != current_user()["id"]:
        raise ApiError("You don't have access to this quote.", 403)
    return row


def next_quote_number(year):
    seq = 1
    while True:
        number = f"Q-{year}-{seq:04d}"
        if not qone("SELECT 1 FROM quotes WHERE number = ?", (number,)):
            return number
        seq += 1


@app.get("/api/quotes")
@login_required
def quotes_list():
    s, p = own("q")
    sql = QUOTE_SELECT + " WHERE 1=1" + s
    if request.args.get("deal_id"):
        sql += " AND q.deal_id = ?"
        p.append(int(request.args["deal_id"]))
    return jsonify(qall(sql + " ORDER BY q.id DESC", p))


@app.get("/api/quotes/<int:qid>")
@login_required
def quotes_get(qid):
    quote_scoped(qid)
    return jsonify(quote_full(qid))


def save_quote_fields(d, existing=None):
    f = {}
    for k in ("deal_id", "contact_id", "company_id"):
        if k in d:
            f[k] = int(d[k]) if d[k] not in (None, "") else None
    if "status" in d:
        if d["status"] not in QUOTE_STATUSES:
            raise ApiError("Unknown status.")
        f["status"] = d["status"]
    for k in ("issue_date", "valid_until", "notes"):
        if k in d:
            f[k] = (d[k] or "").strip()
    if "discount" in d:
        try:
            f["discount"] = max(0.0, min(100.0, float(d["discount"] or 0)))
        except (TypeError, ValueError):
            raise ApiError("Discount must be a number.")
    return f


@app.post("/api/quotes")
@login_required
def quotes_create():
    d = request.get_json(silent=True) or {}
    items = clean_items(d.get("items"))
    f = save_quote_fields(d)
    if f.get("deal_id"):
        deal = get_scoped("deals", f["deal_id"])
        f.setdefault("contact_id", deal["contact_id"])
        f.setdefault("company_id", deal["company_id"])
        f["contact_id"] = f["contact_id"] or deal["contact_id"]
        f["company_id"] = f["company_id"] or deal["company_id"]
    f.setdefault("issue_date", today())
    f["issue_date"] = f["issue_date"] or today()
    if not f.get("valid_until"):
        f["valid_until"] = (date.today() + timedelta(days=15)).isoformat()
    number = next_quote_number(date.today().year)
    qid = ins("quotes", number=number, owner_id=current_user()["id"], created_at=now(), **f)
    for i in items:
        ins("quote_items", quote_id=qid, **i)
    total = quote_totals(items, f.get("discount", 0.0))["total"]
    run("UPDATE quotes SET total = ? WHERE id = ?", (total, qid))
    if f.get("deal_id"):
        log_system(f"Quote {number} created", deal_id=f["deal_id"], contact_id=f.get("contact_id"))
    return jsonify(quote_full(qid)), 201


@app.put("/api/quotes/<int:qid>")
@login_required
def quotes_update(qid):
    old = quote_scoped(qid)
    d = request.get_json(silent=True) or {}
    f = save_quote_fields(d)
    items = None
    if "items" in d:
        items = clean_items(d["items"])
        run("DELETE FROM quote_items WHERE quote_id = ?", (qid,))
        for i in items:
            ins("quote_items", quote_id=qid, **i)
    if items is None:
        items = qall("SELECT qty, price, tax_percent FROM quote_items WHERE quote_id = ?", (qid,))
    f["total"] = quote_totals(items, f.get("discount", old["discount"]))["total"]
    run(f"UPDATE quotes SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", [*f.values(), qid])
    if "status" in f and f["status"] != old["status"] and old["deal_id"]:
        log_system(f"Quote {old['number']} marked {f['status']}", deal_id=old["deal_id"], contact_id=old["contact_id"])
        if f["status"] == "accepted":
            run_automations("quote_accepted", {"quote_id": qid, "deal_id": old["deal_id"],
                                               "owner_id": old["owner_id"]})
    return jsonify(quote_full(qid))


@app.delete("/api/quotes/<int:qid>")
@login_required
def quotes_delete(qid):
    quote_scoped(qid)
    run("DELETE FROM quotes WHERE id = ?", (qid,))
    return jsonify({"ok": True})


# ---------------------------------------------------------------- dashboard, reports, notifications, search
def last_months(n):
    t = date.today()
    y, m, out = t.year, t.month, []
    for i in range(n - 1, -1, -1):
        mm, yy = m - i, y
        while mm <= 0:
            mm += 12
            yy -= 1
        out.append(f"{yy}-{mm:02d}")
    return out


@app.get("/api/dashboard")
@login_required
def dashboard():
    u = current_user()
    ds, dp = own("d")
    ls, lp = own("l")
    ts, tp = own("t")
    t0 = today()
    month_start = date.today().replace(day=1).isoformat()
    op = qone(f"SELECT COUNT(*) n, COALESCE(SUM(value),0) v, COALESCE(SUM(value*probability/100.0),0) w "
              f"FROM deals d WHERE stage NOT IN ('won','lost') AND COALESCE(deleted_at,'')=''{ds}", dp)
    won = qone(f"SELECT COUNT(*) n, COALESCE(SUM(value),0) v FROM deals d WHERE stage='won' AND COALESCE(deleted_at,'')=''{ds}", dp)
    lost = qone(f"SELECT COUNT(*) n FROM deals d WHERE stage='lost' AND COALESCE(deleted_at,'')=''{ds}", dp)
    won_month = qone(f"SELECT COALESCE(SUM(value),0) v, COUNT(*) n FROM deals d WHERE stage='won' AND closed_at >= ? AND COALESCE(deleted_at,'')=''{ds}", [month_start] + dp)
    closed = won["n"] + lost["n"]
    by_stage = {s: {"count": 0, "value": 0.0} for s in STAGES}
    for r in qall(f"SELECT stage, COUNT(*) c, COALESCE(SUM(value),0) v FROM deals d WHERE 1=1 AND COALESCE(deleted_at,'')=''{ds} GROUP BY stage", dp):
        by_stage[r["stage"]] = {"count": r["c"], "value": r["v"]}
    months = last_months(6)
    trend_map = {r["m"]: r for r in qall(
        f"SELECT substr(closed_at,1,7) m, COUNT(*) c, COALESCE(SUM(value),0) v FROM deals d "
        f"WHERE stage='won' AND closed_at >= ? AND COALESCE(deleted_at,'')=''{ds} GROUP BY m", [months[0] + "-01"] + dp)}
    trend = [{"month": m, "value": trend_map.get(m, {}).get("v", 0), "count": trend_map.get(m, {}).get("c", 0)} for m in months]
    sources = qall(f"SELECT CASE WHEN source='' THEN 'Unknown' ELSE source END AS source, COUNT(*) c FROM leads l "
                   f"WHERE 1=1{ls} GROUP BY 1 ORDER BY c DESC", lp)
    since30 = (date.today() - timedelta(days=30)).isoformat()
    new_leads = qone(f"SELECT COUNT(*) n FROM leads l WHERE created_at >= ?{ls}", [since30] + lp)["n"]
    open_leads = qone(f"SELECT COUNT(*) n FROM leads l WHERE status NOT IN ('converted','unqualified'){ls}", lp)["n"]
    overdue = qone(f"SELECT COUNT(*) n FROM tasks t WHERE done=0 AND due_date!='' AND due_date < ?{ts}", [t0] + tp)["n"]
    due_today = qone(f"SELECT COUNT(*) n FROM tasks t WHERE done=0 AND due_date = ?{ts}", [t0] + tp)["n"]
    task_rows = qall(
        f"SELECT t.*, c.name AS contact_name, d.title AS deal_title FROM tasks t "
        f"LEFT JOIN contacts c ON c.id = t.contact_id LEFT JOIN deals d ON d.id = t.deal_id "
        f"WHERE t.done=0 AND t.due_date!='' AND t.due_date <= ?{ts} ORDER BY t.due_date LIMIT 8", [t0] + tp)
    closing = qall(
        f"SELECT d.id, d.title, d.value, d.stage, d.expected_close, d.probability, co.name AS company_name FROM deals d "
        f"LEFT JOIN companies co ON co.id = d.company_id WHERE d.stage NOT IN ('won','lost') AND d.expected_close != '' "
        f"AND d.expected_close <= ? AND COALESCE(d.deleted_at,'')=''{ds} ORDER BY d.expected_close LIMIT 6",
        [(date.today() + timedelta(days=30)).isoformat()] + dp)
    act_sql = ("SELECT a.*, u.name AS user_name, c.name AS contact_name, d.title AS deal_title, l.name AS lead_name "
               "FROM activities a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN contacts c ON c.id = a.contact_id "
               "LEFT JOIN deals d ON d.id = a.deal_id LEFT JOIN leads l ON l.id = a.lead_id WHERE 1=1")
    ap = []
    if u["role"] == "rep":
        act_sql += " AND a.user_id = ?"
        ap.append(u["id"])
    recent = qall(act_sql + " ORDER BY a.created_at DESC, a.id DESC LIMIT 8", ap)
    leaderboard = []
    if u["role"] != "rep":
        since90 = (date.today() - timedelta(days=90)).isoformat()
        leaderboard = qall(
            "SELECT u.id, u.name, "
            "COALESCE(SUM(CASE WHEN d.stage='won' AND d.closed_at >= ? THEN d.value END),0) AS won_value, "
            "COUNT(CASE WHEN d.stage='won' AND d.closed_at >= ? THEN 1 END) AS won_count, "
            "COALESCE(SUM(CASE WHEN d.stage NOT IN ('won','lost') THEN d.value END),0) AS open_value "
            "FROM users u LEFT JOIN deals d ON d.owner_id = u.id AND COALESCE(d.deleted_at,'')='' "
            "WHERE u.active = 1 GROUP BY u.id ORDER BY won_value DESC, open_value DESC LIMIT 6", (since90, since90))
    return jsonify({
        "open_deals": op["n"], "pipeline_value": op["v"], "weighted_forecast": op["w"],
        "won_total": won["v"], "won_count": won["n"], "won_month": won_month["v"], "won_month_count": won_month["n"],
        "win_rate": round(won["n"] / closed * 100) if closed else None,
        "target": float(get_settings()["monthly_target"] or 0),
        "contacts": qone(f"SELECT COUNT(*) n FROM contacts t WHERE 1=1{ts}", tp)["n"],
        "companies": qone(f"SELECT COUNT(*) n FROM companies t WHERE 1=1{ts}", tp)["n"],
        "new_leads": new_leads, "open_leads": open_leads, "overdue_tasks": overdue, "tasks_due_today": due_today,
        "by_stage": by_stage, "trend": trend, "lead_sources": sources, "tasks": task_rows,
        "closing_soon": closing, "recent_activities": recent, "leaderboard": leaderboard, "today": t0,
    })


@app.get("/api/reports")
@login_required
def reports():
    ds, dp = own("d")
    ls, lp = own("l")
    months = last_months(12)
    rows = qall(f"SELECT substr(closed_at,1,7) m, stage, COUNT(*) c, COALESCE(SUM(value),0) v FROM deals d "
                f"WHERE stage IN ('won','lost') AND closed_at >= ? AND COALESCE(deleted_at,'')=''{ds} GROUP BY m, stage",
                [months[0] + "-01"] + dp)
    monthly = [{"month": m, "won_value": 0, "won_count": 0, "lost_value": 0, "lost_count": 0} for m in months]
    idx = {m["month"]: m for m in monthly}
    for r in rows:
        if r["m"] in idx:
            idx[r["m"]][f"{r['stage']}_value"], idx[r["m"]][f"{r['stage']}_count"] = r["v"], r["c"]
    forecast_rows = qall(f"SELECT substr(expected_close,1,7) m, COUNT(*) c, COALESCE(SUM(value),0) v, "
                         f"COALESCE(SUM(value*probability/100.0),0) w FROM deals d WHERE stage NOT IN ('won','lost') "
                         f"AND expected_close != '' AND COALESCE(deleted_at,'')=''{ds} GROUP BY m ORDER BY m LIMIT 8", dp)
    by_source = qall(f"SELECT CASE WHEN source='' THEN 'Unknown' ELSE source END AS source, COUNT(*) total, "
                     f"SUM(CASE WHEN status='converted' THEN 1 ELSE 0 END) converted FROM leads l WHERE 1=1{ls} "
                     f"GROUP BY 1 ORDER BY total DESC", lp)
    lost_reasons = qall(f"SELECT CASE WHEN lost_reason='' THEN 'Not recorded' ELSE lost_reason END AS reason, COUNT(*) c, "
                        f"COALESCE(SUM(value),0) v FROM deals d WHERE stage='lost' AND COALESCE(deleted_at,'')=''{ds} GROUP BY 1 ORDER BY c DESC", dp)
    stats = qone(f"SELECT AVG(value) avg_deal, AVG(julianday(closed_at) - julianday(substr(created_at,1,10))) cycle "
                 f"FROM deals d WHERE stage='won' AND COALESCE(deleted_at,'')=''{ds}", dp)
    by_rep = []
    if current_user()["role"] != "rep":
        by_rep = qall(
            "SELECT u.id, u.name, COUNT(CASE WHEN d.stage='won' THEN 1 END) won_count, "
            "COALESCE(SUM(CASE WHEN d.stage='won' THEN d.value END),0) won_value, "
            "COUNT(CASE WHEN d.stage='lost' THEN 1 END) lost_count, "
            "COALESCE(SUM(CASE WHEN d.stage NOT IN ('won','lost') THEN d.value END),0) open_value, "
            "COUNT(CASE WHEN d.stage NOT IN ('won','lost') THEN 1 END) open_count "
            "FROM users u LEFT JOIN deals d ON d.owner_id = u.id AND COALESCE(d.deleted_at,'')='' "
            "WHERE u.active = 1 GROUP BY u.id ORDER BY won_value DESC")
    return jsonify({
        "monthly": monthly, "forecast": forecast_rows, "by_source": by_source, "lost_reasons": lost_reasons,
        "avg_deal": stats["avg_deal"] or 0, "avg_cycle_days": round(stats["cycle"]) if stats["cycle"] is not None else None,
        "by_rep": by_rep,
    })


@app.get("/api/reports/forecast")
@login_required
def forecast_by_rep():
    ds, dp = own("d")
    rows = qall(
        f"SELECT u.id AS rep_id, u.name AS rep_name, substr(d.expected_close,1,7) AS month, "
        f"COUNT(*) AS deal_count, COALESCE(SUM(d.value),0) AS value, "
        f"COALESCE(SUM(d.value*d.probability/100.0),0) AS weighted "
        f"FROM deals d JOIN users u ON u.id = d.owner_id "
        f"WHERE d.stage NOT IN ('won','lost') AND d.expected_close != '' AND COALESCE(d.deleted_at,'')=''{ds} "
        f"GROUP BY u.id, month ORDER BY month, rep_name", dp)
    return jsonify(rows)


@app.get("/api/notifications")
@login_required
def notifications():
    ds, dp = own("d")
    ts, tp = own("t")
    t0 = today()
    overdue = qall(f"SELECT t.id, t.title, t.due_date FROM tasks t WHERE done=0 AND due_date!='' AND due_date < ?{ts} "
                   f"ORDER BY due_date LIMIT 6", [t0] + tp)
    due_today = qall(f"SELECT t.id, t.title, t.due_date FROM tasks t WHERE done=0 AND due_date = ?{ts} LIMIT 6", [t0] + tp)
    soon = qall(f"SELECT d.id, d.title, d.expected_close, d.value FROM deals d WHERE stage NOT IN ('won','lost') "
                f"AND expected_close != '' AND expected_close BETWEEN ? AND ? AND COALESCE(deleted_at,'')=''{ds} "
                f"ORDER BY expected_close LIMIT 5",
                [t0, (date.today() + timedelta(days=7)).isoformat()] + dp)
    stale = qall(f"SELECT d.id, d.title, substr(d.updated_at,1,10) AS last_update, d.value FROM deals d "
                 f"WHERE stage NOT IN ('won','lost') AND substr(updated_at,1,10) <= ? AND COALESCE(deleted_at,'')=''{ds} "
                 f"ORDER BY updated_at LIMIT 5",
                 [(date.today() - timedelta(days=14)).isoformat()] + dp)
    return jsonify({"overdue": overdue, "due_today": due_today, "closing_soon": soon, "stale": stale,
                    "count": len(overdue) + len(due_today) + len(soon) + len(stale)})


@app.get("/api/search")
@login_required
def search():
    q = (request.args.get("q") or "").strip()
    if len(q) < 2:
        return jsonify({"contacts": [], "companies": [], "deals": [], "leads": []})
    like, out = f"%{q}%", {}
    spec = {
        "contacts": ("SELECT t.id, t.name AS title, COALESCE(co.name, '') AS sub FROM contacts t LEFT JOIN companies co ON co.id = t.company_id",
                     ["t.name", "t.email", "t.phone", "co.name"]),
        "companies": ("SELECT t.id, t.name AS title, t.city AS sub FROM companies t", ["t.name", "t.city", "t.industry"]),
        "deals": ("SELECT t.id, t.title AS title, t.stage AS sub FROM deals t", ["t.title"]),
        "leads": ("SELECT t.id, t.name AS title, t.company AS sub FROM leads t", ["t.name", "t.company", "t.email"]),
    }
    for key, (base, cols) in spec.items():
        s, p = own("t")
        extra = " AND COALESCE(t.deleted_at,'')=''" if key == "deals" else ""
        out[key] = qall(f"{base} WHERE (" + " OR ".join(f"{c} LIKE ?" for c in cols) + f"){s}{extra} LIMIT 5",
                        [like] * len(cols) + p)
    return jsonify(out)


# ---------------------------------------------------------------- CSV import / export
CSV_FIELDS = {
    "contacts": ["name", "email", "phone", "job_title", "company", "source", "tags", "notes"],
    "companies": ["name", "industry", "website", "phone", "email", "address", "city", "size", "tags", "notes"],
    "leads": ["name", "email", "phone", "company", "source", "status", "score", "value", "tags", "notes"],
    "deals": ["title", "contact", "company", "value", "stage", "probability", "expected_close", "notes"],
}


def safe_cell(v):
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@") and not s.lstrip("+-").replace(".", "", 1).isdigit() else s


@app.get("/api/export/<name>")
@login_required
def export_csv(name):
    if name not in CSV_FIELDS:
        raise ApiError("Nothing to export.", 404)
    cfg = ENT[name]
    s, p = own("t")
    extra = " AND COALESCE(t.deleted_at,'')=''" if name == "deals" else ""
    rows = qall(f"SELECT {cfg['select']} FROM {name} t {cfg['joins']} WHERE 1=1{s}{extra} ORDER BY t.id", p)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(CSV_FIELDS[name])
    for r in rows:
        r = dict(r)
        if name == "contacts":
            r["company"] = r.get("company_name") or ""
        if name == "deals":
            r["contact"], r["company"] = r.get("contact_name") or "", r.get("company_name") or ""
        w.writerow([safe_cell(r.get(f)) for f in CSV_FIELDS[name]])
    return Response("\ufeff" + buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f"attachment; filename={name}-{today()}.csv"})


def find_or_create_company(name, owner):
    name = (name or "").strip()
    if not name:
        return None
    c = qone("SELECT id FROM companies WHERE lower(name) = lower(?)", (name,))
    return c["id"] if c else ins("companies", name=name, owner_id=owner, created_at=now())


@app.post("/api/import/<name>")
@login_required
def import_csv(name):
    if name not in CSV_FIELDS:
        raise ApiError("Can't import into that list.", 404)
    rows = (request.get_json(silent=True) or {}).get("rows")
    if not isinstance(rows, list) or not rows:
        raise ApiError("No rows to import.")
    if len(rows) > 2000:
        raise ApiError("Import up to 2,000 rows at a time.")
    uid, imported, errors = current_user()["id"], 0, []
    for i, raw in enumerate(rows, start=2):
        r = {k: (str(v).strip() if v is not None else "") for k, v in (raw or {}).items() if k in CSV_FIELDS[name]}
        try:
            if name == "contacts":
                if not r.get("name"):
                    raise ValueError("name is required")
                cid = find_or_create_company(r.pop("company", ""), uid)
                ins("contacts", company_id=cid, owner_id=uid, created_at=now(), **r)
            elif name == "companies":
                if not r.get("name"):
                    raise ValueError("name is required")
                ins("companies", owner_id=uid, created_at=now(), **r)
            elif name == "leads":
                if not r.get("name"):
                    raise ValueError("name is required")
                r["status"] = r.get("status", "").lower() if r.get("status", "").lower() in LEAD_STATUSES else "new"
                r["score"] = max(0, min(100, int(float(r.get("score") or 0))))
                r["value"] = float(r.get("value") or 0)
                new_lid = ins("leads", owner_id=uid, created_at=now(), **r)
                run_automations("lead_created", {"lead_id": new_lid, "owner_id": uid, "status": r.get("status"),
                                                 "score": r.get("score"), "source": r.get("source")})
            else:
                if not r.get("title"):
                    raise ValueError("title is required")
                company = find_or_create_company(r.pop("company", ""), uid)
                contact_name = r.pop("contact", "")
                contact = qone("SELECT id, company_id FROM contacts WHERE lower(name) = lower(?)",
                               (contact_name,)) if contact_name else None
                stage = r.get("stage", "").lower() if r.get("stage", "").lower() in STAGES else "new"
                prob = int(float(r["probability"])) if r.get("probability") else STAGE_PROB[stage]
                cid_final = company or (contact.get("company_id") if contact else None)
                ins("deals", title=r["title"], contact_id=contact["id"] if contact else None,
                    company_id=cid_final, value=float(r.get("value") or 0), stage=stage,
                    probability=max(0, min(100, prob)), expected_close=r.get("expected_close", ""),
                    notes=r.get("notes", ""), closed_at=today() if stage in ("won", "lost") else "",
                    owner_id=uid, created_at=now(), updated_at=now())
            imported += 1
        except (ValueError, TypeError) as e:
            errors.append(f"Row {i}: {e}")
    return jsonify({"imported": imported, "skipped": len(rows) - imported, "errors": errors[:5]})


@app.post("/api/import/<name>/preview")
@login_required
def import_preview(name):
    if name not in CSV_FIELDS:
        raise ApiError("Can't import into that list.", 404)
    rows = (request.get_json(silent=True) or {}).get("rows") or []
    return jsonify({"columns": CSV_FIELDS[name], "sample": rows[:5], "total": len(rows)})


# ---------------------------------------------------------------- health
@app.get("/api/health")
def health():
    try:
        qone("SELECT 1")
        db_ok = True
    except Exception:
        db_ok = False
    return jsonify({
        "ok": db_ok, "version": APP_VERSION,
        "uptime_seconds": int(time.time() - STARTED_AT),
        "db": "up" if db_ok else "down",
        "time": now(),
    })


# ---------------------------------------------------------------- automations
AUTOMATION_TRIGGERS = ["deal_stage_changed", "deal_idle", "lead_created", "task_overdue", "quote_accepted"]
AUTOMATION_ACTIONS = ["create_task", "create_activity", "update_deal_stage", "notify_owner", "add_tag"]


@app.get("/api/automations")
@roles_required("admin", "manager")
def automations_list():
    return jsonify(qall("SELECT * FROM automations ORDER BY id DESC"))


@app.post("/api/automations")
@roles_required("admin", "manager")
def automations_create():
    d = request.get_json(silent=True) or {}
    trigger, action = d.get("trigger"), d.get("action")
    if trigger not in AUTOMATION_TRIGGERS:
        raise ApiError("Unknown trigger.")
    if action not in AUTOMATION_ACTIONS:
        raise ApiError("Unknown action.")
    aid = ins("automations", name=((d.get("name") or "").strip() or f"{trigger} -> {action}")[:120],
              trigger=trigger, action=action, conditions=json_dumps(d.get("conditions") or {}),
              config=json_dumps(d.get("config") or {}), active=1 if d.get("active", True) else 0,
              owner_id=current_user()["id"], created_at=now())
    return jsonify(qone("SELECT * FROM automations WHERE id = ?", (aid,))), 201


@app.put("/api/automations/<int:aid>")
@roles_required("admin", "manager")
def automations_update(aid):
    if not qone("SELECT id FROM automations WHERE id = ?", (aid,)):
        raise ApiError("Automation not found.", 404)
    d = request.get_json(silent=True) or {}
    sets = {}
    if "name" in d:
        sets["name"] = str(d["name"]).strip()
    if "trigger" in d:
        if d["trigger"] not in AUTOMATION_TRIGGERS:
            raise ApiError("Unknown trigger.")
        sets["trigger"] = d["trigger"]
    if "action" in d:
        if d["action"] not in AUTOMATION_ACTIONS:
            raise ApiError("Unknown action.")
        sets["action"] = d["action"]
    if "conditions" in d:
        sets["conditions"] = json_dumps(d["conditions"] or {})
    if "config" in d:
        sets["config"] = json_dumps(d["config"] or {})
    if "active" in d:
        sets["active"] = 1 if d["active"] else 0
    if sets:
        run(f"UPDATE automations SET {', '.join(k + ' = ?' for k in sets)} WHERE id = ?", [*sets.values(), aid])
    return jsonify(qone("SELECT * FROM automations WHERE id = ?", (aid,)))


@app.delete("/api/automations/<int:aid>")
@roles_required("admin", "manager")
def automations_delete(aid):
    if not qone("SELECT id FROM automations WHERE id = ?", (aid,)):
        raise ApiError("Automation not found.", 404)
    run("DELETE FROM automations WHERE id = ?", (aid,))
    return jsonify({"ok": True})


def _automation_matches(rule, context):
    cond = json_loads(rule["conditions"])
    for k, v in cond.items():
        if v in (None, ""):
            continue
        if k not in context or str(context[k]).lower() != str(v).lower():
            return False
    return True


def _run_action(rule, context):
    """Perform one automation action. Time-based triggers pass recurring=True, which makes the
    action idempotent so the same follow-up is not created again on every scheduler tick."""
    cfg = json_loads(rule["config"])
    action = rule["action"]
    owner = context.get("owner_id") or (current_user()["id"] if current_user() else None)
    recurring = bool(context.get("recurring"))
    links = {k: context[k] for k in ("deal_id", "lead_id", "contact_id") if context.get(k)}
    week_ago = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d %H:%M:%S")

    def make_task(title, description, priority, due):
        if context.get("task_id"):
            description = (description + f" [task #{context['task_id']}]").strip()
        if recurring and qone(
                "SELECT id FROM tasks WHERE title = ? AND description = ? AND done = 0 AND COALESCE(owner_id,0) = ? "
                "AND COALESCE(deal_id,0) = ? AND COALESCE(lead_id,0) = ? AND COALESCE(contact_id,0) = ?",
                (title, description, owner or 0, links.get("deal_id", 0), links.get("lead_id", 0),
                 links.get("contact_id", 0))):
            return
        ins("tasks", title=title, description=description, due_date=due, priority=priority,
            owner_id=owner, created_at=now(), **links)

    def make_activity(subject, body):
        if recurring and qone(
                "SELECT id FROM activities WHERE subject = ? AND created_at >= ? AND COALESCE(deal_id,0) = ? "
                "AND COALESCE(lead_id,0) = ? AND COALESCE(contact_id,0) = ?",
                (subject, week_ago, links.get("deal_id", 0), links.get("lead_id", 0), links.get("contact_id", 0))):
            return
        ins("activities", type="system", subject=subject, body=body,
            user_id=current_user()["id"] if current_user() else None, created_at=now(), **links)

    if action == "create_task":
        title = (cfg.get("title") or "Automated follow-up").strip()[:200]
        priority = cfg.get("priority") if cfg.get("priority") in PRIORITIES else "medium"
        try:
            due = (date.today() + timedelta(days=max(0, int(cfg.get("due_in_days") or 0)))).isoformat()
        except (TypeError, ValueError):
            due = today()
        make_task(title, cfg.get("description", ""), priority, due)
    elif action == "create_activity":
        make_activity((cfg.get("subject") or "Automation").strip()[:200], cfg.get("body", ""))
    elif action == "update_deal_stage":
        if context.get("deal_id") and cfg.get("stage") in STAGES:
            cur = qone("SELECT stage FROM deals WHERE id = ?", (context["deal_id"],))
            if cur and cur["stage"] != cfg["stage"]:
                run("UPDATE deals SET stage = ?, probability = ?, updated_at = ?, closed_at = ? WHERE id = ?",
                    (cfg["stage"], STAGE_PROB[cfg["stage"]], now(),
                     today() if cfg["stage"] in ("won", "lost") else "", context["deal_id"]))
                make_activity(f"Automation moved deal from {cur['stage']} to {cfg['stage']}", "")
    elif action == "notify_owner":
        # Shows up in the owner's Tasks list, task badge and notification bell as a task due today.
        msg = (cfg.get("message") or "Notification").strip()[:200]
        make_task(msg, "Created by an automation.", "high", today())
    elif action == "add_tag":
        tag = (cfg.get("tag") or "").strip()
        for table, key in (("deals", "deal_id"), ("leads", "lead_id")):
            if tag and context.get(key):
                cur = qone(f"SELECT tags FROM {table} WHERE id = ?", (context[key],))
                if cur:
                    existing = [t.strip() for t in (cur["tags"] or "").split(",") if t.strip()]
                    if tag not in existing:
                        existing.append(tag)
                        run(f"UPDATE {table} SET tags = ? WHERE id = ?", (", ".join(existing), context[key]))


def run_automations(trigger, context):
    """Run every active rule for a trigger. One failing rule never stops the others. Returns actions run."""
    fired = 0
    try:
        rules = qall("SELECT * FROM automations WHERE active = 1 AND trigger = ?", (trigger,))
    except Exception as e:
        app.logger.warning("automation lookup failed: %s", e)
        return 0
    for r in rules:
        try:
            if _automation_matches(r, context):
                _run_action(r, context)
                run("UPDATE automations SET runs = COALESCE(runs,0) + 1, last_run = ? WHERE id = ?", (now(), r["id"]))
                fired += 1
        except Exception as e:
            app.logger.warning("automation %s failed: %s", r.get("id"), e)
    return fired


def process_time_triggers():
    """Evaluate the time-based triggers (idle deals, overdue tasks). Returns (records checked, actions run)."""
    checked = fired = 0
    cutoff = (date.today() - timedelta(days=14)).isoformat()
    for d in qall("SELECT * FROM deals WHERE stage NOT IN ('won','lost') AND COALESCE(deleted_at,'')='' "
                  "AND substr(updated_at,1,10) <= ?", (cutoff,)):
        checked += 1
        fired += run_automations("deal_idle", {"deal_id": d["id"], "owner_id": d["owner_id"],
                                               "contact_id": d["contact_id"], "stage": d["stage"],
                                               "recurring": True})
    for t in qall("SELECT * FROM tasks WHERE done = 0 AND due_date != '' AND due_date < ?", (today(),)):
        checked += 1
        fired += run_automations("task_overdue", {"task_id": t["id"], "owner_id": t["owner_id"],
                                                  "deal_id": t["deal_id"], "lead_id": t["lead_id"],
                                                  "contact_id": t["contact_id"], "priority": t["priority"],
                                                  "recurring": True})
    return checked, fired


# ---------------------------------------------------------------- webhooks
WEBHOOK_EVENTS = ["deal.won", "deal.lost", "lead.converted", "quote.accepted"]


@app.get("/api/webhooks")
@roles_required("admin")
def webhooks_list():
    return jsonify(qall("SELECT * FROM webhooks ORDER BY id DESC"))


@app.post("/api/webhooks")
@roles_required("admin")
def webhooks_create():
    d = request.get_json(silent=True) or {}
    url = (d.get("url") or "").strip()
    if not (url.startswith("http://") or url.startswith("https://")):
        raise ApiError("Webhook URL must start with http:// or https://")
    events = ",".join(e for e in (d.get("events") or []) if e in WEBHOOK_EVENTS)
    wid = ins("webhooks", url=url, events=events, active=1 if d.get("active", True) else 0, created_at=now())
    return jsonify(qone("SELECT * FROM webhooks WHERE id = ?", (wid,))), 201


@app.delete("/api/webhooks/<int:wid>")
@roles_required("admin")
def webhooks_delete(wid):
    run("DELETE FROM webhooks WHERE id = ?", (wid,))
    return jsonify({"ok": True})


def _deliver_webhooks(targets, event, body, sig):
    for h in targets:
        try:
            req = _urllib.Request(h["url"], data=body.encode(),
                                  headers={"Content-Type": "application/json",
                                           "X-Ledger-Signature": sig, "X-Ledger-Event": event})
            _urllib.urlopen(req, timeout=4).read()
        except Exception as e:
            app.logger.warning("webhook %s failed: %s", h["id"], e)


def fire_webhook(event, payload):
    """Queue delivery on a background thread. Hooks are read here, the network calls happen later,
    so a slow or unreachable endpoint never blocks the request or holds a database lock."""
    try:
        body = json_dumps({"event": event, "payload": payload, "ts": time.time()})
        sig = hmac.new(app.secret_key.encode(), body.encode(), hashlib.sha256).hexdigest()
        targets = []
        for h in qall("SELECT * FROM webhooks WHERE active = 1"):
            evs = [e.strip() for e in (h["events"] or "").split(",") if e.strip()]
            if not evs or event in evs:
                targets.append(h)
        if targets:
            threading.Thread(target=_deliver_webhooks, args=(targets, event, body, sig),
                             daemon=True, name="ledger-webhook").start()
    except Exception as e:
        app.logger.warning("fire_webhook failed: %s", e)


@app.after_request
def _fire_events(resp):
    """After a successful mutation, dispatch matching automations and webhooks."""
    try:
        if resp.status_code >= 400:
            return resp
        path, method = request.path, request.method
        data = resp.get_json(silent=True) or {}
        if method == "PUT" and path.startswith("/api/deals/"):
            stage = data.get("stage")
            if stage == "won":
                fire_webhook("deal.won", {"id": data.get("id"), "title": data.get("title"),
                                           "value": data.get("value"), "owner_id": data.get("owner_id")})
            elif stage == "lost":
                fire_webhook("deal.lost", {"id": data.get("id"), "title": data.get("title"),
                                            "lost_reason": data.get("lost_reason")})
        elif method == "POST" and path.endswith("/convert") and "/leads/" in path:
            fire_webhook("lead.converted", data)
        elif method == "PUT" and path.startswith("/api/quotes/"):
            if data.get("status") == "accepted":
                fire_webhook("quote.accepted", {"id": data.get("id"), "number": data.get("number")})
    except Exception as e:
        app.logger.warning("fire_events failed: %s", e)
    return resp


# ---------------------------------------------------------------- bulk operations
BULK_ENTITIES = {"leads", "contacts", "companies", "deals", "tasks"}


@app.post("/api/bulk/<name>")
@login_required
def bulk(name):
    if name not in BULK_ENTITIES:
        raise ApiError("Can't bulk-edit that entity.", 404)
    d = request.get_json(silent=True) or {}
    ids = d.get("ids") or []
    if not isinstance(ids, list) or not ids or len(ids) > 500:
        raise ApiError("Provide 1-500 record ids.")
    try:
        ids = [int(x) for x in ids]
    except (TypeError, ValueError):
        raise ApiError("Invalid ids.")
    op = d.get("op")
    if op not in ("delete", "update", "tag", "stage"):
        raise ApiError("Unknown bulk operation.")
    cfg = ENT[name]
    changed = 0
    for rid in ids:
        try:
            if cfg["owned"]:
                get_scoped(name, rid)
            if op == "delete":
                run(f"DELETE FROM {name} WHERE id = ?", (rid,))
            elif op == "update":
                sets = clean_payload(name, d.get("patch") or {}, partial=True)
                if not sets:
                    continue
                run(f"UPDATE {name} SET {', '.join(k + ' = ?' for k in sets)} WHERE id = ?",
                    [*sets.values(), rid])
            elif op == "tag":
                tag = (d.get("tag") or "").strip()
                if not tag:
                    raise ApiError("Tag is required.")
                cur = qone(f"SELECT tags FROM {name} WHERE id = ?", (rid,))
                if not cur:
                    continue
                tags = [t.strip() for t in (cur["tags"] or "").split(",") if t.strip()]
                if tag not in tags:
                    tags.append(tag)
                    run(f"UPDATE {name} SET tags = ? WHERE id = ?", (", ".join(tags), rid))
            elif op == "stage" and name == "deals":
                st = d.get("stage")
                if st not in STAGES:
                    raise ApiError("Unknown stage.")
                run("UPDATE deals SET stage = ?, probability = ?, updated_at = ?, closed_at = ? WHERE id = ?",
                    (st, STAGE_PROB[st], now(), today() if st in ("won", "lost") else "", rid))
            changed += 1
        except ApiError:
            continue
    return jsonify({"ok": True, "changed": changed})


# ---------------------------------------------------------------- saved filters
@app.get("/api/filters")
@login_required
def filters_list():
    return jsonify(qall("SELECT * FROM filters WHERE user_id = ? ORDER BY id DESC", (current_user()["id"],)))


@app.post("/api/filters")
@login_required
def filters_create():
    d = request.get_json(silent=True) or {}
    name, entity, qs = (d.get("name") or "").strip(), (d.get("entity") or "").strip(), (d.get("qs") or "").strip()
    if not name or not entity:
        raise ApiError("Name and entity are required.")
    if entity not in ("leads", "contacts", "companies", "deals", "tasks", "quotes"):
        raise ApiError("Unknown entity.")
    fid = ins("filters", user_id=current_user()["id"], name=name, entity=entity, qs=qs, created_at=now())
    return jsonify(qone("SELECT * FROM filters WHERE id = ?", (fid,))), 201


@app.delete("/api/filters/<int:fid>")
@login_required
def filters_delete(fid):
    f = qone("SELECT * FROM filters WHERE id = ?", (fid,))
    if not f or f["user_id"] != current_user()["id"]:
        raise ApiError("Filter not found.", 404)
    run("DELETE FROM filters WHERE id = ?", (fid,))
    return jsonify({"ok": True})


# ---------------------------------------------------------------- deal scoring
def deal_score(d):
    score = int(STAGE_PROB.get(d.get("stage", "new"), 10) * 0.4)
    v = float(d.get("value") or 0)
    score += 25 if v >= 1_000_000 else 20 if v >= 500_000 else 12 if v >= 100_000 else 6 if v > 0 else 0
    upd = d.get("updated_at") or d.get("created_at") or ""
    if upd:
        try:
            days = (date.today() - date.fromisoformat(upd[:10])).days
            score += 20 if days <= 3 else 14 if days <= 7 else 8 if days <= 14 else (-10 if days > 30 else 0)
        except Exception:
            pass
    ec = d.get("expected_close") or ""
    if ec:
        try:
            days = (date.fromisoformat(ec) - date.today()).days
            score += 15 if 0 <= days <= 14 else 8 if 14 < days <= 45 else 0
        except Exception:
            pass
    return max(0, min(100, score))


@app.get("/api/deals/<int:did>/score")
@login_required
def deal_score_get(did):
    get_scoped("deals", did)
    full = qone("SELECT * FROM deals WHERE id = ?", (did,))
    return jsonify({"score": deal_score(full), "deal_id": did})


# ---------------------------------------------------------------- soft delete
@app.delete("/api/deals/<int:did>/soft")
@login_required
def deals_soft_delete(did):
    get_scoped("deals", did)
    run("UPDATE deals SET deleted_at = ?, deleted_by = ? WHERE id = ?", (now(), current_user()["id"], did))
    return jsonify({"ok": True})


@app.post("/api/deals/<int:did>/restore")
@login_required
def deals_restore(did):
    get_scoped("deals", did)
    run("UPDATE deals SET deleted_at = '', deleted_by = NULL WHERE id = ?", (did,))
    return jsonify({"ok": True})


@app.get("/api/deals/trash")
@login_required
def deals_trash():
    return jsonify(qall("SELECT id, title, value, stage, owner_id, deleted_at, deleted_by "
                        "FROM deals WHERE deleted_at != '' ORDER BY deleted_at DESC LIMIT 100"))


# ---------------------------------------------------------------- jobs
@app.post("/api/jobs/run-now")
@roles_required("admin")
def jobs_run_now():
    checked, fired = process_time_triggers()
    return jsonify({"ok": True, "processed": checked, "actions": fired})


def _scheduler_tick():
    with app.test_request_context("/api/health"):
        try:
            process_time_triggers()
            db().commit()
        except Exception:
            if "db" in g:
                g.db.rollback()
            raise
        finally:
            conn = g.pop("db", None)
            if conn is not None:
                conn.close()


def _start_scheduler():
    """Background loop for time-based automations (idle deals, overdue tasks)."""
    def loop():
        time.sleep(60)
        while True:
            try:
                _scheduler_tick()
            except Exception as e:
                app.logger.warning("scheduler tick failed: %s", e)
            time.sleep(600)
    threading.Thread(target=loop, daemon=True, name="ledger-scheduler").start()


# ---------------------------------------------------------------- demo data
@app.post("/api/seed")
@roles_required("admin")
def seed_route():
    seed_demo(current_user()["id"])
    return jsonify({"ok": True})


def seed_demo(admin_id):
    rnd, t = random.Random(7), date.today()

    def d(off):
        return (t + timedelta(days=off)).isoformat()

    def dt(off):
        return f"{d(off)} {rnd.randint(9, 18):02d}:{rnd.randint(0, 59):02d}:00"

    team = []
    for name, email in [("Priya Sharma", "priya@example.com"), ("Arjun Verma", "arjun@example.com"),
                        ("Neha Kapoor", "neha@example.com")]:
        ex = qone("SELECT id FROM users WHERE email = ?", (email,))
        team.append(ex["id"] if ex else ins("users", name=name, email=email,
                                             password_hash=generate_password_hash(secrets.token_urlsafe(18)),
                                             role="rep"))
    owners = [admin_id] + team

    company_data = [
        ("Acme Traders", "Wholesale", "Mumbai", "51-200", "acmetraders.in", "key account"),
        ("Nirmaan Infra", "Construction", "Pune", "201-500", "nirmaaninfra.in", ""),
        ("BlueLeaf Foods", "Food & Beverage", "Bengaluru", "51-200", "blueleaf.foods", "key account"),
        ("Sutra Textiles", "Textiles", "Surat", "201-500", "sutratextiles.in", ""),
        ("Kiran Healthcare", "Healthcare", "Hyderabad", "51-200", "kiranhealth.in", ""),
        ("PixelCraft Studio", "Design", "Delhi", "11-50", "pixelcraft.studio", "partner"),
        ("Orbit Logistics", "Logistics", "Chennai", "501-1000", "orbitlogistics.in", ""),
        ("GreenGrid Energy", "Energy", "Ahmedabad", "51-200", "greengrid.energy", ""),
    ]
    cids = []
    for k, (n, i, c, s, w, tg) in enumerate(company_data):
        ex = qone("SELECT id FROM companies WHERE lower(name) = lower(?)", (n,))
        cids.append(ex["id"] if ex else ins("companies", name=n, industry=i, city=c, size=s,
                                            website="https://" + w, tags=tg,
                                            owner_id=owners[k % 4], created_at=dt(-120 + k * 9)))

    people = [
        ("Rohan Mehta", "Director", 0), ("Sunita Rao", "Accounts Head", 0),
        ("Vikram Joshi", "Project Director", 1), ("Meera Kulkarni", "Procurement Lead", 1),
        ("Aditya Nair", "COO", 2), ("Farah Khan", "IT Manager", 2),
        ("Harsh Patel", "Managing Director", 3), ("Pooja Shah", "Operations Manager", 3),
        ("Dr. Anil Reddy", "Medical Director", 4), ("Lakshmi Iyer", "Administrator", 4),
        ("Kabir Malhotra", "Founder", 5), ("Ishita Bansal", "Studio Manager", 5),
        ("Suresh Pillai", "Fleet Head", 6), ("Anjali Menon", "CFO", 6),
        ("Jignesh Desai", "CEO", 7), ("Rekha Trivedi", "Engineering Lead", 7),
    ]
    sources = ["Website", "Referral", "LinkedIn", "Trade show", "Cold call", "Ads"]
    pids = []
    for k, (n, role, ci) in enumerate(people):
        first = n.replace("Dr. ", "").split()[0].lower()
        em = f"{first}@{company_data[ci][4]}"
        ex = qone("SELECT id FROM contacts WHERE lower(name) = lower(?) AND lower(email) = lower(?)", (n, em))
        pids.append(ex["id"] if ex else ins("contacts", name=n, job_title=role, company_id=cids[ci],
                                            email=em, phone=f"+91 9{rnd.randint(100000000, 999999999)}",
                                            source=sources[k % 6],
                                            tags="decision maker" if k % 3 == 0 else "",
                                            owner_id=owners[ci % 4], created_at=dt(-110 + k * 5)))

    deals = [
        ("Warehouse ERP rollout", 0, 0, 450000, "negotiation", 12, 1, -40, ""),
        ("Annual support contract", 0, 1, 120000, "won", -20, 0, -70, ""),
        ("Site management app", 1, 2, 980000, "proposal", 25, 2, -25, ""),
        ("Tower B project tracking", 1, 3, 640000, "qualified", 40, 1, -10, ""),
        ("Cold chain monitoring", 2, 4, 380000, "new", 55, 3, -3, ""),
        ("POS integration", 2, 5, 210000, "won", -45, 2, -90, ""),
        ("Loom automation pilot", 3, 6, 520000, "negotiation", 8, 3, -35, ""),
        ("Dealer portal", 3, 7, 310000, "lost", -15, 1, -60, "Budget freeze"),
        ("Patient records system", 4, 8, 1250000, "proposal", 30, 0, -20, ""),
        ("Clinic scheduling add-on", 4, 9, 150000, "won", -8, 1, -45, ""),
        ("Brand site rebuild", 5, 10, 180000, "qualified", 18, 2, -12, ""),
        ("Design ops retainer", 5, 11, 90000, "won", -75, 3, -110, ""),
        ("Fleet tracking suite", 6, 12, 730000, "negotiation", 5, 0, -30, ""),
        ("Route optimisation module", 6, 13, 260000, "new", 45, 3, -2, ""),
        ("Solar monitoring dashboard", 7, 14, 410000, "won", -125, 2, -150, ""),
        ("Grid analytics phase 2", 7, 15, 860000, "proposal", 35, 1, -18, ""),
        ("Inventory sync", 0, 0, 175000, "lost", -30, 2, -80, "Chose competitor"),
        ("Mobile order app", 2, 4, 290000, "won", -100, 0, -130, ""),
        ("Compliance reporting", 4, 8, 340000, "won", -160, 3, -190, ""),
        ("Vendor onboarding portal", 1, 2, 270000, "lost", -55, 0, -95, "No decision"),
    ]
    did = []
    for title, ci, pi, val, stage, off, oi, cr, reason in deals:
        ex = qone("SELECT id FROM deals WHERE title = ?", (title,))
        did.append(ex["id"] if ex else ins("deals", title=title, contact_id=pids[pi], company_id=cids[ci],
                                           value=val, stage=stage, probability=STAGE_PROB[stage],
                                           expected_close=d(off), lost_reason=reason,
                                           closed_at=d(off) if stage in ("won", "lost") else "",
                                           owner_id=owners[oi], created_at=dt(cr),
                                           updated_at=dt(off if stage in ("won", "lost") else max(cr + 14, -20))))

    leads = [
        ("Rajesh Khanna", "Khanna Auto Parts", "Website", "new", 35, 200000),
        ("Divya Menon", "Menon Pharma", "Referral", "contacted", 55, 450000),
        ("Sandeep Gill", "Gill Agro", "Trade show", "qualified", 80, 600000),
        ("Tanya Arora", "Arora Interiors", "LinkedIn", "new", 25, 120000),
        ("Mohit Saxena", "Saxena Logistics", "Cold call", "contacted", 45, 300000),
        ("Nisha Pandey", "Pandey Retail", "Ads", "unqualified", 10, 80000),
        ("Karan Bhatia", "Bhatia Foods", "Website", "qualified", 70, 520000),
        ("Shreya Das", "Das Analytics", "LinkedIn", "new", 40, 250000),
        ("Imran Qureshi", "Qureshi Exports", "Referral", "contacted", 60, 700000),
        ("Pallavi Rane", "Rane Clinics", "Trade show", "new", 30, 190000),
        ("Gaurav Singhania", "Singhania Steel", "Cold call", "qualified", 75, 880000),
        ("Ritu Chawla", "Chawla Events", "Ads", "new", 20, 90000),
    ]
    lids = []
    for k, (n, c, s, st, sc, v) in enumerate(leads):
        ex = qone("SELECT id FROM leads WHERE lower(name) = lower(?) AND lower(company) = lower(?)", (n, c))
        lids.append(ex["id"] if ex else ins("leads", name=n, company=c, source=s, status=st, score=sc, value=v,
                                            email=f"{n.split()[0].lower()}@example.com",
                                            phone=f"+91 8{rnd.randint(100000000, 999999999)}",
                                            owner_id=owners[k % 4], created_at=dt(-rnd.randint(1, 28))))

    tasks = [
        ("Call Rohan about ERP pricing", -2, "high", 0, 0, None),
        ("Send revised proposal to Nirmaan", 0, "high", 2, 2, None),
        ("Demo for BlueLeaf IT team", 1, "medium", 5, 4, None),
        ("Follow up on Loom pilot feedback", 2, "medium", 6, 6, None),
        ("Prepare contract draft for Fleet tracking", 3, "high", 12, 12, None),
        ("Intro call with Sandeep Gill", 0, "medium", None, None, 2),
        ("Qualify Imran Qureshi's requirements", -1, "low", None, None, 8),
        ("Quarterly check-in with Kiran Healthcare", 7, "low", 8, 8, None),
        ("Share case study with PixelCraft", 4, "low", 10, 10, None),
        ("Renewal reminder: Acme support contract", 9, "medium", 1, None, None),
    ]
    for k, (title, off, pr, pi, di, li) in enumerate(tasks):
        ex = qone("SELECT id FROM tasks WHERE title = ?", (title,))
        if ex:
            continue
        ins("tasks", title=title, due_date=d(off), priority=pr,
            contact_id=pids[pi] if pi is not None else None,
            deal_id=did[di] if di is not None else None,
            lead_id=lids[li] if li is not None else None,
            owner_id=owners[k % 4], created_at=dt(-5))

    acts = [
        ("call", "Discovery call", "Walked through current warehouse process. Biggest pain: manual stock reconciliation.", 0, 0, -38),
        ("email", "Sent ERP proposal v1", "Shared scope, timeline and pricing for 3 modules.", 0, 0, -30),
        ("meeting", "On-site demo", "Demo to the operations team. Positive feedback on reporting.", 0, 0, -18),
        ("note", "Budget approved in principle", "Sunita confirmed budget is available this quarter.", 1, 0, -9),
        ("call", "Tender clarification", "Clarified technical queries on the site management app.", 2, 2, -20),
        ("meeting", "Stakeholder review", "Presented the proposal to the project board.", 2, 2, -6),
        ("email", "Pilot scope sent", "Sent pilot plan for two looms and the expected rollout.", 6, 6, -25),
        ("note", "Pilot running", "Pilot is live on the first loom, early numbers look good.", 6, 6, -4),
        ("call", "Contract discussion", "Legal is reviewing the draft. Expecting sign-off next week.", 12, 12, -3),
        ("meeting", "Kickoff workshop", "Kickoff with the clinic team to define data migration.", 8, 9, -40),
    ]
    for typ, subj, body, pi, di, off in acts:
        ex = qone("SELECT id FROM activities WHERE subject = ? AND deal_id = ?", (subj, did[di]))
        if ex:
            continue
        ins("activities", type=typ, subject=subj, body=body, user_id=owners[di % 4],
            contact_id=pids[pi], company_id=cids[people[pi][2]],
            deal_id=did[di], created_at=dt(off))
    ex = qone("SELECT id FROM activities WHERE subject = 'Interested in a quote' AND lead_id = ?", (lids[2],))
    if not ex:
        ins("activities", type="note", subject="Interested in a quote",
            body="Asked for pricing on the analytics package.",
            user_id=admin_id, lead_id=lids[2], created_at=dt(-3))

    prods = [("Implementation service", "SVC-IMP", 120000, 18, "Setup, configuration and go-live support"),
             ("Annual support (AMC)", "SVC-AMC", 60000, 18, "Priority support and updates for 12 months"),
             ("Training day", "SVC-TRN", 15000, 18, "On-site training for up to 15 people"),
             ("User license", "LIC-USR", 4800, 18, "Per user, per year"),
             ("Consulting hour", "SVC-CON", 2500, 18, "Process and workflow consulting"),
             ("Custom integration", "SVC-INT", 85000, 18, "API integration with your existing tools")]
    for n, s, p, tx, ds in prods:
        ex = qone("SELECT id FROM products WHERE sku = ?", (s,))
        if not ex:
            ins("products", name=n, sku=s, price=p, tax_percent=tx, description=ds)

    for k, (di, items, status, disc) in enumerate([(0, [(0, 2), (3, 25), (2, 1)], "sent", 5),
                                                   (8, [(0, 3), (1, 1), (2, 2)], "draft", 0)]):
        deal = qone("SELECT * FROM deals WHERE id = ?", (did[di],))
        if not deal:
            continue
        if qone("SELECT id FROM quotes WHERE deal_id = ?", (deal["id"],)):
            continue
        its = [{"description": prods[i][0], "qty": q, "price": prods[i][2], "tax_percent": prods[i][3]}
               for i, q in items]
        number = next_quote_number(t.year)
        qid = ins("quotes", number=number, deal_id=deal["id"], contact_id=deal["contact_id"],
                  company_id=deal["company_id"], status=status, issue_date=d(-7 - k),
                  valid_until=d(8 - k), discount=disc, notes="",
                  total=quote_totals(its, disc)["total"], owner_id=deal["owner_id"], created_at=dt(-7))
        for it in its:
            ins("quote_items", quote_id=qid, **it)

    for k, v in SETTING_DEFAULTS.items():
        run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))
    run("UPDATE settings SET value = '800000' WHERE key = 'monthly_target'")
    return True


# ---------------------------------------------------------------- pages
@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


init_db()
if os.environ.get("LEDGER_SCHEDULER", "1") == "1":
    _start_scheduler()

if __name__ == "__main__":
    # The Werkzeug debugger allows remote code execution and the reloader starts every thread twice,
    # so both stay off unless LEDGER_DEBUG=1 is set for local development.
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 5000)),
            debug=os.environ.get("LEDGER_DEBUG") == "1", use_reloader=False, threaded=True)