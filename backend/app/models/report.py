from uuid import uuid4

from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base

# Keep in sync with REPORT_CATEGORIES / REPORT_SEVERITIES in frontend/src/types/report.ts
REPORT_CATEGORIES = ("delay", "safety", "crowding", "cleanliness", "accessibility", "other")
REPORT_SEVERITIES = ("low", "medium", "high")
REPORT_DESCRIPTION_MAX = 280


def _in_list(column, values):
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class Report(Base):
    __tablename__ = "reports"
    __table_args__ = (
        CheckConstraint(_in_list("category", REPORT_CATEGORIES), name="reports_category_check"),
        CheckConstraint(_in_list("severity", REPORT_SEVERITIES), name="reports_severity_check"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    # Reports are never deleted: the feed only shows recent ones, but badge counts use all of them.
    author_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id"), nullable=False, index=True)
    station_id = Column(String, ForeignKey("stations.id"), nullable=False, index=True)
    line = Column(String(16), nullable=True)  # Null means the report covers the whole station
    category = Column(String(32), nullable=False)
    severity = Column(String(16), nullable=False)
    description = Column(String(REPORT_DESCRIPTION_MAX), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)

    author = relationship("Profile")
    station = relationship("Station")
    upvotes = relationship("ReportUpvote", cascade="all, delete-orphan")


class ReportUpvote(Base):
    __tablename__ = "report_upvotes"

    # Composite primary key: one upvote per user per report.
    report_id = Column(UUID(as_uuid=True), ForeignKey("reports.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id"), primary_key=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
