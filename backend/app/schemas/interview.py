from datetime import datetime
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field

TopicType = Literal["OOP", "DSA", "DBMS", "OS", "CN", "System Design"]
DifficultyType = Literal["Easy", "Medium", "Hard"]


class InterviewSetupRequest(BaseModel):
    topic: TopicType
    difficulty: DifficultyType
    question_count: int = Field(default=3, ge=1, le=5)


class SessionOut(BaseModel):
    session_id: int
    consent_given: bool = False
    monitoring_mode: Optional[str] = None
    liveness_status: Optional[str] = None
    topic: str
    difficulty: str
    question_count: int
    estimated_minutes: int
    status: str
    total_score: Optional[float] = None
    behaviour_weight: int = 50
    created_at: datetime


class WeightsIn(BaseModel):
    """Share of the 100 points given to behaviour; the rest goes to the answers."""
    behaviour_weight: int = Field(..., ge=10, le=90)


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)


class ChatMessage(BaseModel):
    speaker: str  # "AI" or "You"
    text: str
    kind: str
    concept: Optional[str] = None  # set on "weak_concept" and "followup" messages


class ChatState(BaseModel):
    mode: str  # answering | followup | done
    question_index: int
    total: int
    question_id: Optional[int]
    prompt: str = ""


class ChatTurn(BaseModel):
    messages: List[ChatMessage]
    state: ChatState
    evaluation: Optional[Dict] = None


class FacialMetricsIn(BaseModel):
    face_presence_pct: float = Field(..., ge=0, le=100)
    eye_contact_pct: float = Field(..., ge=0, le=100)
    engagement_pct: float = Field(..., ge=0, le=100)
    total_samples: int = Field(default=0, ge=0)


class IntegrityEventIn(BaseModel):
    """One event from the candidate's browser. Severity and deduction are decided on the server."""
    event_type: str = Field(..., max_length=40)
    duration_ms: int = Field(default=0, ge=0, le=3_600_000)
    confidence: Optional[float] = Field(default=None, ge=0, le=1)
    evidence: Dict = Field(default_factory=dict)  # numbers and short labels only, never media


class ConsentIn(BaseModel):
    mode: Literal["full", "accommodated"]
    camera: bool = False
    microphone: bool = False
    browser_monitoring: bool = Field(..., description="Must be true: browser activity is monitored in every mode")
    accommodation_reason: Optional[str] = Field(default=None, max_length=500)


class HeartbeatIn(BaseModel):
    """Live monitoring status shown on the recruiter dashboard."""
    camera: Literal["on", "off", "error", "accommodated"] = "off"
    face_present: bool = False
    face_count: int = Field(default=0, ge=0, le=20)
    looking_at_screen: bool = False
    microphone: Literal["on", "off", "error", "accommodated"] = "off"
    speech: Literal["silent", "candidate", "other", "unknown"] = "unknown"
    visible: bool = True
    focused: bool = True
    fullscreen: bool = False
    identity: Literal["verified", "pending", "mismatch", "off"] = "off"
    behaviour_score: int = Field(default=0, ge=0, le=100)


class LivenessIn(BaseModel):
    status: Literal["passed", "failed", "skipped"]
    details: Dict = Field(default_factory=dict)
