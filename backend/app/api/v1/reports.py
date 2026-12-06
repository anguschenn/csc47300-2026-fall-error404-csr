from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.api.v1.commute_trips import commuter_profile, person
from app.auth import get_current_user, get_optional_user
from app.database import get_db
from app.models.report import Report, ReportUpvote
from app.models.station import Station
from app.schemas.profile import CurrentUser
from app.schemas.report import ReportCreate, ReportResponse
from app.trust import get_trust_tiers

router = APIRouter()

# README lifecycle: reports leave the feed after 24 hours. They stay in the
# database so they still count toward the author's badges.
FEED_WINDOW = timedelta(hours=24)
FEED_LIMIT = 200


def _with_relations(query):
    return query.options(
        selectinload(Report.author),
        selectinload(Report.station),
        selectinload(Report.upvotes),
    )


def report_response(report: Report, viewer_id: Optional[str], tiers: dict[UUID, str]) -> dict:
    return {
        "id": report.id,
        "station_id": report.station_id,
        "station_name": report.station.name,
        "line": report.line,
        "category": report.category,
        "severity": report.severity,
        "description": report.description,
        "author_id": report.author_id,
        "author_name": person(report.author)["display_name"],
        "author_trust_tier": tiers.get(report.author_id, "new"),
        "upvotes": len(report.upvotes),
        "upvoted": bool(viewer_id) and any(str(u.user_id) == viewer_id for u in report.upvotes),
        "created_at": report.created_at,
    }


def load_report(report_id: UUID, db: Session) -> Report:
    report = _with_relations(db.query(Report)).filter(Report.id == report_id).first()
    if not report:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That report no longer exists.")
    return report


def single_response(report_id: UUID, viewer_id: str, db: Session) -> dict:
    report = load_report(report_id, db)
    return report_response(report, viewer_id, get_trust_tiers(db, [report.author_id]))


@router.get("", response_model=list[ReportResponse])
def list_reports(
    viewer: Optional[CurrentUser] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Reports from the last 24 hours, newest first. Anyone can read them."""
    since = datetime.now(timezone.utc) - FEED_WINDOW
    reports = (
        _with_relations(db.query(Report))
        .filter(Report.created_at >= since)
        .order_by(Report.created_at.desc())
        .limit(FEED_LIMIT)
        .all()
    )
    viewer_id = viewer.id if viewer else None
    tiers = get_trust_tiers(db, {r.author_id for r in reports})
    return [report_response(r, viewer_id, tiers) for r in reports]


@router.post("", response_model=ReportResponse, status_code=status.HTTP_201_CREATED)
def create_report(
    data: ReportCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    station = db.get(Station, data.station_id)
    if not station:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That station no longer exists.")
    if data.line and data.line not in {l.strip().upper() for l in (station.lines or [])}:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            f"{station.name} is not served by the {data.line} train.",
        )

    author = commuter_profile(current_user, db)
    report = Report(author_id=author.id, **data.model_dump())
    db.add(report)
    db.commit()
    return single_response(report.id, current_user.id, db)


@router.put("/{report_id}/upvote", response_model=ReportResponse)
def add_upvote(
    report_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = load_report(report_id, db)
    if str(report.author_id) == current_user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot upvote your own report.")

    voter = commuter_profile(current_user, db)
    # Upvoting twice is a no-op, even if two requests race.
    db.execute(
        insert(ReportUpvote)
        .values(report_id=report.id, user_id=voter.id)
        .on_conflict_do_nothing(index_elements=["report_id", "user_id"])
    )
    db.commit()
    db.expire_all()
    return single_response(report_id, current_user.id, db)


@router.delete("/{report_id}/upvote", response_model=ReportResponse)
def remove_upvote(
    report_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    load_report(report_id, db)
    db.query(ReportUpvote).filter(
        ReportUpvote.report_id == report_id,
        ReportUpvote.user_id == UUID(current_user.id),
    ).delete(synchronize_session=False)
    db.commit()
    db.expire_all()
    return single_response(report_id, current_user.id, db)
