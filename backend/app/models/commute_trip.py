from uuid import uuid4

from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base


class CommuteTrip(Base):
    __tablename__ = "commute_trips"
    __table_args__ = (
        CheckConstraint("departure_station_id <> destination_station_id"),
        CheckConstraint("meetup_end_at > meetup_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    creator_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id"), nullable=False)
    # Nullable only for trips published before line selection was introduced.
    train_line = Column(String(16), nullable=True)
    departure_station_id = Column(String, ForeignKey("stations.id"), nullable=False)
    destination_station_id = Column(String, ForeignKey("stations.id"), nullable=False)
    meetup_at = Column(DateTime(timezone=True), nullable=False, index=True)
    meetup_end_at = Column(DateTime(timezone=True), nullable=False)
    cancelled_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    creator = relationship("Profile")
    departure_station = relationship("Station", foreign_keys=[departure_station_id])
    destination_station = relationship("Station", foreign_keys=[destination_station_id])
    members = relationship("CommuteTripMember", cascade="all, delete-orphan")


class CommuteTripMember(Base):
    __tablename__ = "commute_trip_members"

    trip_id = Column(UUID(as_uuid=True), ForeignKey("commute_trips.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id"), primary_key=True)
    joined_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    profile = relationship("Profile")


class CommuteTripMessage(Base):
    __tablename__ = "commute_trip_messages"
    __table_args__ = (Index("ix_commute_trip_messages_history", "trip_id", "created_at", "id"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    trip_id = Column(UUID(as_uuid=True), ForeignKey("commute_trips.id", ondelete="CASCADE"), nullable=False)
    author_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id"), nullable=False)
    body = Column(String(1000), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)

    author = relationship("Profile")
