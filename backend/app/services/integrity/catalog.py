"""
Every integrity event the system knows about, in one place.

For each event type:
  category      visual | audio | browser | identity | answer | technical
  severity      INFO | LOW | MEDIUM | HIGH   (how serious it is IF it really happened)
  max_conf      the highest confidence this kind of signal can ever have.
                The browser sends its own confidence, but the server never accepts
                more than this, because some signals (gaze, voice, face match) are weak by nature.
  deduction     marks taken from the interview score (0 = risk score only, never marks)
  dedupe_s      repeats of the same event inside this many seconds are merged, not penalised again
  label / description / candidate_message

Severity and confidence are kept separate on purpose: a HIGH severity event with
low confidence (for example a possible identity mismatch) is a reason for a
recruiter to look, not proof of cheating.

Technical events (camera or microphone failing) are recorded for transparency
but are never treated as cheating.
"""

from typing import Dict, Optional

from app.core.config import settings

TAB_GRACE_MS = 3000          # leaving the tab for less than this is a warning only
FREE_GAZE_WARNINGS = 2       # looking away: the first two are warnings
DEDUCTION_CAP = 30           # marks: total deduction never exceeds this
LARGE_PASTE_CHARS = 200

CATALOG: Dict[str, Dict] = {
    # ---------------------------------------------------------------- browser
    "TAB_SWITCH": {
        "category": "browser", "severity": "MEDIUM", "max_conf": 0.95, "deduction": 5, "dedupe_s": 0,
        "label": "Left the interview tab",
        "description": "The interview tab was hidden (switched tab, minimised or locked the screen).",
    },
    "WINDOW_FOCUS_LOST": {
        "category": "browser", "severity": "LOW", "max_conf": 0.7, "deduction": 5, "dedupe_s": 0,
        "label": "Browser window lost focus",
        "description": "Another window or app was in front of the interview. This can also be a system popup.",
    },
    "FULLSCREEN_EXIT": {
        "category": "browser", "severity": "LOW", "max_conf": 0.9, "deduction": 0, "dedupe_s": 20,
        "label": "Left fullscreen",
        "description": "The candidate left fullscreen mode during the interview.",
    },
    "DUPLICATE_SESSION": {
        "category": "browser", "severity": "MEDIUM", "max_conf": 0.9, "deduction": 0, "dedupe_s": 60,
        "label": "Interview open in two tabs",
        "description": "The same interview was opened in a second tab or window.",
    },
    "COPY_ATTEMPT": {
        "category": "browser", "severity": "LOW", "max_conf": 0.9, "deduction": 2, "dedupe_s": 5,
        "label": "Copy attempt",
        "description": "Tried to copy interview content (blocked).",
    },
    "PASTE_ATTEMPT": {
        "category": "browser", "severity": "MEDIUM", "max_conf": 0.95, "deduction": 3, "dedupe_s": 5,
        "label": "Paste attempt",
        "description": "Tried to paste text into the answer box (blocked).",
    },
    "SCREENSHOT_ATTEMPT": {
        "category": "browser", "severity": "MEDIUM", "max_conf": 0.8, "deduction": 5, "dedupe_s": 5,
        "label": "Screenshot or print attempt",
        "description": "Pressed a screenshot or print shortcut. The operating system screenshot tool cannot be fully blocked by a web page.",
    },
    "DEVTOOLS_ATTEMPT": {
        "category": "browser", "severity": "LOW", "max_conf": 0.8, "deduction": 2, "dedupe_s": 5,
        "label": "Developer tools shortcut",
        "description": "Tried to open developer tools or view the page source (blocked).",
    },
    "UNUSUAL_TYPING": {
        "category": "browser", "severity": "LOW", "max_conf": 0.5, "deduction": 0, "dedupe_s": 30,
        "label": "Unusual typing burst",
        "description": "A large amount of text appeared in the answer box faster than normal typing.",
    },
    # ---------------------------------------------------------------- visual
    "FACE_MISSING": {
        "category": "visual", "severity": "MEDIUM", "max_conf": 0.85, "deduction": 0, "dedupe_s": 10,
        "label": "Left the camera frame",
        "description": "No face was visible for several seconds. Face presence is already part of the behaviour score.",
    },
    "MULTIPLE_FACES": {
        "category": "visual", "severity": "HIGH", "max_conf": 0.85, "deduction": 5, "dedupe_s": 15,
        "label": "Another person in the camera",
        "description": "More than one face was visible for over 2 seconds.",
    },
    "LOOKING_AWAY": {
        "category": "visual", "severity": "LOW", "max_conf": 0.6, "deduction": 2, "dedupe_s": 15,
        "label": "Looking away from the screen",
        "description": "Head or eyes stayed off the screen for 3 seconds while the face was visible. "
                       "Looking away is also normal while thinking, so the first times are warnings only.",
    },
    "FREQUENT_GLANCES": {
        "category": "visual", "severity": "LOW", "max_conf": 0.55, "deduction": 2, "dedupe_s": 30,
        "label": "Repeated glances away",
        "description": "Looked away 5 or more times within 30 seconds.",
    },
    # ---------------------------------------------------------------- identity
    "IDENTITY_MISMATCH": {
        "category": "identity", "severity": "HIGH", "max_conf": 0.8, "deduction": 0, "dedupe_s": 60,
        "label": "Possible identity change",
        "description": "The face in the camera no longer matched the face verified at the start. "
                       "Lighting, glasses or camera angle can also cause this, so a recruiter must review it.",
    },
    "STATIC_VIDEO_SUSPECTED": {
        "category": "identity", "severity": "MEDIUM", "max_conf": 0.6, "deduction": 0, "dedupe_s": 120,
        "label": "Possible still or prerecorded video",
        "description": "The face showed no blinking and almost no movement for a long time.",
    },
    "LIVENESS_FAILED": {
        "category": "identity", "severity": "LOW", "max_conf": 0.5, "deduction": 0, "dedupe_s": 60,
        "label": "Liveness check not passed",
        "description": "The optional head turn and blink check in the lobby was not completed.",
    },
    # ---------------------------------------------------------------- audio
    "BACKGROUND_SPEECH": {
        "category": "audio", "severity": "MEDIUM", "max_conf": 0.65, "deduction": 0, "dedupe_s": 20,
        "label": "Speech while the candidate was not speaking",
        "description": "Speech was heard while the candidate's lips were not moving. It may be another person, a video or a TV.",
    },
    "SECOND_VOICE": {
        "category": "audio", "severity": "HIGH", "max_conf": 0.75, "deduction": 0, "dedupe_s": 20,
        "label": "A different voice",
        "description": "Speech with a clearly different voice pitch was heard while the candidate's lips were not moving.",
    },
    # ---------------------------------------------------------------- answers
    "ANSWER_INCONSISTENCY": {
        "category": "answer", "severity": "MEDIUM", "max_conf": 0.6, "deduction": 0, "dedupe_s": 0,
        "label": "Could not explain an earlier answer",
        "description": "A strong first answer was followed by a weak explanation of the same concept in the verification question.",
    },
    # ---------------------------------------------------------------- technical (never cheating)
    "CAMERA_UNAVAILABLE": {
        "category": "technical", "severity": "INFO", "max_conf": 1.0, "deduction": 0, "dedupe_s": 30,
        "label": "Camera unavailable",
        "description": "The camera was blocked, disconnected or failed. Recorded as a technical issue, not cheating.",
    },
    "MICROPHONE_UNAVAILABLE": {
        "category": "technical", "severity": "INFO", "max_conf": 1.0, "deduction": 0, "dedupe_s": 30,
        "label": "Microphone unavailable",
        "description": "The microphone was blocked, disconnected or failed. Recorded as a technical issue, not cheating.",
    },
    "MONITORING_ERROR": {
        "category": "technical", "severity": "INFO", "max_conf": 1.0, "deduction": 0, "dedupe_s": 30,
        "label": "Monitoring error",
        "description": "A monitoring module stopped working on this device. Recorded as a technical issue.",
    },
}

CATEGORIES = ("visual", "audio", "browser", "identity", "answer")
GAZE_TYPES = ("LOOKING_AWAY", "FREQUENT_GLANCES")
TIMED_TYPES = ("TAB_SWITCH", "WINDOW_FOCUS_LOST")

# Event kinds used by older versions of the app, kept so old reports still read correctly
LEGACY_TYPES = {
    "tab_switch": "TAB_SWITCH", "tab_return": "TAB_SWITCH", "screenshot": "SCREENSHOT_ATTEMPT",
    "copy": "COPY_ATTEMPT", "paste": "PASTE_ATTEMPT", "devtools": "DEVTOOLS_ATTEMPT",
    "multiple_faces": "MULTIPLE_FACES", "looking_away": "LOOKING_AWAY", "frequent_glances": "FREQUENT_GLANCES",
}


def get(event_type: str) -> Optional[Dict]:
    return CATALOG.get(LEGACY_TYPES.get(event_type, event_type))


def deduction_for(event_type: str, duration_ms: int, confidence: float, earlier_gaze: int, chars: int = 0) -> float:
    """Marks to deduct for one event. Weak signals and warnings cost nothing."""
    rule = get(event_type)
    if not rule or not rule["deduction"]:
        return 0.0
    if confidence < 0.5:
        return 0.0
    if event_type in TIMED_TYPES and duration_ms < TAB_GRACE_MS:
        return 0.0
    if event_type in GAZE_TYPES and earlier_gaze < FREE_GAZE_WARNINGS:
        return 0.0
    return float(rule["deduction"])


def severity_for(event_type: str, duration_ms: int = 0, chars: int = 0) -> str:
    """Severity can rise with the evidence: a long absence or a large paste is more serious."""
    rule = get(event_type)
    severity = rule["severity"] if rule else "LOW"
    if event_type in TIMED_TYPES:
        if duration_ms < TAB_GRACE_MS:
            return "LOW"
        if duration_ms >= 30_000:
            return "HIGH"
    if event_type == "PASTE_ATTEMPT" and chars >= LARGE_PASTE_CHARS:
        return "HIGH"
    return severity


def public_catalog() -> Dict:
    return {
        "grace_seconds": TAB_GRACE_MS // 1000,
        "free_gaze_warnings": FREE_GAZE_WARNINGS,
        "cap": DEDUCTION_CAP,
        "retention_days": settings.INTEGRITY_RETENTION_DAYS,
        "consent_version": settings.CONSENT_VERSION,
        "events": [{"type": k, **v} for k, v in CATALOG.items()],
    }
