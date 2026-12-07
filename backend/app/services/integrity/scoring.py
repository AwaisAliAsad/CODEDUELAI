"""
Integrity risk scoring engine (pure functions, no database).

Produces a concern score from 0 to 100 (higher = more concern) and a band
(Low, Moderate, High, Critical). It NEVER disqualifies anyone: it tells a recruiter
where to look. Weights and bands come from app/data/integrity_config.json.

How one event is scored:
    points = severity_points[severity] x confidence x category_weight
             x (1 + duration_bonus x min(duration / reference, 1))
             x repeat_decay ^ (how many of this type came before)

Rules that keep it fair:
  * dismissed events (false positives) and technical issues count for nothing
  * repeats of the same type inside its dedupe window count once
  * repeats keep adding, but each one adds less (repeat_decay)
  * each category is capped, so one noisy sensor cannot dominate
  * several INDEPENDENT categories at once raise the score (correlation multiplier)
  * a single weak signal can never go above Low, and weak signals alone never above Moderate
  * confidence is reported separately from the score
"""

import json
from datetime import datetime
from pathlib import Path
from typing import Dict, Iterable, List, Optional

CONFIG_PATH = Path(__file__).resolve().parents[2] / "data" / "integrity_config.json"


def load_config(path: Optional[Path] = None) -> Dict:
    return json.loads((path or CONFIG_PATH).read_text())


def band_for(score: float, config: Dict) -> str:
    name = config["bands"][0]["name"]
    for band in config["bands"]:
        if score >= band["min"]:
            name = band["name"]
    return name


def _seconds(value) -> float:
    if isinstance(value, datetime):
        return value.timestamp()
    return float(value or 0)


def compute_risk(events: Iterable[Dict], config: Optional[Dict] = None, dedupe: Optional[Dict[str, int]] = None) -> Dict:
    """
    events: dicts with type, category, severity, confidence, duration_ms, occurrences,
            created_at (datetime or epoch seconds) and status (open | investigate | dismissed).
    dedupe: seconds per event type within which repeats are merged.
    """
    config = config or load_config()
    dedupe = dedupe or {}
    sev_points = config["severity_points"]
    weights = config["category_weights"]
    decay = config["repeat_decay"]

    counted = [
        e for e in events
        if e.get("status") != "dismissed" and e.get("category") in weights and sev_points.get(e.get("severity"), 0) > 0
    ]
    counted.sort(key=lambda e: _seconds(e.get("created_at")))

    per_category: Dict[str, Dict] = {c: {"points": 0.0, "events": 0} for c in weights}
    seen_per_type: Dict[str, int] = {}
    last_time: Dict[str, float] = {}
    signals: List[Dict] = []

    for e in counted:
        t = _seconds(e.get("created_at"))
        window = dedupe.get(e["type"], 0)
        if e["type"] in last_time and window and t - last_time[e["type"]] < window:
            continue  # duplicate of an event we already counted
        last_time[e["type"]] = t

        confidence = max(0.0, min(1.0, float(e.get("confidence", 0.5))))
        duration_s = (e.get("duration_ms") or 0) / 1000
        duration_factor = 1 + config["duration_bonus"] * min(duration_s / config["duration_reference_seconds"], 1)
        base = sev_points[e["severity"]] * confidence * weights[e["category"]] * duration_factor

        repeats = max(1, int(e.get("occurrences") or 1))
        points = 0.0
        for _ in range(repeats):
            points += base * decay ** seen_per_type.get(e["type"], 0)
            seen_per_type[e["type"]] = seen_per_type.get(e["type"], 0) + 1

        per_category[e["category"]]["points"] += points
        per_category[e["category"]]["events"] += repeats
        signals.append({"confidence": confidence, "points": points, "repeats": repeats})

    for c in per_category.values():
        c["points"] = round(min(c["points"], config["category_cap"]), 1)

    active = [c for c, v in per_category.items() if v["points"] >= config["min_category_points"]]
    multiplier = config["correlation_multiplier"][str(min(len(active), 3))] if active else 1.0
    score = sum(v["points"] for v in per_category.values()) * multiplier

    # A single weak signal is never more than Low concern; only weak signals never more than Moderate.
    total_signals = sum(s["repeats"] for s in signals)
    max_conf = max((s["confidence"] for s in signals), default=0.0)
    bands = config["bands"]
    capped_by = None
    if total_signals == 1 and max_conf < config["strong_confidence"]:
        score, capped_by = min(score, bands[1]["min"] - 1), "single weak signal"
    elif signals and max_conf < config["weak_confidence"]:
        score, capped_by = min(score, bands[2]["min"] - 1), "only weak signals"

    score = round(min(100.0, score), 1)
    total_points = sum(s["points"] for s in signals)
    evidence_confidence = round(sum(s["confidence"] * s["points"] for s in signals) / total_points, 2) if total_points else 0.0

    return {
        "score": score,
        "band": band_for(score, config),
        "evidence_confidence": evidence_confidence,  # how sure the signals are, separate from the score
        "categories": per_category,
        "active_categories": active,
        "correlation_multiplier": multiplier,
        "capped_by": capped_by,
        "bands": bands,
    }
