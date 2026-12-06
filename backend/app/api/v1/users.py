from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.profile import Profile
from app.schemas.profile import PublicProfileResponse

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
