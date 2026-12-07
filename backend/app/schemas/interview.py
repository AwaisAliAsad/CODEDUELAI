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
    topic: str
    difficulty: str
    question_count: int
    estimated_minutes: int
    status: str
    total_score: Optional[float] = None
    created_at: datetime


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


class IntegrityIn(BaseModel):
    kind: Literal[
        "tab_switch", "screenshot", "copy", "paste", "devtools",
        "multiple_faces", "looking_away", "frequent_glances",
    ]
    duration_ms: int = Field(default=0, ge=0, le=3_600_000)
