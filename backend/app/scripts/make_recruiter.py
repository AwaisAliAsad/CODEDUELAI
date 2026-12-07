"""Give an existing account recruiter access.

    python -m app.scripts.make_recruiter someone@example.com
"""

import sys

from app.core.database import SessionLocal
from app.models.user import User


def main(email: str) -> None:
    with SessionLocal() as db:
        user = db.query(User).filter(User.email == email.lower()).first()
        if not user:
            sys.exit(f"No account with email {email}. Sign up first.")
        user.role = "recruiter"
        db.commit()
        print(f"{user.full_name} ({user.email}) is now a recruiter.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python -m app.scripts.make_recruiter EMAIL")
    main(sys.argv[1])
