from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Set, Tuple

import db

FOCUS_MUSCLES: Dict[str, Set[str]] = {
    "upper": {
        "Mid/Lower Chest", "Upper Chest", "Lats", "Upper Back / Traps",
        "Front Delts", "Side Delts", "Rear Delts", "Biceps", "Triceps", "Forearms / Brachialis",
    },
    "lower": {
        "Quads", "Hamstrings", "Glutes", "Adductors", "Calves", "Lower Back / Erectors", "Abs / Core",
    },
    "push": {
        "Mid/Lower Chest", "Upper Chest", "Front Delts", "Side Delts", "Triceps",
    },
    "pull": {
        "Lats", "Upper Back / Traps", "Rear Delts", "Biceps", "Forearms / Brachialis", "Lower Back / Erectors",
    },
    "full": {m for _, m in db.ISOLATED_MUSCLES},
}

FOCUS_LABELS: Dict[str, str] = {
    "upper": "Upper Body",
    "lower": "Lower Body",
    "push": "Push (Chest, Shoulders & Triceps)",
    "pull": "Pull (Back, Rear Delts & Biceps)",
    "full": "Full Body",
}

# Well-rounded staple exercises preferred when user has no history for a muscle yet
STAPLE_IDS: Set[str] = {
    "BB_BACK_SQUAT", "LINEAR_LEG_PRESS", "BB_RDL", "LYING_LEG_CURL", "SEATED_LEG_CURL",
    "LEG_EXTENSION", "BULGARIAN_SPLIT_SQ", "BB_HIP_THRUST", "STANDING_CALF_RAISE",
    "BB_BENCH_PRESS", "DB_FLAT_PRESS", "DB_INCLINE_PRESS", "PEC_DECK_FLY", "CABLE_CHEST_FLY",
    "LAT_PULLDOWN_WIDE", "PULL_UP", "SEATED_CABLE_ROW", "CHEST_SUPP_ROW", "BB_BENT_OVER_ROW",
    "DB_SHOULDER_PRESS", "DB_LATERAL_RAISE", "CABLE_LATERAL_RAISE", "FACE_PULL", "REVERSE_PEC_DECK",
    "EZ_BAR_CURL", "INCLINE_DB_CURL", "HAMMER_CURL", "CABLE_PUSHDOWN_ROPE", "OVERHEAD_CABLE_EXT",
    "HANGING_LEG_RAISE", "CABLE_CRUNCH", "BACK_EXTENSION",
}


def _movement_bucket(ex_id: str, primary_muscle: str) -> str:
    eid = ex_id.upper()
    if any(k in eid for k in ("SQUAT", "LEG_PRESS", "LUNGE", "STEP_UP")):
        return "knee_dominant"
    if any(k in eid for k in ("RDL", "DEADLIFT", "PULL_THROUGH", "HIP_THRUST", "GOOD_MORNING")):
        return "hip_hinge"
    if "LEG_CURL" in eid or "NORDIC" in eid:
        return "knee_flexion"
    if "LEG_EXTENSION" in eid:
        return "knee_extension"
    if "CALF" in eid:
        return "calves"
    if any(k in eid for k in ("BENCH", "CHEST_PRESS", "FLAT_PRESS", "PUSH_UP", "CHEST_DIPS")) and "INC" not in eid:
        return "horizontal_push"
    if "INC" in eid and any(k in eid for k in ("BENCH", "PRESS")):
        return "incline_push"
    if "FLY" in eid and "REAR" not in eid:
        return "chest_fly"
    if any(k in eid for k in ("PULLDOWN", "PULL_UP", "CHIN_UP", "PULLOVER", "STRAIGHT_ARM")):
        return "vertical_pull"
    if "ROW" in eid and "UPRIGHT" not in eid:
        return "horizontal_pull"
    if any(k in eid for k in ("OHP", "SHOULDER_PRESS", "SH_PRESS", "ARNOLD")):
        return "vertical_push"
    if "LATERAL" in eid or "LAT_RAISE" in eid or "UPRIGHT" in eid:
        return "lateral_delt"
    if any(k in eid for k in ("FACE_PULL", "REAR_DELT", "REVERSE_PEC")):
        return "rear_delt"
    if ("CURL" in eid or "HAMMER" in eid) and "LEG" not in eid and "WRIST" not in eid:
        return "elbow_flexion"
    if any(k in eid for k in ("PUSHDOWN", "SKULL", "OVERHEAD_CABLE", "OVERHEAD_EXT", "TRICEP", "KATANA", "MACHINE_DIP", "CLOSE_GRIP")):
        return "elbow_extension"
    if any(k in eid for k in ("CRUNCH", "LEG_RAISE", "AB_WHEEL", "WOODCHOPPER", "PALLOF", "SIT_UP")):
        return "core"
    return primary_muscle.lower().replace(" ", "_")


def generate_recommendation(
    store: Any,
    focus: str = "auto",
    count: int = 5,
    reference_date: Optional[str] = None,
) -> Dict[str, Any]:
    count = max(3, min(8, int(count or 5)))
    focus = (focus or "auto").lower().strip()
    if focus not in ("auto", "upper", "lower", "push", "pull", "full"):
        focus = "auto"

    today = date.fromisoformat(reference_date) if reference_date else date.today()
    start_7d = (today - timedelta(days=6)).isoformat()
    start_14d = (today - timedelta(days=13)).isoformat()
    end_iso = today.isoformat()

    dash_7d = store.get_dashboard(start_date=start_7d, end_date=end_iso)
    dash_14d = store.get_dashboard(start_date=start_14d, end_date=end_iso)
    exercises = store.get_exercises()
    all_sessions = store.get_sessions_list()

    # Build sets_7d map
    sets_7d: Dict[str, float] = {m["isolated_muscle"]: float(m["effective_sets"]) for m in dash_7d["muscle_volume"]}

    # Find last trained date per isolated muscle (scanning sessions in last 14 days)
    ex_muscles: Dict[str, List[Dict[str, Any]]] = {e["id"]: e.get("muscles", []) for e in exercises}
    last_trained: Dict[str, Optional[date]] = {m: None for _, m in db.ISOLATED_MUSCLES}

    recent_sessions = [s for s in all_sessions if s["date"] >= start_14d and s["date"] <= end_iso]
    # Fetch details for recent sessions (at most last 10 sessions for speed)
    last_ex_working: Dict[str, Dict[str, Any]] = {}
    for s_summary in recent_sessions[:10]:
        detail = store.get_session_detail(s_summary["id"])
        if not detail:
            continue
        try:
            s_date = date.fromisoformat(detail["date"])
        except ValueError:
            continue
        for sl in detail.get("sets", []):
            if not sl.get("is_warmup") and sl["exercise_id"] not in last_ex_working:
                last_ex_working[sl["exercise_id"]] = {
                    "date": detail["date"],
                    "weight_kg": float(sl["weight_kg"]),
                    "reps": int(sl["reps"]),
                    "rir": float(sl["rir"]),
                    "rest_min": float(sl["rest_min"]),
                    "input_unit": sl.get("input_unit") or "kg",
                }
            if sl.get("effective_set") == 1:
                for m in ex_muscles.get(sl["exercise_id"], []):
                    if float(m["volume_factor"]) >= 0.4:
                        iso = m["isolated_muscle"]
                        if iso in last_trained and (last_trained[iso] is None or s_date > last_trained[iso]):
                            last_trained[iso] = s_date

    # Compute per-muscle recovery & priority
    muscle_state: Dict[str, Dict[str, Any]] = {}
    for group, iso in db.ISOLATED_MUSCLES:
        s7 = sets_7d.get(iso, 0.0)
        lt = last_trained.get(iso)
        days_ago = (today - lt).days if lt else None
        if days_ago is not None and days_ago <= 1:
            rec_status = "recovering"
            rec_mult = 0.15
        elif days_ago == 2:
            rec_status = "ready"
            rec_mult = 0.80
        else:
            rec_status = "fresh"
            rec_mult = 1.15

        deficit = max(0.0, 12.0 - s7)
        if s7 >= 18.0:
            priority = -5.0
        else:
            priority = round(deficit * rec_mult, 2)

        muscle_state[iso] = {
            "muscle_group": group,
            "isolated_muscle": iso,
            "sets_7d": round(s7, 1),
            "days_since": days_ago,
            "recovery": rec_status,
            "priority": priority,
        }

    # Choose focus automatically if focus == 'auto'
    chosen_focus = focus
    if chosen_focus == "auto":
        split_scores: List[Tuple[float, str]] = []
        for candidate in ("upper", "lower", "push", "pull"):
            ms = FOCUS_MUSCLES[candidate]
            # Average priority of top 5 muscles in that split
            top_p = sorted([muscle_state[m]["priority"] for m in ms], reverse=True)[:5]
            avg_p = sum(top_p) / max(1, len(top_p))
            split_scores.append((avg_p, candidate))
        split_scores.sort(reverse=True)
        # If no sessions at all in last 7 days, recommend Upper or Full Body cleanly
        if dash_7d["kpis"]["sessions_count"] == 0:
            chosen_focus = "full"
        else:
            chosen_focus = split_scores[0][1]

    allowed_muscles = FOCUS_MUSCLES[chosen_focus]

    # Greedy selection: aim for ~60% compounds, ~40% isolations
    target_compounds = max(2, round(count * 0.55)) if chosen_focus != "pull" else max(2, round(count * 0.5))
    sim_sets = dict(sets_7d)
    selected: List[Dict[str, Any]] = []
    used_ids: Set[str] = set()
    used_buckets: Set[str] = set()
    used_primaries: Set[str] = set()
    compounds_picked = 0

    for slot in range(count):
        want_compound = compounds_picked < target_compounds
        best_score = -1e9
        best_ex = None
        best_sets = 3

        for ex in exercises:
            eid = ex["id"]
            if eid in used_ids:
                continue
            ms = ex.get("muscles") or []
            if not ms:
                continue
            primary = ms[0]["isolated_muscle"]
            if primary not in allowed_muscles:
                continue

            is_comp = ex["type"] == "Compound"
            if want_compound and not is_comp and slot < target_compounds:
                # Slight preference for compounds early, don't hard block if none left
                type_mult = 0.55
            elif not want_compound and is_comp:
                type_mult = 0.7
            else:
                type_mult = 1.15

            bucket = _movement_bucket(eid, primary)
            bucket_mult = 0.08 if bucket in used_buckets else 1.0
            primary_mult = 0.35 if primary in used_primaries else 1.0

            rec_sets = 4 if (is_comp and slot < 2) else 3
            gain = 0.0
            for m in ms:
                iso = m["isolated_muscle"]
                vf = float(m["volume_factor"])
                cur = sim_sets.get(iso, 0.0)
                st = muscle_state.get(iso)
                if not st:
                    continue
                rec_m = 0.2 if st["recovery"] == "recovering" else (0.85 if st["recovery"] == "ready" else 1.15)
                if iso in allowed_muscles:
                    # Reward moving under-12 muscles toward optimal 10-20 zone
                    need = max(0.0, 12.0 - cur)
                    if cur + rec_sets * vf > 20.0:
                        gain -= 4.0 * vf
                    else:
                        gain += min(rec_sets * vf, need + 1.5) * rec_m * (1.2 if m["role"] == "Primary" else 0.7)
                else:
                    # Small penalty if secondary hits a recovering muscle hard
                    if st["recovery"] == "recovering" and vf >= 0.5:
                        gain -= 2.5 * vf

            # Familiarity & staple preference
            if ex.get("sets_logged", 0) > 0:
                gain *= 1.18
            elif eid in STAPLE_IDS:
                gain *= 1.10

            score = gain * type_mult * bucket_mult * primary_mult
            if score > best_score:
                best_score = score
                best_ex = ex
                best_sets = rec_sets

        if not best_ex:
            break

        eid = best_ex["id"]
        used_ids.add(eid)
        primary_m = best_ex["muscles"][0]["isolated_muscle"]
        used_buckets.add(_movement_bucket(eid, primary_m))
        used_primaries.add(primary_m)
        if best_ex["type"] == "Compound":
            compounds_picked += 1

        # Update simulated weekly volume
        for m in best_ex["muscles"]:
            iso = m["isolated_muscle"]
            sim_sets[iso] = round(sim_sets.get(iso, 0.0) + best_sets * float(m["volume_factor"]), 2)

        # Build overload suggestion if user logged this before
        prev = last_ex_working.get(eid)
        if not prev and best_ex.get("sets_logged", 0) > 0:
            last_res = store.get_last_exercise_sets(eid)
            work_sets = [x for x in last_res.get("sets", []) if not x.get("is_warmup")]
            if work_sets:
                w0 = work_sets[-1]
                prev = {
                    "date": last_res["session"]["date"],
                    "weight_kg": float(w0["weight_kg"]),
                    "reps": int(w0["reps"]),
                    "rir": float(w0["rir"]),
                    "rest_min": float(w0["rest_min"]),
                    "input_unit": w0.get("input_unit") or "kg",
                }

        is_comp = best_ex["type"] == "Compound"
        rep_range = "6–10" if is_comp else "10–15"
        sug_reps = 8 if is_comp else 12
        sug_rir = 2.0
        sug_rest = 2.5 if is_comp else 1.5
        sug_weight = 0.0 if best_ex["modality"] == "Bodyweight" else 20.0
        last_perf_str = None
        overload_tip = "Start with a controlled load around RIR 2 to establish your baseline."

        if prev:
            sug_weight = prev["weight_kg"]
            sug_reps = prev["reps"]
            sug_rest = prev["rest_min"] or sug_rest
            last_perf_str = f"{prev['weight_kg']} kg × {prev['reps']} @ RIR {prev['rir']} ({prev['date']})"
            if prev["rir"] >= 2.5 and prev["weight_kg"] > 0:
                inc = 2.5 if is_comp else 1.5
                sug_weight = round(prev["weight_kg"] + inc, 1)
                overload_tip = f"Last session felt smooth (RIR {prev['rir']}). Try +{inc} kg → {sug_weight} kg × {sug_reps}."
            else:
                sug_reps = prev["reps"] + 1
                overload_tip = f"Progressive overload: keep {sug_weight} kg and aim for +1 rep ({sug_reps} reps)."

        why_muscles = [
            f"{m['isolated_muscle']} ({sets_7d.get(m['isolated_muscle'], 0):.0f} sets/7d)"
            for m in best_ex["muscles"][:2]
        ]

        selected.append(
            {
                "exercise_id": eid,
                "name": best_ex["name"],
                "type": best_ex["type"],
                "modality": best_ex["modality"],
                "muscles": best_ex["muscles"],
                "suggested_sets": best_sets,
                "rep_range": rep_range,
                "suggested_weight_kg": sug_weight,
                "suggested_reps": sug_reps,
                "suggested_rir": sug_rir,
                "suggested_rest_min": sug_rest,
                "input_unit": prev["input_unit"] if prev else "kg",
                "last_performance": last_perf_str,
                "overload_tip": overload_tip,
                "why": "Targets " + " & ".join(why_muscles),
            }
        )

    # Summarize recovering muscles & projected impact
    recovering = [
        {"isolated_muscle": ms["isolated_muscle"], "sets_7d": ms["sets_7d"], "days_since": ms["days_since"]}
        for ms in muscle_state.values()
        if ms["recovery"] == "recovering"
    ]

    projected_impact = []
    for _, iso in db.ISOLATED_MUSCLES:
        before = round(sets_7d.get(iso, 0.0), 1)
        after = round(sim_sets.get(iso, 0.0), 1)
        if after > before:
            projected_impact.append(
                {
                    "isolated_muscle": iso,
                    "before_7d": before,
                    "after_7d": after,
                    "delta": round(after - before, 1),
                }
            )
    projected_impact.sort(key=lambda x: x["delta"], reverse=True)

    est_sets = sum(x["suggested_sets"] for x in selected)
    est_min = round(est_sets * 3.1 + 8)

    if dash_7d["kpis"]["sessions_count"] == 0:
        reason = "No sessions logged in the last 7 days — recommending a balanced session to build weekly volume across major muscle groups."
    elif recovering:
        rec_names = ", ".join(r["isolated_muscle"] for r in recovering[:3])
        top_targets = ", ".join(p["isolated_muscle"] for p in projected_impact[:3])
        reason = f"Resting recently trained muscles ({rec_names}) while closing weekly volume gaps in {top_targets}."
    else:
        top_targets = ", ".join(p["isolated_muscle"] for p in projected_impact[:3])
        reason = f"Prioritizing your most under-stimulated muscles over the last 7 days: {top_targets}."

    return {
        "focus_key": chosen_focus,
        "recommended_focus": FOCUS_LABELS.get(chosen_focus, "Balanced Workout"),
        "reason_summary": reason,
        "sessions_last_7d": dash_7d["kpis"]["sessions_count"],
        "estimated_duration_min": est_min,
        "estimated_effective_sets": est_sets,
        "recovering_muscles": recovering,
        "projected_impact": projected_impact[:6],
        "exercises": selected,
    }
