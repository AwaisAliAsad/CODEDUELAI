"""Unit tests for the risk engine and the event catalog (pure functions, no database)."""

from app.services.integrity import catalog
from app.services.integrity.answer_check import check
from app.services.integrity.scoring import band_for, compute_risk, load_config

CONFIG = load_config()


def ev(type_, t=0, confidence=None, duration_ms=0, status="open", occurrences=1):
    rule = catalog.get(type_)
    return {
        "type": type_,
        "category": rule["category"],
        "severity": catalog.severity_for(type_, duration_ms),
        "confidence": rule["max_conf"] if confidence is None else confidence,
        "duration_ms": duration_ms,
        "occurrences": occurrences,
        "created_at": t,
        "status": status,
    }


def test_no_events_is_low_risk():
    r = compute_risk([], CONFIG)
    assert r["score"] == 0 and r["band"] == "Low"


def test_bands_follow_configured_thresholds():
    assert band_for(0, CONFIG) == "Low"
    assert band_for(24.9, CONFIG) == "Low"
    assert band_for(25, CONFIG) == "Moderate"
    assert band_for(50, CONFIG) == "High"
    assert band_for(75, CONFIG) == "Critical"
    assert band_for(100, CONFIG) == "Critical"


def test_single_weak_signal_never_above_low():
    r = compute_risk([ev("SECOND_VOICE", confidence=0.7, duration_ms=60_000)], CONFIG)
    assert r["score"] < 25
    assert r["band"] == "Low"


def test_only_weak_signals_never_above_moderate():
    events = [ev(t, i * 100, confidence=0.55) for i, t in enumerate(["BACKGROUND_SPEECH", "LOOKING_AWAY", "TAB_SWITCH", "MULTIPLE_FACES"] * 4)]
    r = compute_risk(events, CONFIG)
    assert r["score"] < 50
    assert r["capped_by"] == "only weak signals"


def test_dismissed_and_technical_events_do_not_count():
    events = [ev("MULTIPLE_FACES", status="dismissed"), ev("CAMERA_UNAVAILABLE"), ev("MICROPHONE_UNAVAILABLE")]
    assert compute_risk(events, CONFIG)["score"] == 0


def test_duplicates_inside_window_are_merged():
    one = compute_risk([ev("MULTIPLE_FACES", 0), ev("MULTIPLE_FACES", 300)], CONFIG)
    deduped = compute_risk([ev("MULTIPLE_FACES", 0), ev("MULTIPLE_FACES", 5)], CONFIG, dedupe={"MULTIPLE_FACES": 30})
    assert deduped["score"] < one["score"]


def test_repetition_has_diminishing_weight():
    single = compute_risk([ev("TAB_SWITCH", 0, duration_ms=5000), ev("MULTIPLE_FACES", 1)], CONFIG)["categories"]["browser"]["points"]
    five = compute_risk([ev("TAB_SWITCH", i * 100, duration_ms=5000) for i in range(5)] + [ev("MULTIPLE_FACES", 1)], CONFIG)["categories"]["browser"]["points"]
    assert single < five < single * 5


def test_category_cap_limits_one_noisy_source():
    many = [ev("TAB_SWITCH", i * 100, duration_ms=60_000) for i in range(40)]
    r = compute_risk(many, CONFIG)
    assert r["categories"]["browser"]["points"] <= CONFIG["category_cap"]


def test_correlated_sources_score_higher_than_the_sum():
    events = [ev("MULTIPLE_FACES", 0), ev("SECOND_VOICE", 10), ev("TAB_SWITCH", 20, duration_ms=8000)]
    r = compute_risk(events, CONFIG)
    plain_sum = sum(c["points"] for c in r["categories"].values())
    assert r["correlation_multiplier"] > 1
    assert r["score"] > plain_sum
    assert set(r["active_categories"]) == {"visual", "audio", "browser"}


def test_duration_raises_points():
    short = compute_risk([ev("TAB_SWITCH", 0, duration_ms=4000), ev("MULTIPLE_FACES", 1)], CONFIG)["categories"]["browser"]["points"]
    long = compute_risk([ev("TAB_SWITCH", 0, duration_ms=29_000), ev("MULTIPLE_FACES", 1)], CONFIG)["categories"]["browser"]["points"]
    assert long > short


def test_deduction_rules():
    assert catalog.deduction_for("TAB_SWITCH", 2000, 0.95, 0) == 0  # back within the grace period
    assert catalog.deduction_for("TAB_SWITCH", 5000, 0.95, 0) == 5
    assert catalog.deduction_for("LOOKING_AWAY", 4000, 0.7, 0) == 0  # first warnings are free
    assert catalog.deduction_for("LOOKING_AWAY", 4000, 0.7, catalog.FREE_GAZE_WARNINGS) > 0
    assert catalog.deduction_for("SECOND_VOICE", 0, 0.75, 0) == 0  # audio is never deducted automatically
    assert catalog.deduction_for("CAMERA_UNAVAILABLE", 0, 1, 0) == 0  # hardware failure is not cheating
    assert catalog.deduction_for("MULTIPLE_FACES", 0, 0.4, 0) == 0  # too weak to deduct


def test_severity_rises_with_evidence():
    assert catalog.severity_for("TAB_SWITCH", 1000) == "LOW"
    assert catalog.severity_for("TAB_SWITCH", 60_000) == "HIGH"
    assert catalog.severity_for("PASTE_ATTEMPT", chars=500) == "HIGH"
    assert catalog.severity_for("CAMERA_UNAVAILABLE") == "INFO"


def test_every_catalog_entry_is_complete():
    for type_, rule in catalog.CATALOG.items():
        assert rule["category"] in catalog.CATEGORIES + ("technical",), type_
        assert rule["severity"] in {"INFO", "LOW", "MEDIUM", "HIGH"}, type_
        assert 0 < rule["max_conf"] <= 1, type_
        assert rule["label"] and rule["description"], type_


def test_fluent_answers_are_not_flagged():
    assert check(first_quality=90, explanation=85, skipped=False) is None
    assert check(first_quality=60, explanation=0, skipped=True) is None  # weak first answer: nothing to compare
    flagged = check(first_quality=95, explanation=10, skipped=False)
    assert flagged and flagged["confidence"] <= 0.6
