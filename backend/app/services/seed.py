"""Loads the question bank from app/data/questions/*.json and indexes it for RAG."""

import json
from pathlib import Path

from sqlalchemy.orm import Session

from app.models.question import Question
from app.services import rag

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "questions"


def seed_question_bank(db: Session) -> None:
    existing = {(q.topic, q.prompt): q for q in db.query(Question).all()}
    for file in sorted(DATA_DIR.glob("*.json")):
        data = json.loads(file.read_text())
        for q in data["questions"]:
            row = existing.get((data["topic"], q["prompt"]))
            if row is None:
                db.add(Question(topic=data["topic"], **q))
            elif row.concepts != q["concepts"]:
                row.concepts = q["concepts"]  # keep aliases and notes in step with the JSON files
    db.commit()

    rag.index_questions(db.query(Question).all())
