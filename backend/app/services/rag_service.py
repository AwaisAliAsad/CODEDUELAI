from typing import Dict, List

import chromadb
from sentence_transformers import SentenceTransformer

_CHROMA_PATH = "./chroma_db"
_COLLECTION_NAME = "reference_answers"

_client = None
_collection = None
_embedder = None


def _get_embedder() -> SentenceTransformer:
    """Lazy-load the local SentenceTransformer model once."""
    global _embedder
    if _embedder is None:
        _embedder = SentenceTransformer("all-MiniLM-L6-v2")
    return _embedder


def _get_collection():
    """Lazy-load the persistent ChromaDB collection with cosine similarity."""
    global _client, _collection
    if _collection is None:
        _client = chromadb.PersistentClient(path=_CHROMA_PATH)
        _collection = _client.get_or_create_collection(
            name=_COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )
    return _collection


def index_reference_answer(question_id: int, topic: str, reference_answer: str) -> None:
    """Store or update a question's reference answer embedding in ChromaDB."""
    collection = _get_collection()
    embedder = _get_embedder()
    embedding = embedder.encode(reference_answer).tolist()

    collection.upsert(
        ids=[f"q_{question_id}"],
        embeddings=[embedding],
        documents=[reference_answer],
        metadatas=[{"question_id": question_id, "topic": topic}],
    )


def _compute_concept_coverage(key_concepts: List[str], student_answer: str) -> Dict[str, object]:
    """Check which key concepts appear in the student's answer."""
    answer_lower = student_answer.lower()
    covered: List[str] = []
    missing: List[str] = []

    for concept in key_concepts:
        concept_lower = concept.lower()
        tokens = [t for t in concept_lower.split() if len(t) > 2]
        if concept_lower in answer_lower or (
            tokens and all(token in answer_lower for token in tokens)
        ):
            covered.append(concept)
        else:
            missing.append(concept)

    total = len(key_concepts)
    coverage_score = round((len(covered) / total) * 100, 1) if total > 0 else 0.0
    return {
        "concept_coverage_score": coverage_score,
        "covered_concepts": covered,
        "missing_concepts": missing,
    }


def evaluate_answer(
    question_id: int,
    topic: str,
    reference_answer: str,
    key_concepts: List[str],
    student_answer: str,
) -> Dict[str, object]:
    """
    Steps 7 & 8:
    - Embed student answer and query ChromaDB against the reference answer.
    - Compute semantic similarity (0-100) and concept coverage (0-100).
    """
    index_reference_answer(question_id, topic, reference_answer)

    collection = _get_collection()
    embedder = _get_embedder()
    student_embedding = embedder.encode(student_answer).tolist()

    result = collection.query(
        query_embeddings=[student_embedding],
        n_results=1,
        where={"question_id": question_id},
    )

    distances = result.get("distances", [[]])[0]
    cosine_distance = distances[0] if distances else 1.0
    similarity = max(0.0, min(1.0, 1.0 - cosine_distance))
    similarity_score = round(similarity * 100, 1)

    coverage = _compute_concept_coverage(key_concepts, student_answer)

    return {
        "similarity_score": similarity_score,
        "concept_coverage_score": coverage["concept_coverage_score"],
        "covered_concepts": coverage["covered_concepts"],
        "missing_concepts": coverage["missing_concepts"],
    }
