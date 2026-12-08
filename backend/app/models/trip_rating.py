from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, func
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class TripRating(Base):
    __tablename__ = "trip_ratings"
    __table_args__ = (CheckConstraint("rater_id <> ratee_id", name="trip_ratings_not_self"),)

    trip_id = Column(UUID(as_uuid=True), ForeignKey("commute_trips.id", ondelete="CASCADE"), primary_key=True)
    rater_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id"), primary_key=True)
    ratee_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id"), primary_key=True, index=True)
    positive = Column(Boolean, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
