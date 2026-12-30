import csv
import io
import json
import os
import sqlite3
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "training.db")

ISOLATED_MUSCLES: List[Tuple[str, str]] = [
    ("Legs", "Quads"),
    ("Legs", "Hamstrings"),
    ("Legs", "Glutes"),
    ("Legs", "Adductors"),
    ("Legs", "Calves"),
    ("Chest", "Upper Chest"),
    ("Chest", "Mid/Lower Chest"),
    ("Back", "Lats"),
    ("Back", "Upper Back / Traps"),
    ("Back", "Lower Back / Erectors"),
    ("Shoulders", "Front Delts"),
    ("Shoulders", "Side Delts"),
    ("Shoulders", "Rear Delts"),
    ("Arms", "Biceps"),
    ("Arms", "Triceps"),
    ("Arms", "Forearms / Brachialis"),
    ("Core", "Abs / Core"),
]

LB_TO_KG = 0.45359237


def get_conn() -> sqlite3.Connection:
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                title TEXT NOT NULL DEFAULT '',
                bodyweight_kg REAL NOT NULL DEFAULT 70.0,
                daily_bmr_kcal REAL NOT NULL DEFAULT 1750.0,
                duration_min REAL NOT NULL DEFAULT 60.0,
                start_time TEXT NOT NULL DEFAULT '',
                end_time TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS exercises (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                type TEXT NOT NULL CHECK (type IN ('Compound', 'Isolation')),
                modality TEXT NOT NULL CHECK (modality IN ('Free Weight', 'Machine', 'Cable', 'Bodyweight')),
                displacement_m REAL NOT NULL DEFAULT 0.45,
                k_bodyweight REAL NOT NULL DEFAULT 0.0,
                efficiency_eta REAL NOT NULL DEFAULT 0.22,
                eccentric_factor REAL NOT NULL DEFAULT 1.3
            );

            CREATE TABLE IF NOT EXISTS exercise_muscles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                exercise_id TEXT NOT NULL,
                muscle_group TEXT NOT NULL,
                isolated_muscle TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('Primary', 'Secondary')),
                volume_factor REAL NOT NULL DEFAULT 1.0,
                FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE CASCADE,
                UNIQUE (exercise_id, isolated_muscle)
            );

            CREATE TABLE IF NOT EXISTS set_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                exercise_id TEXT NOT NULL,
                set_num INTEGER NOT NULL DEFAULT 1,
                is_warmup INTEGER NOT NULL DEFAULT 0,
                weight_kg REAL NOT NULL DEFAULT 0.0,
                input_unit TEXT NOT NULL DEFAULT 'kg',
                reps INTEGER NOT NULL DEFAULT 0,
                rir REAL NOT NULL DEFAULT 2.0,
                rest_min REAL NOT NULL DEFAULT 2.0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
                FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE RESTRICT
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_date ON sessions(date);
            CREATE INDEX IF NOT EXISTS idx_set_logs_session ON set_logs(session_id);
            CREATE INDEX IF NOT EXISTS idx_set_logs_exercise ON set_logs(exercise_id);
            CREATE INDEX IF NOT EXISTS idx_em_exercise ON exercise_muscles(exercise_id);
            """
        )
        # Safe schema migration for existing DBs
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(sessions)").fetchall()}
        if "start_time" not in cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN start_time TEXT NOT NULL DEFAULT ''")
        if "end_time" not in cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN end_time TEXT NOT NULL DEFAULT ''")


def compute_duration_from_times(start_time: str, end_time: str) -> Optional[float]:
    if not start_time or not end_time:
        return None
    try:
        sh, sm = [int(x) for x in start_time.strip().split(":")[:2]]
        eh, em = [int(x) for x in end_time.strip().split(":")[:2]]
        start_m = sh * 60 + sm
        end_m = eh * 60 + em
        diff = end_m - start_m
        if diff < 0:
            diff += 24 * 60
        return float(diff) if diff > 0 else None
    except Exception:
        return None


def compute_set_metrics(row: Dict[str, Any]) -> Dict[str, Any]:
    weight_kg = float(row["weight_kg"] or 0.0)
    reps = int(row["reps"] or 0)
    rir = float(row["rir"] if row["rir"] is not None else 2.0)
    rest_min = float(row["rest_min"] or 0.0)
    is_warmup = bool(row["is_warmup"])

    bw_kg = float(row["bodyweight_kg"] or 70.0)
    daily_bmr = float(row["daily_bmr_kcal"] or 1750.0)
    bmr_per_min = daily_bmr / 1440.0

    ex_type = row["type"]
    disp_m = float(row["displacement_m"] or 0.45)
    k_bw = float(row["k_bodyweight"] or 0.0)
    eta = float(row["efficiency_eta"] or 0.22)
    ecc = float(row["eccentric_factor"] or 1.3)

    volume_load_kg = weight_kg * reps
    e1rm_kg = (weight_kg * (1.0 + reps / 30.0)) if reps > 0 else 0.0
    effective_set = 1 if (not is_warmup and rir <= 3.0) else 0

    # Physics-based active mechanical work -> metabolic kcal
    active_kcal = (
        (reps * (weight_kg + k_bw * bw_kg) * 9.81 * disp_m * ecc)
        / (4184.0 * eta)
        if eta > 0
        else 0.0
    )
    rest_mult = 2.2 if ex_type == "Compound" else 1.5
    rest_kcal = rest_min * bmr_per_min * rest_mult

    if ex_type == "Compound":
        epoc_rate = 0.11 if rir <= 2.0 else 0.08
    else:
        epoc_rate = 0.06
    epoc_kcal = active_kcal * epoc_rate
    total_kcal = active_kcal + rest_kcal + epoc_kcal

    return {
        "volume_load_kg": round(volume_load_kg, 2),
        "e1rm_kg": round(e1rm_kg, 2),
        "active_kcal": round(active_kcal, 2),
        "rest_kcal": round(rest_kcal, 2),
        "epoc_kcal": round(epoc_kcal, 2),
        "total_kcal": round(total_kcal, 2),
        "effective_set": effective_set,
    }


def _fetch_enriched_sets(
    conn: sqlite3.Connection,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    session_id: Optional[str] = None,
    exercise_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    clauses = []
    params: List[Any] = []
    if start_date:
        clauses.append("s.date >= ?")
        params.append(start_date)
    if end_date:
        clauses.append("s.date <= ?")
        params.append(end_date)
    if session_id:
        clauses.append("sl.session_id = ?")
        params.append(session_id)
    if exercise_id:
        clauses.append("sl.exercise_id = ?")
        params.append(exercise_id)

    where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    sql = f"""
        SELECT
            sl.id, sl.session_id, sl.exercise_id, sl.set_num, sl.is_warmup,
            sl.weight_kg, sl.input_unit, sl.reps, sl.rir, sl.rest_min, sl.created_at,
            s.date, s.title AS session_title, s.bodyweight_kg, s.daily_bmr_kcal, s.duration_min, s.start_time, s.end_time,
            e.name AS exercise_name, e.type, e.modality,
            e.displacement_m, e.k_bodyweight, e.efficiency_eta, e.eccentric_factor
        FROM set_logs sl
        JOIN sessions s ON s.id = sl.session_id
        JOIN exercises e ON e.id = sl.exercise_id
        {where_sql}
        ORDER BY s.date ASC, sl.id ASC
    """
    rows = conn.execute(sql, params).fetchall()
    result = []
    for r in rows:
        d = dict(r)
        d.update(compute_set_metrics(d))
        d["is_warmup"] = bool(d["is_warmup"])
        result.append(d)
    return result


def get_dashboard(start_date: Optional[str] = None, end_date: Optional[str] = None) -> Dict[str, Any]:
    with get_conn() as conn:
        sets = _fetch_enriched_sets(conn, start_date=start_date, end_date=end_date)

        # Sessions in range
        s_clauses = []
        s_params: List[Any] = []
        if start_date:
            s_clauses.append("date >= ?")
            s_params.append(start_date)
        if end_date:
            s_clauses.append("date <= ?")
            s_params.append(end_date)
        s_where = ("WHERE " + " AND ".join(s_clauses)) if s_clauses else ""
        sessions = [
            dict(r)
            for r in conn.execute(
                f"SELECT * FROM sessions {s_where} ORDER BY date ASC, created_at ASC",
                s_params,
            ).fetchall()
        ]

        # Muscle mapping lookup
        em_rows = conn.execute(
            "SELECT exercise_id, muscle_group, isolated_muscle, role, volume_factor FROM exercise_muscles"
        ).fetchall()
        em_map: Dict[str, List[Dict[str, Any]]] = {}
        for r in em_rows:
            em_map.setdefault(r["exercise_id"], []).append(dict(r))

        # KPI totals
        total_kcal = sum(s["total_kcal"] for s in sets)
        active_kcal = sum(s["active_kcal"] for s in sets)
        rest_kcal = sum(s["rest_kcal"] for s in sets)
        epoc_kcal = sum(s["epoc_kcal"] for s in sets)
        volume_load = sum(s["volume_load_kg"] for s in sets)
        effective_sets = sum(s["effective_set"] for s in sets)
        eff_rirs = [s["rir"] for s in sets if s["effective_set"] == 1]
        avg_rir = (sum(eff_rirs) / len(eff_rirs)) if eff_rirs else None

        # Weeks span for weekly normalization
        weeks_span = 1.0
        if start_date and end_date:
            try:
                d1 = date.fromisoformat(start_date)
                d2 = date.fromisoformat(end_date)
                days = max(1, (d2 - d1).days + 1)
                weeks_span = max(1.0, days / 7.0)
            except ValueError:
                weeks_span = 1.0
        elif sessions:
            try:
                d1 = date.fromisoformat(sessions[0]["date"])
                d2 = date.fromisoformat(sessions[-1]["date"])
                days = max(1, (d2 - d1).days + 1)
                weeks_span = max(1.0, days / 7.0)
            except ValueError:
                weeks_span = 1.0

        # Fractional volume & contributing exercises by isolated muscle
        muscle_totals: Dict[str, float] = {m: 0.0 for _, m in ISOLATED_MUSCLES}
        muscle_ex_map: Dict[str, Dict[str, Dict[str, Any]]] = {m: {} for _, m in ISOLATED_MUSCLES}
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
        for group, iso in ISOLATED_MUSCLES:
            total_sets = round(muscle_totals[iso], 2)
            weekly_avg = round(total_sets / weeks_span, 2)
            ref = weekly_avg
            if ref == 0:
                status = "No stimulus"
            elif ref < 10:
                status = "Low (<10)"
            elif ref <= 20:
                status = "Optimal"
            else:
                status = "High (>20)"
            contrib = sorted(
                muscle_ex_map[iso].values(),
                key=lambda x: (x["fractional_sets"], x["volume_kg"]),
                reverse=True,
            )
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

        # Group totals
        group_totals: Dict[str, float] = {}
        for mv in muscle_volume:
            g = mv["muscle_group"]
            group_totals[g] = round(group_totals.get(g, 0.0) + mv["effective_sets"], 2)

        # Per-exercise performance summary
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

        exercise_summary = sorted(
            ex_perf.values(), key=lambda x: (x["effective_sets"], x["volume_kg"]), reverse=True
        )

        # Session time series (for charts: kcal, volume, bodyweight, effective sets)
        sets_by_session: Dict[str, List[Dict[str, Any]]] = {}
        for s in sets:
            sets_by_session.setdefault(s["session_id"], []).append(s)

        session_series = []
        for sess in sessions:
            ssets = sets_by_session.get(sess["id"], [])
            session_series.append(
                {
                    "session_id": sess["id"],
                    "date": sess["date"],
                    "title": sess["title"] or sess["id"],
                    "bodyweight_kg": sess["bodyweight_kg"],
                    "duration_min": sess["duration_min"],
                    "total_kcal": round(sum(x["total_kcal"] for x in ssets), 1),
                    "active_kcal": round(sum(x["active_kcal"] for x in ssets), 1),
                    "rest_kcal": round(sum(x["rest_kcal"] for x in ssets), 1),
                    "epoc_kcal": round(sum(x["epoc_kcal"] for x in ssets), 1),
                    "volume_load_kg": round(sum(x["volume_load_kg"] for x in ssets), 1),
                    "effective_sets": sum(x["effective_set"] for x in ssets),
                }
            )

        # Weekly buckets (ISO week start Monday)
        weekly_map: Dict[str, Dict[str, Any]] = {}
        for ss in session_series:
            try:
                d = date.fromisoformat(ss["date"])
                monday = d - timedelta(days=d.weekday())
                wk = monday.isoformat()
            except ValueError:
                wk = ss["date"]
            if wk not in weekly_map:
                weekly_map[wk] = {
                    "week_start": wk,
                    "sessions": 0,
                    "effective_sets": 0,
                    "volume_load_kg": 0.0,
                    "total_kcal": 0.0,
                }
            w = weekly_map[wk]
            w["sessions"] += 1
            w["effective_sets"] += ss["effective_sets"]
            w["volume_load_kg"] = round(w["volume_load_kg"] + ss["volume_load_kg"], 1)
            w["total_kcal"] = round(w["total_kcal"] + ss["total_kcal"], 1)

        weekly_series = [weekly_map[k] for k in sorted(weekly_map.keys())]

        return {
            "period": {
                "start_date": start_date,
                "end_date": end_date,
                "weeks_span": round(weeks_span, 2),
            },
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
            "weekly_series": weekly_series,
        }


def get_exercise_progression(exercise_id: str) -> Dict[str, Any]:
    with get_conn() as conn:
        ex = conn.execute("SELECT * FROM exercises WHERE id = ?", (exercise_id,)).fetchone()
        if not ex:
            return {"error": "Exercise not found"}
        sets = _fetch_enriched_sets(conn, exercise_id=exercise_id)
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
                if s["e1rm_kg"] > b["max_e1rm"]:
                    b["max_e1rm"] = s["e1rm_kg"]
                if s["weight_kg"] > b["max_weight"]:
                    b["max_weight"] = s["weight_kg"]
            b["volume_load_kg"] = round(b["volume_load_kg"] + s["volume_load_kg"], 1)
            b["effective_sets"] += s["effective_set"]
            b["total_kcal"] = round(b["total_kcal"] + s["total_kcal"], 1)
            b["sets"].append(
                {
                    "set_num": s["set_num"],
                    "weight_kg": s["weight_kg"],
                    "reps": s["reps"],
                    "rir": s["rir"],
                    "is_warmup": s["is_warmup"],
                    "e1rm_kg": s["e1rm_kg"],
                }
            )
        points = sorted(by_session.values(), key=lambda x: x["date"])
        return {"exercise": dict(ex), "points": points}


def get_sessions_list() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        sessions = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM sessions ORDER BY date DESC, created_at DESC"
            ).fetchall()
        ]
        all_sets = _fetch_enriched_sets(conn)
        by_sess: Dict[str, List[Dict[str, Any]]] = {}
        for s in all_sets:
            by_sess.setdefault(s["session_id"], []).append(s)

        out = []
        for sess in sessions:
            ssets = by_sess.get(sess["id"], [])
            ex_names = []
            seen = set()
            for x in ssets:
                if x["exercise_id"] not in seen:
                    seen.add(x["exercise_id"])
                    ex_names.append(x["exercise_name"])
            sess["total_sets"] = len(ssets)
            sess["effective_sets"] = sum(x["effective_set"] for x in ssets)
            sess["volume_load_kg"] = round(sum(x["volume_load_kg"] for x in ssets), 1)
            sess["total_kcal"] = round(sum(x["total_kcal"] for x in ssets), 1)
            sess["exercise_names"] = ex_names
            out.append(sess)
        return out


def get_session_detail(session_id: str) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not row:
            return None
        sess = dict(row)
        sets = _fetch_enriched_sets(conn, session_id=session_id)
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


def get_latest_defaults() -> Dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT bodyweight_kg, daily_bmr_kcal FROM sessions ORDER BY date DESC, created_at DESC LIMIT 1"
        ).fetchone()
        if row:
            return {
                "bodyweight_kg": row["bodyweight_kg"],
                "daily_bmr_kcal": row["daily_bmr_kcal"],
            }
        return {"bodyweight_kg": 70.0, "daily_bmr_kcal": 1750.0}


def create_session(payload: Dict[str, Any]) -> Dict[str, Any]:
    sess_date = payload.get("date") or date.today().isoformat()
    title = (payload.get("title") or "").strip()
    defaults = get_latest_defaults()
    bw = float(payload.get("bodyweight_kg") or defaults["bodyweight_kg"])
    bmr = float(payload.get("daily_bmr_kcal") or defaults["daily_bmr_kcal"])
    start_time = (payload.get("start_time") or "").strip()
    end_time = (payload.get("end_time") or "").strip()
    auto_dur = compute_duration_from_times(start_time, end_time)
    dur = auto_dur if auto_dur is not None else float(payload.get("duration_min") or 60.0)
    notes = (payload.get("notes") or "").strip()

    with get_conn() as conn:
        count = conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] + 1
        sid = payload.get("id")
        if not sid:
            slug = "".join(c if c.isalnum() else "_" for c in (title.upper() or "WORKOUT"))[:18].strip("_")
            sid = f"S{count:02d}_{slug or 'WORKOUT'}"
            # Ensure uniqueness
            suffix = 1
            base_sid = sid
            while conn.execute("SELECT 1 FROM sessions WHERE id = ?", (sid,)).fetchone():
                suffix += 1
                sid = f"{base_sid}_{suffix}"
        conn.execute(
            """
            INSERT INTO sessions (id, date, title, bodyweight_kg, daily_bmr_kcal, duration_min, start_time, end_time, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (sid, sess_date, title or sid, bw, bmr, dur, start_time, end_time, notes),
        )
    return get_session_detail(sid)  # type: ignore


def update_session(session_id: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not row:
            return None
        cur = dict(row)
        start_time = payload.get("start_time", cur.get("start_time", "")) or ""
        end_time = payload.get("end_time", cur.get("end_time", "")) or ""
        auto_dur = compute_duration_from_times(start_time, end_time)
        if auto_dur is not None and ("start_time" in payload or "end_time" in payload):
            dur = auto_dur
        else:
            dur = float(payload.get("duration_min", cur["duration_min"]))
        conn.execute(
            """
            UPDATE sessions
            SET date = ?, title = ?, bodyweight_kg = ?, daily_bmr_kcal = ?, duration_min = ?, start_time = ?, end_time = ?, notes = ?
            WHERE id = ?
            """,
            (
                payload.get("date", cur["date"]),
                payload.get("title", cur["title"]),
                float(payload.get("bodyweight_kg", cur["bodyweight_kg"])),
                float(payload.get("daily_bmr_kcal", cur["daily_bmr_kcal"])),
                dur,
                start_time.strip(),
                end_time.strip(),
                payload.get("notes", cur["notes"]),
                session_id,
            ),
        )
    return get_session_detail(session_id)


def delete_session(session_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
        return cur.rowcount > 0


def add_set(session_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    exercise_id = payload["exercise_id"]
    is_warmup = 1 if payload.get("is_warmup") else 0
    unit = payload.get("input_unit", "kg")
    raw_weight = float(payload.get("weight", payload.get("weight_kg", 0.0)))
    weight_kg = raw_weight * LB_TO_KG if unit == "lb" and "weight" in payload else float(payload.get("weight_kg", raw_weight))
    weight_kg = round(weight_kg, 2)
    reps = int(payload.get("reps", 10))
    rir = float(payload.get("rir", 2.0))
    rest_min = float(payload.get("rest_min", 2.0))

    with get_conn() as conn:
        next_num = (
            conn.execute(
                "SELECT COALESCE(MAX(set_num), 0) + 1 FROM set_logs WHERE session_id = ? AND exercise_id = ?",
                (session_id, exercise_id),
            ).fetchone()[0]
        )
        set_num = int(payload.get("set_num") or next_num)
        cur = conn.execute(
            """
            INSERT INTO set_logs (session_id, exercise_id, set_num, is_warmup, weight_kg, input_unit, reps, rir, rest_min)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (session_id, exercise_id, set_num, is_warmup, weight_kg, unit, reps, rir, rest_min),
        )
        new_id = cur.lastrowid
        enriched = _fetch_enriched_sets(conn, session_id=session_id)
        for s in enriched:
            if s["id"] == new_id:
                return s
    return {}


def update_set(set_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM set_logs WHERE id = ?", (set_id,)).fetchone()
        if not row:
            return None
        cur = dict(row)
        unit = payload.get("input_unit", cur["input_unit"])
        if "weight" in payload:
            raw_w = float(payload["weight"])
            weight_kg = round(raw_w * LB_TO_KG if unit == "lb" else raw_w, 2)
        else:
            weight_kg = round(float(payload.get("weight_kg", cur["weight_kg"])), 2)

        conn.execute(
            """
            UPDATE set_logs
            SET set_num = ?, is_warmup = ?, weight_kg = ?, input_unit = ?, reps = ?, rir = ?, rest_min = ?
            WHERE id = ?
            """,
            (
                int(payload.get("set_num", cur["set_num"])),
                1 if payload.get("is_warmup", cur["is_warmup"]) else 0,
                weight_kg,
                unit,
                int(payload.get("reps", cur["reps"])),
                float(payload.get("rir", cur["rir"])),
                float(payload.get("rest_min", cur["rest_min"])),
                set_id,
            ),
        )
        enriched = _fetch_enriched_sets(conn, session_id=cur["session_id"])
        for s in enriched:
            if s["id"] == set_id:
                return s
    return None


def delete_set(set_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM set_logs WHERE id = ?", (set_id,))
        return cur.rowcount > 0


def get_last_exercise_sets(exercise_id: str, exclude_session_id: Optional[str] = None) -> Dict[str, Any]:
    with get_conn() as conn:
        if exclude_session_id:
            row = conn.execute(
                """
                SELECT s.id, s.date, s.title
                FROM set_logs sl
                JOIN sessions s ON s.id = sl.session_id
                WHERE sl.exercise_id = ? AND sl.session_id != ?
                ORDER BY s.date DESC, sl.id DESC
                LIMIT 1
                """,
                (exercise_id, exclude_session_id),
            ).fetchone()
        else:
            row = conn.execute(
                """
                SELECT s.id, s.date, s.title
                FROM set_logs sl
                JOIN sessions s ON s.id = sl.session_id
                WHERE sl.exercise_id = ?
                ORDER BY s.date DESC, sl.id DESC
                LIMIT 1
                """,
                (exercise_id,),
            ).fetchone()
        if not row:
            return {"session": None, "sets": []}
        sets = _fetch_enriched_sets(conn, session_id=row["id"], exercise_id=exercise_id)
        return {"session": dict(row), "sets": sets}


def get_exercises() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM exercises ORDER BY name ASC").fetchall()
        em_rows = conn.execute(
            "SELECT exercise_id, muscle_group, isolated_muscle, role, volume_factor FROM exercise_muscles ORDER BY volume_factor DESC"
        ).fetchall()
        usage_rows = conn.execute(
            """
            SELECT exercise_id, COUNT(*) AS sets_logged, MAX(s.date) AS last_used
            FROM set_logs sl
            JOIN sessions s ON s.id = sl.session_id
            GROUP BY exercise_id
            """
        ).fetchall()

        em_map: Dict[str, List[Dict[str, Any]]] = {}
        for r in em_rows:
            em_map.setdefault(r["exercise_id"], []).append(dict(r))

        usage_map = {r["exercise_id"]: dict(r) for r in usage_rows}

        out = []
        for r in rows:
            d = dict(r)
            d["muscles"] = em_map.get(d["id"], [])
            u = usage_map.get(d["id"], {})
            d["sets_logged"] = u.get("sets_logged", 0)
            d["last_used"] = u.get("last_used")
            out.append(d)
        return out


def upsert_exercise(payload: Dict[str, Any]) -> Dict[str, Any]:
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

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO exercises (id, name, type, modality, displacement_m, k_bodyweight, efficiency_eta, eccentric_factor)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                type = excluded.type,
                modality = excluded.modality,
                displacement_m = excluded.displacement_m,
                k_bodyweight = excluded.k_bodyweight,
                efficiency_eta = excluded.efficiency_eta,
                eccentric_factor = excluded.eccentric_factor
            """,
            (ex_id, name, ex_type, modality, disp, k_bw, eta, ecc),
        )
        if muscles is not None:
            conn.execute("DELETE FROM exercise_muscles WHERE exercise_id = ?", (ex_id,))
            group_lookup = {iso: grp for grp, iso in ISOLATED_MUSCLES}
            for m in muscles:
                iso = m["isolated_muscle"]
                grp = m.get("muscle_group") or group_lookup.get(iso, "Other")
                role = m.get("role", "Primary" if float(m.get("volume_factor", 1.0)) >= 0.7 else "Secondary")
                vf = float(m.get("volume_factor", 1.0))
                if vf > 0:
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO exercise_muscles (exercise_id, muscle_group, isolated_muscle, role, volume_factor)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (ex_id, grp, iso, role, vf),
                    )
    for ex in get_exercises():
        if ex["id"] == ex_id:
            return ex
    return {}


def export_csv(start_date: Optional[str] = None, end_date: Optional[str] = None) -> str:
    with get_conn() as conn:
        sets = _fetch_enriched_sets(conn, start_date=start_date, end_date=end_date)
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


def export_json(start_date: Optional[str] = None, end_date: Optional[str] = None) -> Dict[str, Any]:
    with get_conn() as conn:
        clauses, params = [], []
        if start_date:
            clauses.append("date >= ?")
            params.append(start_date)
        if end_date:
            clauses.append("date <= ?")
            params.append(end_date)
        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        sessions = [
            dict(r)
            for r in conn.execute(f"SELECT * FROM sessions {where_sql} ORDER BY date ASC", params).fetchall()
        ]
        return {
            "exported_at": datetime.now().isoformat(),
            "period": {"start_date": start_date, "end_date": end_date},
            "sessions": sessions,
            "exercises": get_exercises(),
            "set_logs": _fetch_enriched_sets(conn, start_date=start_date, end_date=end_date),
        }
