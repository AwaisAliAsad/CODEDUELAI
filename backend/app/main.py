from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.core.database import Base, SessionLocal, add_missing_columns, engine
from app.models import evaluation, interview, question, user  # noqa: F401  (registers tables)
from app.routes import auth, interview as interview_routes, questions, recruiter
from app.services import llm, rag
from app.services.integrity import service as integrity_service
from app.services.seed import seed_question_bank

# Create tables, load the question bank and build the RAG index
Base.metadata.create_all(bind=engine)
add_missing_columns()
with SessionLocal() as db:
    seed_question_bank(db)
    integrity_service.upgrade_legacy_events(db)  # events saved by the earlier version
    integrity_service.purge_expired(db)          # data retention policy (INTEGRITY_RETENTION_DAYS)
# Load the embedding model and vector store now, so the candidate's first answer is not slow
rag.embed(["warm up"])
rag.retrieve("warm up", "DBMS", "followup", k=1)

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

Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")  # profile pictures

app.include_router(auth.router)
app.include_router(interview_routes.router)
app.include_router(questions.router)
app.include_router(recruiter.router)


@app.get("/health", tags=["System"])
def health_check():
    return {"status": "ok", "service": "CodeDuel AI Backend", "nova_llm": llm.status()}
