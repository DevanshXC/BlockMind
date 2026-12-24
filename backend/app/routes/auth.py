from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.rate_limit import rate_limit_dependency
from app.core.security import create_access_token, hash_password, verify_password
from app.db.session import get_db
from app.models.user import User
from app.schemas.user import TokenResponse, UserLogin, UserRead, UserRegister

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user account",
    dependencies=[Depends(rate_limit_dependency("auth_register", max_requests=40, window_seconds=60))],
)
def register_user(payload: UserRegister, db: Session = Depends(get_db)) -> TokenResponse:
    email_norm = payload.email.strip().lower()
    username_norm = payload.username.strip()

    existing = db.execute(
        select(User).where(
            or_(User.email == email_norm, User.username == username_norm)
        )
    ).scalar_one_or_none()

    if existing is not None:
        detail = (
            "Email is already registered"
            if existing.email == email_norm
            else "Username is already taken"
        )
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)

    user = User(
        username=username_norm,
        email=email_norm,
        hashed_password=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(subject=user.id)
    return TokenResponse(
        access_token=token,
        user=UserRead.model_validate(user),
    )


@router.post(
    "/login",
    response_model=TokenResponse,
    summary="Authenticate user and return JWT access token",
    dependencies=[Depends(rate_limit_dependency("auth_login", max_requests=40, window_seconds=60))],
)
def login_user(payload: UserLogin, db: Session = Depends(get_db)) -> TokenResponse:
    email_norm = payload.email.strip().lower()
    user = db.execute(select(User).where(User.email == email_norm)).scalar_one_or_none()

    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token(subject=user.id)
    return TokenResponse(
        access_token=token,
        user=UserRead.model_validate(user),
    )
