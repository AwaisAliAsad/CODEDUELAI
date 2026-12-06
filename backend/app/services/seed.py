"""Loads the question bank from app/data/questions/*.json and indexes it for RAG."""

import json
from pathlib import Path

from sqlalchemy.orm import Session

from app.models.question import Question
from app.services import rag

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "questions"


def seed_question_bank(db: Session) -> None:
    if db.query(Question).count() == 0:
        for file in sorted(DATA_DIR.glob("*.json")):
            data = json.loads(file.read_text())
            for q in data["questions"]:
                db.add(Question(topic=data["topic"], **q))
        db.commit()

    rag.index_questions(db.query(Question).all())
