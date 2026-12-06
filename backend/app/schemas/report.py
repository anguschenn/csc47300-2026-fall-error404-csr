from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.report import REPORT_DESCRIPTION_MAX

ReportCategory = Literal["delay", "safety", "crowding", "cleanliness", "accessibility", "other"]
ReportSeverity = Literal["low", "medium", "high"]
TrustTierId = Literal["new", "regular", "trusted", "pillar"]


class ReportCreate(BaseModel):
    # The author and station name come from the server, never from the request.
    model_config = ConfigDict(extra="forbid")

    station_id: str = Field(min_length=1, max_length=100)
    line: str | None = Field(default=None, max_length=16)
    category: ReportCategory
    severity: ReportSeverity
    description: str = Field(max_length=REPORT_DESCRIPTION_MAX)

    @field_validator("line", mode="before")
    @classmethod
    def normalize_line(cls, value):
        if isinstance(value, str):
            value = value.strip().upper()
            return value or None
        return value

    @field_validator("description")
    @classmethod
    def require_description(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("Please describe what is happening.")
        return value


class ReportResponse(BaseModel):
    id: UUID
    station_id: str
    station_name: str
    line: str | None = None
    category: ReportCategory
    severity: ReportSeverity
    description: str
    author_id: UUID
    author_name: str
    # Computed on the server from the author's stats (app/trust.py).
    author_trust_tier: TrustTierId
    upvotes: int
    upvoted: bool
    created_at: datetime
