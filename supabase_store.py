import csv
import io
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

import db


class SupabaseError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def get_config() -> Tuple[str, str]:
    url = (os.environ.get("SUPABASE_URL") or "").strip().rstrip("/")
    key = (os.environ.get("SUPABASE_ANON_KEY") or os.environ.get("SUPABASE_PUBLISHABLE_KEY") or "").strip()
    return url, key


def is_enabled() -> bool:
    url, key = get_config()
    return bool(url and key)


def _http_json(
    method: str,
    full_url: str,
    headers: Dict[str, str],
    body: Optional[Any] = None,
) -> Any:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req_headers = {"Accept": "application/json", "User-Agent": "StrengthLab/1.0", **headers}
    req = urllib.request.Request(full_url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw.strip() else None
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            err_obj = json.loads(raw)
            msg = err_obj.get("msg") or err_obj.get("error_description") or err_obj.get("message") or err_obj.get("error") or raw
        except Exception:
            msg = raw or f"HTTP {e.code}"
        raise SupabaseError(str(msg), status=e.code)
    except urllib.error.URLError as e:
        raise SupabaseError(f"Network error contacting Supabase: {e.reason}", status=502)


# ==================== SUPABASE AUTH ====================
def auth_login(email: str, password: str) -> Dict[str, Any]:
    url, key = get_config()
    return _http_json(
        "POST",
        f"{url}/auth/v1/token?grant_type=password",
        {"apikey": key, "Content-Type": "application/json"},
        {"email": email, "password": password},
    )


def auth_refresh(refresh_token: str) -> Dict[str, Any]:
    url, key = get_config()
    return _http_json(
        "POST",
        f"{url}/auth/v1/token?grant_type=refresh_token",
        {"apikey": key, "Content-Type": "application/json"},
        {"refresh_token": refresh_token},
    )


def auth_get_user(access_token: str) -> Dict[str, Any]:
    url, key = get_config()
    return _http_json(
        "GET",
        f"{url}/auth/v1/user",
        {"apikey": key, "Authorization": f"Bearer {access_token}"},
    )


def auth_logout(access_token: str) -> None:
    url, key = get_config()
    try:
        _http_json(
            "POST",
            f"{url}/auth/v1/logout",
            {"apikey": key, "Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            {},
        )
    except SupabaseError:
        pass


# ==================== USER-SCOPED POSTREST STORE (RLS ENFORCED) ====================
class SupabaseUserStore:
    """All queries carry the authenticated user's JWT so Postgres RLS is enforced natively."""

    def __init__(self, access_token: str, user_id: str):
        self.url, self.key = get_config()
        self.access_token = access_token
        self.user_id = user_id

    def _rest(
        self,
        method: str,
        table: str,
        params: Optional[List[Tuple[str, str]]] = None,
        body: Optional[Any] = None,
        prefer: Optional[str] = None,
    ) -> Any:
        qs = urllib.parse.urlencode(params or [], safe=".,()")
        full_url = f"{self.url}/rest/v1/{table}" + (f"?{qs}" if qs else "")
        headers = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.access_token}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return _http_json(method, full_url, headers, body)

    def _fetch_enriched_sets(
        self,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        session_id: Optional[str] = None,
        exercise_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        s_params: List[Tuple[str, str]] = [("select", "*"), ("order", "date.asc,created_at.asc")]
        if start_date:
            s_params.append(("date", f"gte.{start_date}"))
        if end_date:
            s_params.append(("date", f"lte.{end_date}"))
        if session_id:
            s_params.append(("id", f"eq.{session_id}"))
        sessions = self._rest("GET", "sessions", s_params) or []
        if not sessions:
            return []
        sess_map = {s["id"]: s for s in sessions}

        sl_params: List[Tuple[str, str]] = [("select", "*"), ("order", "id.asc")]
        if session_id:
            sl_params.append(("session_id", f"eq.{session_id}"))
        elif start_date or end_date:
            ids = ",".join(s["id"] for s in sessions)
            sl_params.append(("session_id", f"in.({ids})"))
        if exercise_id:
            sl_params.append(("exercise_id", f"eq.{exercise_id}"))
        set_rows = self._rest("GET", "set_logs", sl_params) or []
        if not set_rows:
            return []

        ex_rows = self._rest("GET", "exercises", [("select", "*")]) or []
        ex_map = {e["id"]: e for e in ex_rows}

        enriched = []
        for sl in set_rows:
            s = sess_map.get(sl["session_id"])
            e = ex_map.get(sl["exercise_id"])
            if not s or not e:
                continue
            d = {
                "id": sl["id"],
                "session_id": sl["session_id"],
                "exercise_id": sl["exercise_id"],
                "set_num": sl["set_num"],
                "is_warmup": bool(sl["is_warmup"]),
                "weight_kg": float(sl["weight_kg"]),
                "input_unit": sl.get("input_unit") or "kg",
                "reps": int(sl["reps"]),
                "rir": float(sl["rir"]),
                "rest_min": float(sl["rest_min"]),
                "created_at": sl.get("created_at", ""),
                "date": str(s["date"]),
                "session_title": s.get("title") or "",
                "bodyweight_kg": float(s["bodyweight_kg"]),
                "daily_bmr_kcal": float(s["daily_bmr_kcal"]),
                "duration_min": float(s["duration_min"]),
                "start_time": s.get("start_time") or "",
                "end_time": s.get("end_time") or "",
                "exercise_name": e["name"],
                "type": e["type"],
                "modality": e["modality"],
                "displacement_m": float(e["displacement_m"]),
                "k_bodyweight": float(e["k_bodyweight"]),
                "efficiency_eta": float(e["efficiency_eta"]),
                "eccentric_factor": float(e["eccentric_factor"]),
            }
            d.update(db.compute_set_metrics(d))
            enriched.append(d)

        enriched.sort(key=lambda x: (x["date"], x["id"]))
        return enriched

    def get_dashboard(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> Dict[str, Any]:
        s_params: List[Tuple[str, str]] = [("select", "*"), ("order", "date.asc,created_at.asc")]
        if start_date:
            s_params.append(("date", f"gte.{start_date}"))
        if end_date:
            s_params.append(("date", f"lte.{end_date}"))
        sessions = self._rest("GET", "sessions", s_params) or []
        sets = self._fetch_enriched_sets(start_date=start_date, end_date=end_date)
        em_rows = self._rest("GET", "exercise_muscles", [("select", "exercise_id,muscle_group,isolated_muscle,role,volume_factor")]) or []

        em_map: Dict[str, List[Dict[str, Any]]] = {}
        for r in em_rows:
            em_map.setdefault(r["exercise_id"], []).append(r)

        total_kcal = sum(s["total_kcal"] for s in sets)
        active_kcal = sum(s["active_kcal"] for s in sets)
        rest_kcal = sum(s["rest_kcal"] for s in sets)
        epoc_kcal = sum(s["epoc_kcal"] for s in sets)
        volume_load = sum(s["volume_load_kg"] for s in sets)
        effective_sets = sum(s["effective_set"] for s in sets)
        eff_rirs = [s["rir"] for s in sets if s["effective_set"] == 1]
        avg_rir = (sum(eff_rirs) / len(eff_rirs)) if eff_rirs else None

        weeks_span = 1.0
        if start_date and end_date:
            try:
                days = max(1, (date.fromisoformat(end_date) - date.fromisoformat(start_date)).days + 1)
                weeks_span = max(1.0, days / 7.0)
            except ValueError:
                weeks_span = 1.0
        elif sessions:
            try:
                days = max(1, (date.fromisoformat(str(sessions[-1]["date"])) - date.fromisoformat(str(sessions[0]["date"]))).days + 1)
                weeks_span = max(1.0, days / 7.0)
            except ValueError:
                weeks_span = 1.0

        muscle_totals: Dict[str, float] = {m: 0.0 for _, m in db.ISOLATED_MUSCLES}
        muscle_ex_map: Dict[str, Dict[str, Dict[str, Any]]] = {m: {} for _, m in db.ISOLATED_MUSCLES}
        for s in sets:
            if s["effective_set"] == 1:
                for m in em_map.get(s["exercise_id"], []):
                    iso = m["isolated_muscle"]
                    if iso in muscle_totals:
                        vf = float(m["volume_factor"])
                        muscle_totals[iso] += vf
                        eid = s["exercise_id"]
                        if eid not in muscle_ex_map[iso]:
                            muscle_ex_map[iso][eid] = {
                                "exercise_id": eid,
                                "exercise_name": s["exercise_name"],
                                "role": m["role"],
                                "volume_factor": vf,
                                "raw_sets": 0,
                                "fractional_sets": 0.0,
                                "volume_kg": 0.0,
                                "max_e1rm": 0.0,
                            }
                        me = muscle_ex_map[iso][eid]
                        me["raw_sets"] += 1
                        me["fractional_sets"] = round(me["fractional_sets"] + vf, 2)
                        me["volume_kg"] = round(me["volume_kg"] + s["volume_load_kg"], 1)
                        if s["e1rm_kg"] > me["max_e1rm"]:
                            me["max_e1rm"] = s["e1rm_kg"]

        muscle_volume = []
        for group, iso in db.ISOLATED_MUSCLES:
            total_sets = round(muscle_totals[iso], 2)
            weekly_avg = round(total_sets / weeks_span, 2)
            ref = weekly_avg
            status = "No stimulus" if ref == 0 else ("Low (<10)" if ref < 10 else ("Optimal" if ref <= 20 else "High (>20)"))
            contrib = sorted(muscle_ex_map[iso].values(), key=lambda x: (x["fractional_sets"], x["volume_kg"]), reverse=True)
            muscle_volume.append(
                {
                    "muscle_group": group,
                    "isolated_muscle": iso,
                    "effective_sets": total_sets,
                    "weekly_sets": weekly_avg,
                    "status": status,
                    "exercises": contrib,
                }
            )

        group_totals: Dict[str, float] = {}
        for mv in muscle_volume:
            g = mv["muscle_group"]
            group_totals[g] = round(group_totals.get(g, 0.0) + mv["effective_sets"], 2)

        ex_perf: Dict[str, Dict[str, Any]] = {}
        for s in sets:
            eid = s["exercise_id"]
            if eid not in ex_perf:
                ex_perf[eid] = {
                    "exercise_id": eid,
                    "exercise_name": s["exercise_name"],
                    "type": s["type"],
                    "max_e1rm": 0.0,
                    "max_weight": 0.0,
                    "volume_kg": 0.0,
                    "total_kcal": 0.0,
                    "effective_sets": 0,
                    "total_sets": 0,
                }
            p = ex_perf[eid]
            if not s["is_warmup"] and s["e1rm_kg"] > p["max_e1rm"]:
                p["max_e1rm"] = s["e1rm_kg"]
            if not s["is_warmup"] and s["weight_kg"] > p["max_weight"]:
                p["max_weight"] = s["weight_kg"]
            p["volume_kg"] = round(p["volume_kg"] + s["volume_load_kg"], 2)
            p["total_kcal"] = round(p["total_kcal"] + s["total_kcal"], 2)
            p["effective_sets"] += s["effective_set"]
            p["total_sets"] += 1

        exercise_summary = sorted(ex_perf.values(), key=lambda x: (x["effective_sets"], x["volume_kg"]), reverse=True)

        sets_by_session: Dict[str, List[Dict[str, Any]]] = {}
        for s in sets:
            sets_by_session.setdefault(s["session_id"], []).append(s)

        session_series = []
        for sess in sessions:
            ssets = sets_by_session.get(sess["id"], [])
            session_series.append(
                {
                    "session_id": sess["id"],
                    "date": str(sess["date"]),
                    "title": sess.get("title") or sess["id"],
                    "bodyweight_kg": float(sess["bodyweight_kg"]),
                    "duration_min": float(sess["duration_min"]),
                    "total_kcal": round(sum(x["total_kcal"] for x in ssets), 1),
                    "active_kcal": round(sum(x["active_kcal"] for x in ssets), 1),
                    "rest_kcal": round(sum(x["rest_kcal"] for x in ssets), 1),
                    "epoc_kcal": round(sum(x["epoc_kcal"] for x in ssets), 1),
                    "volume_load_kg": round(sum(x["volume_load_kg"] for x in ssets), 1),
                    "effective_sets": sum(x["effective_set"] for x in ssets),
                }
            )

        weekly_map: Dict[str, Dict[str, Any]] = {}
        for ss in session_series:
            try:
                d = date.fromisoformat(ss["date"])
                wk = (d - timedelta(days=d.weekday())).isoformat()
            except ValueError:
                wk = ss["date"]
            if wk not in weekly_map:
                weekly_map[wk] = {"week_start": wk, "sessions": 0, "effective_sets": 0, "volume_load_kg": 0.0, "total_kcal": 0.0}
            w = weekly_map[wk]
            w["sessions"] += 1
            w["effective_sets"] += ss["effective_sets"]
            w["volume_load_kg"] = round(w["volume_load_kg"] + ss["volume_load_kg"], 1)
            w["total_kcal"] = round(w["total_kcal"] + ss["total_kcal"], 1)

        return {
            "period": {"start_date": start_date, "end_date": end_date, "weeks_span": round(weeks_span, 2)},
            "kpis": {
                "total_kcal": round(total_kcal, 1),
                "active_kcal": round(active_kcal, 1),
                "rest_kcal": round(rest_kcal, 1),
                "epoc_kcal": round(epoc_kcal, 1),
                "volume_load_kg": round(volume_load, 1),
                "effective_sets": effective_sets,
                "total_sets": len(sets),
                "avg_rir": round(avg_rir, 2) if avg_rir is not None else None,
                "sessions_count": len(sessions),
            },
            "muscle_volume": muscle_volume,
            "group_totals": group_totals,
            "exercise_summary": exercise_summary,
            "session_series": session_series,
            "weekly_series": [weekly_map[k] for k in sorted(weekly_map.keys())],
        }

    def get_exercise_progression(self, exercise_id: str) -> Dict[str, Any]:
        rows = self._rest("GET", "exercises", [("id", f"eq.{exercise_id}"), ("limit", "1")]) or []
        if not rows:
            return {"error": "Exercise not found"}
        sets = self._fetch_enriched_sets(exercise_id=exercise_id)
        by_session: Dict[str, Dict[str, Any]] = {}
        for s in sets:
            sid = s["session_id"]
            if sid not in by_session:
                by_session[sid] = {
                    "session_id": sid,
                    "date": s["date"],
                    "max_e1rm": 0.0,
                    "max_weight": 0.0,
                    "volume_load_kg": 0.0,
                    "effective_sets": 0,
                    "total_kcal": 0.0,
                    "sets": [],
                }
            b = by_session[sid]
            if not s["is_warmup"]:
                b["max_e1rm"] = max(b["max_e1rm"], s["e1rm_kg"])
                b["max_weight"] = max(b["max_weight"], s["weight_kg"])
            b["volume_load_kg"] = round(b["volume_load_kg"] + s["volume_load_kg"], 1)
            b["effective_sets"] += s["effective_set"]
            b["total_kcal"] = round(b["total_kcal"] + s["total_kcal"], 1)
            b["sets"].append({"set_num": s["set_num"], "weight_kg": s["weight_kg"], "reps": s["reps"], "rir": s["rir"], "is_warmup": s["is_warmup"], "e1rm_kg": s["e1rm_kg"]})
        return {"exercise": rows[0], "points": sorted(by_session.values(), key=lambda x: x["date"])}

    def get_sessions_list(self) -> List[Dict[str, Any]]:
        sessions = self._rest("GET", "sessions", [("select", "*"), ("order", "date.desc,created_at.desc")]) or []
        all_sets = self._fetch_enriched_sets()
        by_sess: Dict[str, List[Dict[str, Any]]] = {}
        for s in all_sets:
            by_sess.setdefault(s["session_id"], []).append(s)

        out = []
        for sess in sessions:
            ssets = by_sess.get(sess["id"], [])
            ex_names, seen = [], set()
            for x in ssets:
                if x["exercise_id"] not in seen:
                    seen.add(x["exercise_id"])
                    ex_names.append(x["exercise_name"])
            sess["date"] = str(sess["date"])
            sess["total_sets"] = len(ssets)
            sess["effective_sets"] = sum(x["effective_set"] for x in ssets)
            sess["volume_load_kg"] = round(sum(x["volume_load_kg"] for x in ssets), 1)
            sess["total_kcal"] = round(sum(x["total_kcal"] for x in ssets), 1)
            sess["exercise_names"] = ex_names
            out.append(sess)
        return out

    def get_session_detail(self, session_id: str) -> Optional[Dict[str, Any]]:
        rows = self._rest("GET", "sessions", [("id", f"eq.{session_id}"), ("limit", "1")]) or []
        if not rows:
            return None
        sess = rows[0]
        sess["date"] = str(sess["date"])
        sets = self._fetch_enriched_sets(session_id=session_id)
        sess["sets"] = sets
        sess["summary"] = {
            "total_sets": len(sets),
            "effective_sets": sum(x["effective_set"] for x in sets),
            "volume_load_kg": round(sum(x["volume_load_kg"] for x in sets), 1),
            "total_kcal": round(sum(x["total_kcal"] for x in sets), 1),
            "active_kcal": round(sum(x["active_kcal"] for x in sets), 1),
            "rest_kcal": round(sum(x["rest_kcal"] for x in sets), 1),
            "epoc_kcal": round(sum(x["epoc_kcal"] for x in sets), 1),
        }
        return sess

    def get_latest_defaults(self) -> Dict[str, Any]:
        rows = self._rest("GET", "sessions", [("select", "bodyweight_kg,daily_bmr_kcal"), ("order", "date.desc,created_at.desc"), ("limit", "1")]) or []
        if rows:
            return {"bodyweight_kg": float(rows[0]["bodyweight_kg"]), "daily_bmr_kcal": float(rows[0]["daily_bmr_kcal"])}
        return {"bodyweight_kg": 70.0, "daily_bmr_kcal": 1750.0}

    def create_session(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        sess_date = payload.get("date") or date.today().isoformat()
        title = (payload.get("title") or "").strip()
        defaults = self.get_latest_defaults()
        bw = float(payload.get("bodyweight_kg") or defaults["bodyweight_kg"])
        bmr = float(payload.get("daily_bmr_kcal") or defaults["daily_bmr_kcal"])
        start_time = (payload.get("start_time") or "").strip()
        end_time = (payload.get("end_time") or "").strip()
        auto_dur = db.compute_duration_from_times(start_time, end_time)
        dur = auto_dur if auto_dur is not None else float(payload.get("duration_min") or 60.0)
        notes = (payload.get("notes") or "").strip()

        existing = self._rest("GET", "sessions", [("select", "id")]) or []
        existing_ids = {r["id"] for r in existing}
        count = len(existing_ids) + 1
        sid = payload.get("id")
        if not sid:
            slug = "".join(c if c.isalnum() else "_" for c in (title.upper() or "WORKOUT"))[:18].strip("_")
            sid = f"S{count:02d}_{slug or 'WORKOUT'}"
            base_sid = sid
            suffix = 1
            while sid in existing_ids:
                suffix += 1
                sid = f"{base_sid}_{suffix}"

        self._rest(
            "POST",
            "sessions",
            body={
                "id": sid,
                "user_id": self.user_id,
                "date": sess_date,
                "title": title or sid,
                "bodyweight_kg": bw,
                "daily_bmr_kcal": bmr,
                "duration_min": dur,
                "start_time": start_time,
                "end_time": end_time,
                "notes": notes,
            },
            prefer="return=representation",
        )
        return self.get_session_detail(sid)  # type: ignore

    def update_session(self, session_id: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        rows = self._rest("GET", "sessions", [("id", f"eq.{session_id}"), ("limit", "1")]) or []
        if not rows:
            return None
        cur = rows[0]
        start_time = (payload.get("start_time", cur.get("start_time", "")) or "").strip()
        end_time = (payload.get("end_time", cur.get("end_time", "")) or "").strip()
        auto_dur = db.compute_duration_from_times(start_time, end_time)
        dur = auto_dur if (auto_dur is not None and ("start_time" in payload or "end_time" in payload)) else float(payload.get("duration_min", cur["duration_min"]))

        self._rest(
            "PATCH",
            "sessions",
            params=[("id", f"eq.{session_id}")],
            body={
                "date": payload.get("date", cur["date"]),
                "title": payload.get("title", cur["title"]),
                "bodyweight_kg": float(payload.get("bodyweight_kg", cur["bodyweight_kg"])),
                "daily_bmr_kcal": float(payload.get("daily_bmr_kcal", cur["daily_bmr_kcal"])),
                "duration_min": dur,
                "start_time": start_time,
                "end_time": end_time,
                "notes": payload.get("notes", cur["notes"]),
            },
            prefer="return=representation",
        )
        return self.get_session_detail(session_id)

    def delete_session(self, session_id: str) -> bool:
        self._rest("DELETE", "sessions", params=[("id", f"eq.{session_id}")])
        return True

    def add_set(self, session_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        exercise_id = payload["exercise_id"]
        is_warmup = bool(payload.get("is_warmup"))
        unit = payload.get("input_unit", "kg")
        raw_weight = float(payload.get("weight", payload.get("weight_kg", 0.0)))
        weight_kg = raw_weight * db.LB_TO_KG if unit == "lb" and "weight" in payload else float(payload.get("weight_kg", raw_weight))
        weight_kg = round(weight_kg, 2)
        reps = int(payload.get("reps", 10))
        rir = float(payload.get("rir", 2.0))
        rest_min = float(payload.get("rest_min", 2.0))

        existing = self._rest("GET", "set_logs", [("select", "set_num"), ("session_id", f"eq.{session_id}"), ("exercise_id", f"eq.{exercise_id}")]) or []
        next_num = max([int(r["set_num"]) for r in existing], default=0) + 1
        set_num = int(payload.get("set_num") or next_num)

        created = self._rest(
            "POST",
            "set_logs",
            body={
                "user_id": self.user_id,
                "session_id": session_id,
                "exercise_id": exercise_id,
                "set_num": set_num,
                "is_warmup": is_warmup,
                "weight_kg": weight_kg,
                "input_unit": unit,
                "reps": reps,
                "rir": rir,
                "rest_min": rest_min,
            },
            prefer="return=representation",
        )
        new_id = created[0]["id"] if created else None
        for s in self._fetch_enriched_sets(session_id=session_id):
            if s["id"] == new_id:
                return s
        return {}

    def update_set(self, set_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        rows = self._rest("GET", "set_logs", [("id", f"eq.{set_id}"), ("limit", "1")]) or []
        if not rows:
            return None
        cur = rows[0]
        unit = payload.get("input_unit", cur.get("input_unit") or "kg")
        if "weight" in payload:
            raw_w = float(payload["weight"])
            weight_kg = round(raw_w * db.LB_TO_KG if unit == "lb" else raw_w, 2)
        else:
            weight_kg = round(float(payload.get("weight_kg", cur["weight_kg"])), 2)

        self._rest(
            "PATCH",
            "set_logs",
            params=[("id", f"eq.{set_id}")],
            body={
                "set_num": int(payload.get("set_num", cur["set_num"])),
                "is_warmup": bool(payload.get("is_warmup", cur["is_warmup"])),
                "weight_kg": weight_kg,
                "input_unit": unit,
                "reps": int(payload.get("reps", cur["reps"])),
                "rir": float(payload.get("rir", cur["rir"])),
                "rest_min": float(payload.get("rest_min", cur["rest_min"])),
            },
            prefer="return=representation",
        )
        for s in self._fetch_enriched_sets(session_id=cur["session_id"]):
            if s["id"] == set_id:
                return s
        return None

    def delete_set(self, set_id: int) -> bool:
        self._rest("DELETE", "set_logs", params=[("id", f"eq.{set_id}")])
        return True

    def get_last_exercise_sets(self, exercise_id: str, exclude_session_id: Optional[str] = None) -> Dict[str, Any]:
        sets = self._fetch_enriched_sets(exercise_id=exercise_id)
        filtered = [s for s in sets if s["session_id"] != exclude_session_id] if exclude_session_id else sets
        if not filtered:
            return {"session": None, "sets": []}
        latest = max(filtered, key=lambda x: (x["date"], x["id"]))
        sid = latest["session_id"]
        same_sess = [s for s in filtered if s["session_id"] == sid]
        return {"session": {"id": sid, "date": latest["date"], "title": latest["session_title"]}, "sets": same_sess}

    def get_exercises(self) -> List[Dict[str, Any]]:
        ex_rows = self._rest("GET", "exercises", [("select", "*"), ("order", "name.asc")]) or []
        em_rows = self._rest("GET", "exercise_muscles", [("select", "exercise_id,muscle_group,isolated_muscle,role,volume_factor"), ("order", "volume_factor.desc")]) or []
        sl_rows = self._rest("GET", "set_logs", [("select", "exercise_id")]) or []

        em_map: Dict[str, List[Dict[str, Any]]] = {}
        for r in em_rows:
            em_map.setdefault(r["exercise_id"], []).append(r)

        counts: Dict[str, int] = {}
        for r in sl_rows:
            counts[r["exercise_id"]] = counts.get(r["exercise_id"], 0) + 1

        out = []
        for r in ex_rows:
            r["muscles"] = em_map.get(r["id"], [])
            r["sets_logged"] = counts.get(r["id"], 0)
            out.append(r)
        return out

    def upsert_exercise(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        name = payload["name"].strip()
        ex_id = (payload.get("id") or "").strip().upper()
        if not ex_id:
            ex_id = "_".join("".join(c if c.isalnum() or c == " " else "" for c in name.upper()).split())[:28]

        ex_type = payload.get("type", "Compound")
        modality = payload.get("modality", "Free Weight")
        disp = float(payload.get("displacement_m", 0.5 if ex_type == "Compound" else 0.35))
        k_bw = float(payload.get("k_bodyweight", 0.0))
        eta = float(payload.get("efficiency_eta", 0.21 if ex_type == "Compound" else 0.24))
        ecc = float(payload.get("eccentric_factor", 1.3))
        muscles = payload.get("muscles", [])

        self._rest(
            "POST",
            "exercises",
            params=[("on_conflict", "id")],
            body={
                "id": ex_id,
                "user_id": self.user_id,
                "name": name,
                "type": ex_type,
                "modality": modality,
                "displacement_m": disp,
                "k_bodyweight": k_bw,
                "efficiency_eta": eta,
                "eccentric_factor": ecc,
            },
            prefer="resolution=merge-duplicates,return=representation",
        )

        if muscles is not None:
            self._rest("DELETE", "exercise_muscles", params=[("exercise_id", f"eq.{ex_id}")])
            group_lookup = {iso: grp for grp, iso in db.ISOLATED_MUSCLES}
            rows_to_insert = []
            for m in muscles:
                iso = m["isolated_muscle"]
                vf = float(m.get("volume_factor", 1.0))
                if vf > 0:
                    rows_to_insert.append(
                        {
                            "user_id": self.user_id,
                            "exercise_id": ex_id,
                            "muscle_group": m.get("muscle_group") or group_lookup.get(iso, "Other"),
                            "isolated_muscle": iso,
                            "role": m.get("role", "Primary" if vf >= 0.7 else "Secondary"),
                            "volume_factor": vf,
                        }
                    )
            if rows_to_insert:
                self._rest("POST", "exercise_muscles", body=rows_to_insert, prefer="return=minimal")

        for ex in self.get_exercises():
            if ex["id"] == ex_id:
                return ex
        return {}

    def export_csv(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> str:
        sets = self._fetch_enriched_sets(start_date=start_date, end_date=end_date)
        buf = io.StringIO()
        fields = [
            "session_id", "date", "start_time", "end_time", "duration_min", "session_title",
            "bodyweight_kg", "daily_bmr_kcal",
            "exercise_id", "exercise_name", "type", "set_num", "is_warmup",
            "weight_kg", "reps", "rir", "rest_min", "volume_load_kg", "e1rm_kg",
            "active_kcal", "rest_kcal", "epoc_kcal", "total_kcal", "effective_set",
        ]
        writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        for s in sets:
            writer.writerow(s)
        return buf.getvalue()

    def export_json(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> Dict[str, Any]:
        s_params: List[Tuple[str, str]] = [("select", "*"), ("order", "date.asc")]
        if start_date:
            s_params.append(("date", f"gte.{start_date}"))
        if end_date:
            s_params.append(("date", f"lte.{end_date}"))
        return {
            "exported_at": datetime.now().isoformat(),
            "period": {"start_date": start_date, "end_date": end_date},
            "sessions": self._rest("GET", "sessions", s_params) or [],
            "exercises": self.get_exercises(),
            "set_logs": self._fetch_enriched_sets(start_date=start_date, end_date=end_date),
        }
