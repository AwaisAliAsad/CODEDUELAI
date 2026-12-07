"""
Encryption for sensitive data stored in the database (integrity evidence,
recruiter notes, accommodation reasons). Uses Fernet (AES 128 + HMAC).

The key comes from INTEGRITY_KEY in .env, or is derived from SECRET_KEY.
Change both in production.
"""

import base64
import hashlib
import json
from functools import lru_cache
from typing import Any, Optional

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings


@lru_cache
def _fernet() -> Fernet:
    secret = settings.INTEGRITY_KEY or settings.SECRET_KEY
    key = base64.urlsafe_b64encode(hashlib.sha256(f"codeduel-integrity:{secret}".encode()).digest())
    return Fernet(key)


def encrypt(text: Optional[str]) -> Optional[str]:
    if text is None or text == "":
        return None
    return _fernet().encrypt(text.encode()).decode()


def decrypt(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        return None  # wrong key: never crash the report


def encrypt_json(data: Any) -> Optional[str]:
    return encrypt(json.dumps(data)) if data else None


def decrypt_json(token: Optional[str]) -> Any:
    text = decrypt(token)
    return json.loads(text) if text else {}
