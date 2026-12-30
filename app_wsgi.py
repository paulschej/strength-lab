import http.cookies
import json
import mimetypes
import os
import sys
import time
import urllib.parse
from typing import Any, Callable, Dict, List, Optional, Tuple

import db
import migrate_excel
import recommender
import supabase_store

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")


def _load_dotenv() -> None:
    env_path = os.path.join(BASE_DIR, ".env")
    if not os.path.isfile(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


_load_dotenv()

if not supabase_store.is_enabled():
    db.init_db()
    try:
        migrate_excel.migrate(force=False)
    except FileNotFoundError:
        pass

# Simple in-memory login rate limiter (per IP: max 8 attempts / 5 min)
_LOGIN_ATTEMPTS: Dict[str, List[float]] = {}
MAX_LOGIN_ATTEMPTS = 8
LOGIN_WINDOW_SEC = 300


def _check_rate_limit(ip: str) -> bool:
    now = time.time()
    recent = [t for t in _LOGIN_ATTEMPTS.get(ip, []) if now - t < LOGIN_WINDOW_SEC]
    _LOGIN_ATTEMPTS[ip] = recent
    return len(recent) < MAX_LOGIN_ATTEMPTS


def _record_login_failure(ip: str) -> None:
    _LOGIN_ATTEMPTS.setdefault(ip, []).append(time.time())


def _is_https(environ: Dict[str, Any]) -> bool:
    return (
        environ.get("HTTP_X_FORWARDED_PROTO", "").lower() == "https"
        or environ.get("wsgi.url_scheme", "").lower() == "https"
    )


def _client_ip(environ: Dict[str, Any]) -> str:
    fwd = environ.get("HTTP_X_FORWARDED_FOR", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return environ.get("REMOTE_ADDR", "unknown")


def _security_headers(is_https: bool) -> List[Tuple[str, str]]:
    hdrs = [
        ("X-Content-Type-Options", "nosniff"),
        ("X-Frame-Options", "DENY"),
        ("Referrer-Policy", "strict-origin-when-cross-origin"),
        ("Permissions-Policy", "camera=(), microphone=(), geolocation=()"),
        (
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; "
            "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
        ),
    ]
    if is_https:
        hdrs.append(("Strict-Transport-Security", "max-age=31536000; includeSubDomains"))
    return hdrs


def _cookie_header(name: str, value: str, max_age: int, secure: bool) -> Tuple[str, str]:
    parts = [f"{name}={value}", "Path=/", "HttpOnly", "SameSite=Lax", f"Max-Age={max_age}"]
    if secure:
        parts.append("Secure")
    return ("Set-Cookie", "; ".join(parts))


def _parse_cookies(environ: Dict[str, Any]) -> Dict[str, str]:
    raw = environ.get("HTTP_COOKIE", "")
    jar = http.cookies.SimpleCookie()
    try:
        jar.load(raw)
    except Exception:
        return {}
    return {k: v.value for k, v in jar.items()}


def _read_json(environ: Dict[str, Any]) -> Dict[str, Any]:
    try:
        length = int(environ.get("CONTENT_LENGTH") or "0")
    except ValueError:
        length = 0
    if length <= 0:
        return {}
    if length > 1_048_576:
        raise ValueError("Payload too large")
    raw = environ["wsgi.input"].read(length)
    return json.loads(raw.decode("utf-8")) if raw else {}


def _resolve_supabase_session(
    environ: Dict[str, Any], secure: bool
) -> Tuple[Optional[supabase_store.SupabaseUserStore], Optional[Dict[str, Any]], List[Tuple[str, str]]]:
    cookies = _parse_cookies(environ)
    at = cookies.get("sl_at", "")
    rt = cookies.get("sl_rt", "")
    extra_cookies: List[Tuple[str, str]] = []

    if at:
        try:
            user = supabase_store.auth_get_user(at)
            if user and user.get("id"):
                return supabase_store.SupabaseUserStore(at, user["id"]), user, extra_cookies
        except supabase_store.SupabaseError:
            pass

    if rt:
        try:
            refreshed = supabase_store.auth_refresh(rt)
            new_at = refreshed.get("access_token", "")
            new_rt = refreshed.get("refresh_token", rt)
            user = refreshed.get("user") or supabase_store.auth_get_user(new_at)
            if new_at and user and user.get("id"):
                extra_cookies.append(_cookie_header("sl_at", new_at, 3600, secure))
                extra_cookies.append(_cookie_header("sl_rt", new_rt, 60 * 60 * 24 * 30, secure))
                return supabase_store.SupabaseUserStore(new_at, user["id"]), user, extra_cookies
        except supabase_store.SupabaseError:
            pass

    return None, None, extra_cookies


def _respond(
    start_response: Callable,
    status: str,
    body: bytes,
    content_type: str,
    is_https: bool,
    extra_headers: Optional[List[Tuple[str, str]]] = None,
) -> List[bytes]:
    headers = [
        ("Content-Type", content_type),
        ("Content-Length", str(len(body))),
        *_security_headers(is_https),
    ]
    if extra_headers:
        headers.extend(extra_headers)
    start_response(status, headers)
    return [body]


def _respond_json(
    start_response: Callable,
    data: Any,
    status: str = "200 OK",
    is_https: bool = False,
    extra_headers: Optional[List[Tuple[str, str]]] = None,
) -> List[bytes]:
    body = json.dumps(data, ensure_ascii=False).encode("utf-8")
    hdrs = [("Cache-Control", "no-store"), *(extra_headers or [])]
    return _respond(start_response, status, body, "application/json; charset=utf-8", is_https, hdrs)


def _serve_static(path: str, start_response: Callable, is_https: bool) -> List[bytes]:
    rel = path.lstrip("/") or "index.html"
    safe_path = os.path.normpath(os.path.join(STATIC_DIR, rel))
    if not safe_path.startswith(STATIC_DIR) or not os.path.isfile(safe_path):
        safe_path = os.path.join(STATIC_DIR, "index.html")
    ctype, _ = mimetypes.guess_type(safe_path)
    if not ctype:
        ctype = "application/octet-stream"
    if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
        ctype += "; charset=utf-8"
    with open(safe_path, "rb") as f:
        data = f.read()
    cache = "no-cache" if safe_path.endswith(".html") else "public, max-age=300"
    return _respond(start_response, "200 OK", data, ctype, is_https, [("Cache-Control", cache)])


def application(environ: Dict[str, Any], start_response: Callable) -> List[bytes]:
    method = environ.get("REQUEST_METHOD", "GET").upper()
    path = environ.get("PATH_INFO", "/")
    qs = urllib.parse.parse_qs(environ.get("QUERY_STRING", ""))
    is_https = _is_https(environ)
    cloud_mode = supabase_store.is_enabled()

    try:
        # Static assets & SPA shell
        if not path.startswith("/api/"):
            if method != "GET":
                return _respond_json(start_response, {"error": "Method not allowed"}, "405 Method Not Allowed", is_https)
            return _serve_static(path, start_response, is_https)

        # Public health check
        if path == "/api/health" and method == "GET":
            return _respond_json(start_response, {"ok": True, "mode": "supabase" if cloud_mode else "local"}, "200 OK", is_https)

        # Auth endpoints
        if path == "/api/auth/status" and method == "GET":
            if not cloud_mode:
                return _respond_json(start_response, {"mode": "local", "authenticated": True, "user": None}, "200 OK", is_https)
            store, user, cookies = _resolve_supabase_session(environ, is_https)
            return _respond_json(
                start_response,
                {
                    "mode": "supabase",
                    "authenticated": bool(store),
                    "user": {"id": user["id"], "email": user.get("email", "")} if user else None,
                },
                "200 OK",
                is_https,
                cookies,
            )

        if path == "/api/auth/login" and method == "POST":
            if not cloud_mode:
                return _respond_json(start_response, {"authenticated": True, "mode": "local"}, "200 OK", is_https)
            ip = _client_ip(environ)
            if not _check_rate_limit(ip):
                return _respond_json(
                    start_response,
                    {"error": "Too many login attempts. Please wait 5 minutes."},
                    "429 Too Many Requests",
                    is_https,
                )
            body = _read_json(environ)
            email = (body.get("email") or "").strip()
            password = body.get("password") or ""
            if not email or not password:
                return _respond_json(start_response, {"error": "Email and password are required"}, "400 Bad Request", is_https)
            try:
                auth_data = supabase_store.auth_login(email, password)
            except supabase_store.SupabaseError as e:
                sys.stderr.write(f"[auth_login_error] status={e.status} detail={e}\n")
                sys.stderr.flush()
                _record_login_failure(ip)
                return _respond_json(start_response, {"error": "Invalid email or password"}, "401 Unauthorized", is_https)

            at = auth_data.get("access_token", "")
            rt = auth_data.get("refresh_token", "")
            user = auth_data.get("user") or {}
            cookies = [
                _cookie_header("sl_at", at, 3600, is_https),
                _cookie_header("sl_rt", rt, 60 * 60 * 24 * 30, is_https),
            ]
            return _respond_json(
                start_response,
                {"authenticated": True, "user": {"id": user.get("id", ""), "email": user.get("email", email)}},
                "200 OK",
                is_https,
                cookies,
            )

        if path == "/api/auth/logout" and method == "POST":
            if cloud_mode:
                cookies_in = _parse_cookies(environ)
                if cookies_in.get("sl_at"):
                    supabase_store.auth_logout(cookies_in["sl_at"])
            clear_cookies = [
                _cookie_header("sl_at", "", 0, is_https),
                _cookie_header("sl_rt", "", 0, is_https),
            ]
            return _respond_json(start_response, {"ok": True}, "200 OK", is_https, clear_cookies)

        # Protected API routes: pick storage backend
        extra_cookies: List[Tuple[str, str]] = []
        if cloud_mode:
            store, _user, extra_cookies = _resolve_supabase_session(environ, is_https)
            if not store:
                return _respond_json(start_response, {"error": "Authentication required"}, "401 Unauthorized", is_https)
        else:
            store = db

        # ==================== GET ROUTES ====================
        if method == "GET":
            if path == "/api/meta":
                return _respond_json(
                    start_response,
                    {
                        "muscles": [{"muscle_group": g, "isolated_muscle": m} for g, m in db.ISOLATED_MUSCLES],
                        "defaults": store.get_latest_defaults(),
                    },
                    "200 OK",
                    is_https,
                    extra_cookies,
                )
            if path == "/api/dashboard":
                start = qs.get("start", [None])[0] or None
                end = qs.get("end", [None])[0] or None
                return _respond_json(start_response, store.get_dashboard(start_date=start, end_date=end), "200 OK", is_https, extra_cookies)
            if path == "/api/recommend":
                focus = qs.get("focus", ["auto"])[0] or "auto"
                count = int(qs.get("count", ["5"])[0] or "5")
                ref_date = qs.get("date", [None])[0] or None
                rec = recommender.generate_recommendation(store, focus=focus, count=count, reference_date=ref_date)
                return _respond_json(start_response, rec, "200 OK", is_https, extra_cookies)
            if path == "/api/sessions":
                return _respond_json(start_response, store.get_sessions_list(), "200 OK", is_https, extra_cookies)
            if path.startswith("/api/sessions/"):
                sid = urllib.parse.unquote(path[len("/api/sessions/"):]).strip("/")
                detail = store.get_session_detail(sid)
                if not detail:
                    return _respond_json(start_response, {"error": "Session not found"}, "404 Not Found", is_https, extra_cookies)
                return _respond_json(start_response, detail, "200 OK", is_https, extra_cookies)
            if path == "/api/exercises":
                return _respond_json(start_response, store.get_exercises(), "200 OK", is_https, extra_cookies)
            if path.startswith("/api/exercises/") and path.endswith("/progression"):
                eid = urllib.parse.unquote(path[len("/api/exercises/"):-len("/progression")]).strip("/")
                return _respond_json(start_response, store.get_exercise_progression(eid), "200 OK", is_https, extra_cookies)
            if path.startswith("/api/exercises/") and path.endswith("/last"):
                eid = urllib.parse.unquote(path[len("/api/exercises/"):-len("/last")]).strip("/")
                exclude = qs.get("exclude_session", [None])[0]
                return _respond_json(start_response, store.get_last_exercise_sets(eid, exclude_session_id=exclude), "200 OK", is_https, extra_cookies)
            if path == "/api/export/csv":
                start = qs.get("start", [None])[0] or None
                end = qs.get("end", [None])[0] or None
                suffix = f"_{start or 'start'}_to_{end or 'now'}" if (start or end) else "_all"
                safe_suffix = "".join(c for c in suffix if c.isalnum() or c in ("_", "-"))
                csv_bytes = store.export_csv(start_date=start, end_date=end).encode("utf-8")
                hdrs = [("Content-Disposition", f'attachment; filename="training_export{safe_suffix}.csv"'), *extra_cookies]
                return _respond(start_response, "200 OK", csv_bytes, "text/csv; charset=utf-8", is_https, hdrs)
            if path == "/api/export/json":
                start = qs.get("start", [None])[0] or None
                end = qs.get("end", [None])[0] or None
                suffix = f"_{start or 'start'}_to_{end or 'now'}" if (start or end) else "_all"
                safe_suffix = "".join(c for c in suffix if c.isalnum() or c in ("_", "-"))
                json_bytes = json.dumps(store.export_json(start_date=start, end_date=end), ensure_ascii=False, indent=2).encode("utf-8")
                hdrs = [("Content-Disposition", f'attachment; filename="training_export{safe_suffix}.json"'), *extra_cookies]
                return _respond(start_response, "200 OK", json_bytes, "application/json; charset=utf-8", is_https, hdrs)

        # ==================== POST ROUTES ====================
        if method == "POST":
            body = _read_json(environ)
            if path == "/api/sessions":
                return _respond_json(start_response, store.create_session(body), "201 Created", is_https, extra_cookies)
            if path.startswith("/api/sessions/") and path.endswith("/sets"):
                sid = urllib.parse.unquote(path[len("/api/sessions/"):-len("/sets")]).strip("/")
                return _respond_json(start_response, store.add_set(sid, body), "201 Created", is_https, extra_cookies)
            if path == "/api/exercises":
                return _respond_json(start_response, store.upsert_exercise(body), "201 Created", is_https, extra_cookies)

        # ==================== PUT ROUTES ====================
        if method == "PUT":
            body = _read_json(environ)
            if path.startswith("/api/sessions/"):
                sid = urllib.parse.unquote(path[len("/api/sessions/"):]).strip("/")
                res = store.update_session(sid, body)
                return _respond_json(start_response, res if res else {"error": "Not found"}, "200 OK" if res else "404 Not Found", is_https, extra_cookies)
            if path.startswith("/api/sets/"):
                set_id = int(path[len("/api/sets/"):].strip("/"))
                res = store.update_set(set_id, body)
                return _respond_json(start_response, res if res else {"error": "Not found"}, "200 OK" if res else "404 Not Found", is_https, extra_cookies)
            if path.startswith("/api/exercises/"):
                eid = urllib.parse.unquote(path[len("/api/exercises/"):]).strip("/")
                body["id"] = eid
                return _respond_json(start_response, store.upsert_exercise(body), "200 OK", is_https, extra_cookies)

        # ==================== DELETE ROUTES ====================
        if method == "DELETE":
            if path.startswith("/api/sessions/"):
                sid = urllib.parse.unquote(path[len("/api/sessions/"):]).strip("/")
                ok = store.delete_session(sid)
                return _respond_json(start_response, {"deleted": ok}, "200 OK" if ok else "404 Not Found", is_https, extra_cookies)
            if path.startswith("/api/sets/"):
                set_id = int(path[len("/api/sets/"):].strip("/"))
                ok = store.delete_set(set_id)
                return _respond_json(start_response, {"deleted": ok}, "200 OK" if ok else "404 Not Found", is_https, extra_cookies)

        return _respond_json(start_response, {"error": "Not found"}, "404 Not Found", is_https, extra_cookies)

    except supabase_store.SupabaseError as e:
        code_map = {400: "400 Bad Request", 401: "401 Unauthorized", 403: "403 Forbidden", 404: "404 Not Found", 502: "502 Bad Gateway"}
        return _respond_json(start_response, {"error": str(e)}, code_map.get(e.status, "500 Internal Server Error"), is_https)
    except Exception as e:
        return _respond_json(start_response, {"error": str(e)}, "500 Internal Server Error", is_https)
