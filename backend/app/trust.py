import math
from collections.abc import Iterable
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.profile import Profile
from app.models.report import Report, ReportUpvote
from app.models.trip_rating import TripRating
from app.schemas.user_stats import UserStats

MAX_TRIP_RATINGS = 45
MAX_REPORTING = 35
MAX_ACCOUNT_AGE = 20

TRIP_RATINGS_FOR_FULL_CONFIDENCE = 10
TRIP_RATING_PRIOR_WEIGHT = 4

POINTS_PER_REPORT = 3
POINTS_PER_UPVOTE = 1

DAYS_FOR_FULL_ACCOUNT_AGE = 60

TIERS = (("new", 0), ("regular", 25), ("trusted", 50), ("pillar", 75))


def compute_trust_score(stats: UserStats) -> int:
    positive = max(0, stats.trip_ratings_positive)
    total_ratings = positive + max(0, stats.trip_ratings_negative)
    smoothed_ratio = (positive + TRIP_RATING_PRIOR_WEIGHT * 0.5) / (total_ratings + TRIP_RATING_PRIOR_WEIGHT)
    confidence = min(1, total_ratings / TRIP_RATINGS_FOR_FULL_CONFIDENCE)
    trip_ratings = MAX_TRIP_RATINGS * smoothed_ratio * confidence

    reporting = min(
        MAX_REPORTING,
        max(0, stats.reports_submitted) * POINTS_PER_REPORT + max(0, stats.up_votes_received) * POINTS_PER_UPVOTE,
    )

    account_age = MAX_ACCOUNT_AGE * min(1, max(0, stats.account_age_days) / DAYS_FOR_FULL_ACCOUNT_AGE)

    raw = min(100, max(0, trip_ratings + reporting + account_age))
    return math.floor(raw + 0.5)


def trust_tier(score: int) -> str:
    tier = TIERS[0][0]
    for tier_id, minimum in TIERS:
        if score >= minimum:
            tier = tier_id
    return tier


def get_users_stats(db: Session, user_ids: Iterable[UUID]) -> dict[UUID, UserStats]:
    """Stats for several users in four queries. Users without a profile are left out."""
    ids = set(user_ids)
    if not ids:
        return {}

    now = datetime.now(timezone.utc)
    created = db.query(Profile.id, Profile.created_at).filter(Profile.id.in_(ids)).all()

    reports = dict(
        db.query(Report.author_id, func.count(Report.id))
        .filter(Report.author_id.in_(ids))
        .group_by(Report.author_id)
        .all()
    )

    upvotes = dict(
        db.query(Report.author_id, func.count(ReportUpvote.user_id))
        .join(ReportUpvote, ReportUpvote.report_id == Report.id)
        .filter(Report.author_id.in_(ids))
        .group_by(Report.author_id)
        .all()
    )

    ratings = {
        ratee_id: (positive, negative)
        for ratee_id, positive, negative in db.query(
            TripRating.ratee_id,
            func.count().filter(TripRating.positive.is_(True)),
            func.count().filter(TripRating.positive.is_(False)),
        )
        .filter(TripRating.ratee_id.in_(ids))
        .group_by(TripRating.ratee_id)
        .all()
    }

    return {
        user_id: UserStats(
            account_age_days=max(0, (now - created_at).days) if created_at else 0,
            reports_submitted=reports.get(user_id, 0),
            up_votes_received=upvotes.get(user_id, 0),
            trip_ratings_positive=ratings.get(user_id, (0, 0))[0],
            trip_ratings_negative=ratings.get(user_id, (0, 0))[1],
        )
        for user_id, created_at in created
    }

def get_trust_tiers(db: Session, user_ids: Iterable[UUID]) -> dict[UUID, str]:
    return {
        user_id: trust_tier(compute_trust_score(stats))
        for user_id, stats in get_users_stats(db, user_ids).items()
    }
