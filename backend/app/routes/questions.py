"""Question bank API (Module 11, admin side)."""

from typing import List, Optional

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.question import Question
from app.schemas.question import QuestionCreate, QuestionOut
from app.services import rag

router = APIRouter(prefix="/api/questions", tags=["Question Bank"])


@router.get("", response_model=List[QuestionOut])
def list_questions(topic: Optional[str] = None, difficulty: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(Question)
    if topic:
        query = query.filter(Question.topic == topic)
    if difficulty:
        query = query.filter(Question.difficulty == difficulty)
    return query.order_by(Question.id).all()


@router.post("", response_model=QuestionOut, status_code=status.HTTP_201_CREATED)
def create_question(payload: QuestionCreate, db: Session = Depends(get_db)):
    """Add a question and index its reference answer and concepts for RAG."""
    data = payload.model_dump()
    question = Question(**data)
    db.add(question)
    db.commit()
    db.refresh(question)
    rag.index_questions(db.query(Question).all())
    return question
