from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.profile import Profile
from app.schemas.profile import PublicProfileResponse
from app.schemas.user_stats import UserStats
from app.trust import get_users_stats

router = APIRouter()


@router.get("/{user_id}/profile", response_model=PublicProfileResponse)
def get_public_profile(
    user_id: UUID,
    db: Session = Depends(get_db),
):
    """
    Public, read-only view of a commuter.

    Only the display name, avatar, and account creation date are exposed.
    Email, real name, home/work stations, and commute data stay private.
    """
    profile = db.get(Profile, user_id)

    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found"
        )

    return PublicProfileResponse(
        id=profile.id,
        display_name=profile.display_name or "Commuter",
        avatar_url=profile.avatar_url,
        created_at=profile.created_at,
    )


@router.get("/{user_id}/stats", response_model=UserStats)
def get_user_stats(user_id: UUID, db: Session = Depends(get_db)):
    """
    Public trust stats for any user: only counts, no personal data,
    so other riders can see someone's badges without signing in.
    """
    stats = get_users_stats(db, [user_id]).get(user_id)
    if stats is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return stats
