import datetime
import os
import xml.etree.ElementTree as ET
import zipfile
from typing import Dict, List, Tuple

import db

EXCEL_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "Modelo_Entrenamiento_Fuerza_100_EN.xlsx",
)

NS = {
    "s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def _excel_serial_to_iso(serial_str: str) -> str:
    try:
        days = int(float(serial_str))
        return (datetime.date(1899, 12, 30) + datetime.timedelta(days=days)).isoformat()
    except Exception:
        return datetime.date.today().isoformat()


def _read_sheet_rows(z: zipfile.ZipFile, shared: List[str], target: str) -> List[Dict[str, str]]:
    sroot = ET.fromstring(z.read(target))
    rows: List[Dict[str, str]] = []
    for row in sroot.findall(".//s:row", NS):
        vals: Dict[str, str] = {}
        for c in row.findall("s:c", NS):
            col = "".join(ch for ch in c.attrib["r"] if ch.isalpha())
            ctype = c.attrib.get("t")
            v = c.find("s:v", NS)
            is_el = c.find("s:is", NS)
            if ctype == "s" and v is not None:
                vals[col] = shared[int(v.text)]
            elif ctype == "inlineStr" and is_el is not None:
                vals[col] = "".join(
                    t.text or ""
                    for t in is_el.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                )
            elif v is not None and v.text is not None:
                vals[col] = v.text
        if vals:
            rows.append(vals)
    return rows


def migrate(excel_path: str = EXCEL_PATH, force: bool = False) -> Dict[str, int]:
    db.init_db()
    with db.get_conn() as conn:
        existing_ex = conn.execute("SELECT COUNT(*) FROM exercises").fetchone()[0]
        if existing_ex > 0 and not force:
            return {"skipped": 1, "exercises": existing_ex}

    if not os.path.exists(excel_path):
        raise FileNotFoundError(f"Excel file not found: {excel_path}")

    z = zipfile.ZipFile(excel_path)
    shared: List[str] = []
    if "xl/sharedStrings.xml" in z.namelist():
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in root.findall("s:si", NS):
            shared.append(
                "".join(
                    t.text or ""
                    for t in si.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                )
            )

    wb_root = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {
        el.attrib["Id"]: el.attrib["Target"]
        for el in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    }
    sheet_targets: Dict[str, str] = {}
    for sh in wb_root.findall(".//s:sheet", NS):
        rid = sh.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
        sheet_targets[sh.attrib["name"]] = "xl/" + rels[rid].lstrip("/")

    ej_rows = _read_sheet_rows(z, shared, sheet_targets["Ejercicios"])[1:]
    em_rows = _read_sheet_rows(z, shared, sheet_targets["Ejercicios_Musculos"])[1:]
    se_rows = _read_sheet_rows(z, shared, sheet_targets["Sesiones"])[1:]
    sl_rows = _read_sheet_rows(z, shared, sheet_targets["Series_Log"])[1:]

    counts = {"exercises": 0, "muscles": 0, "sessions": 0, "sets": 0}

    with db.get_conn() as conn:
        if force:
            conn.executescript("DELETE FROM set_logs; DELETE FROM sessions; DELETE FROM exercise_muscles; DELETE FROM exercises;")

        # 1. Exercises
        for r in ej_rows:
            ex_id = r.get("A", "").strip()
            if not ex_id:
                continue
            conn.execute(
                """
                INSERT OR REPLACE INTO exercises
                (id, name, type, modality, displacement_m, k_bodyweight, efficiency_eta, eccentric_factor)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ex_id,
                    r.get("B", ex_id).strip(),
                    r.get("C", "Compound").strip(),
                    r.get("D", "Free Weight").strip(),
                    float(r.get("E", 0.45)),
                    float(r.get("F", 0.0)),
                    float(r.get("G", 0.22)),
                    float(r.get("H", 1.3)),
                ),
            )
            counts["exercises"] += 1

        # 2. Exercise -> Muscles
        mapped_ids = set()
        for r in em_rows:
            ex_id = r.get("A", "").strip()
            iso = r.get("C", "").strip()
            if not ex_id or not iso:
                continue
            mapped_ids.add(ex_id)
            conn.execute(
                """
                INSERT OR REPLACE INTO exercise_muscles
                (exercise_id, muscle_group, isolated_muscle, role, volume_factor)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    ex_id,
                    r.get("B", "").strip(),
                    iso,
                    r.get("D", "Primary").strip(),
                    float(r.get("E", 1.0)),
                ),
            )
            counts["muscles"] += 1

        # Fix missing mapping for SINGLE_LEG_SQ_PRESS present in Ejercicios
        if "SINGLE_LEG_SQ_PRESS" not in mapped_ids:
            extra_mappings: List[Tuple[str, str, str, str, float]] = [
                ("SINGLE_LEG_SQ_PRESS", "Legs", "Quads", "Primary", 1.0),
                ("SINGLE_LEG_SQ_PRESS", "Legs", "Glutes", "Primary", 0.7),
                ("SINGLE_LEG_SQ_PRESS", "Legs", "Adductors", "Secondary", 0.3),
            ]
            for row in extra_mappings:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO exercise_muscles
                    (exercise_id, muscle_group, isolated_muscle, role, volume_factor)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    row,
                )
                counts["muscles"] += 1

        # 3. Sessions
        for r in se_rows:
            sid = r.get("A", "").strip()
            if not sid:
                continue
            conn.execute(
                """
                INSERT OR REPLACE INTO sessions
                (id, date, title, bodyweight_kg, daily_bmr_kcal, duration_min, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    sid,
                    _excel_serial_to_iso(r.get("B", "")),
                    r.get("G", "").strip() or sid,
                    float(r.get("C", 70.0)),
                    float(r.get("D", 1750.0)),
                    float(r.get("F", 60.0)),
                    r.get("G", "").strip(),
                ),
            )
            counts["sessions"] += 1

        # 4. Set logs
        for r in sl_rows:
            sid = r.get("A", "").strip()
            ex_id = r.get("C", "").strip()
            if not sid or not ex_id:
                continue
            is_warmup = 1 if r.get("E", "No").strip().lower() == "yes" else 0
            conn.execute(
                """
                INSERT INTO set_logs
                (session_id, exercise_id, set_num, is_warmup, weight_kg, input_unit, reps, rir, rest_min)
                VALUES (?, ?, ?, ?, ?, 'kg', ?, ?, ?)
                """,
                (
                    sid,
                    ex_id,
                    int(float(r.get("D", 1))),
                    is_warmup,
                    float(r.get("F", 0.0)),
                    int(float(r.get("G", 0))),
                    float(r.get("H", 2.0)),
                    float(r.get("I", 2.0)),
                ),
            )
            counts["sets"] += 1

    return counts


if __name__ == "__main__":
    res = migrate(force=True)
    print("Migration complete:", res)
