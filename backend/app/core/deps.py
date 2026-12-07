from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.user import User

bearer_scheme = HTTPBearer()


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Extract and validate the logged-in user from the Bearer JWT token."""
    user_id = decode_access_token(credentials.credentials)
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        )

    user = db.query(User).filter(User.id == int(user_id)).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found.",
        )
    return user


RECRUITER_ROLES = ("recruiter", "admin")


def require_recruiter(user: User = Depends(get_current_user)) -> User:
    """Only recruiters and admins may see integrity evidence."""
    if user.role not in RECRUITER_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Recruiter access only.")
    return user
