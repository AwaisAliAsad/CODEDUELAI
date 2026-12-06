from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.database import Base, SessionLocal, engine
from app.models import evaluation, interview, question, user  # noqa: F401  (registers tables)
from app.routes import auth, interview as interview_routes, questions
from app.services.seed import seed_question_bank

# Create tables, load the question bank and build the RAG index
Base.metadata.create_all(bind=engine)
with SessionLocal() as db:
    seed_question_bank(db)

app = FastAPI(
    title="CodeDuel AI API",
    description="AI interview platform: RAG based interviewer and rubric scoring",
    version="0.3.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL, "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(interview_routes.router)
app.include_router(questions.router)


@app.get("/health", tags=["System"])
def health_check():
    return {"status": "ok", "service": "CodeDuel AI Backend"}
