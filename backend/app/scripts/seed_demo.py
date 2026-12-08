import argparse
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from app.database import SessionLocal
from app.models.profile import Profile
from app.models.commute_trip import CommuteTrip, CommuteTripMember
from app.models.report import Report, ReportUpvote
from app.models.station import Station
from app.models.trip_rating import TripRating
from app.trust import compute_trust_score, get_users_stats, trust_tier

# This file seeds a dedicated demo account with reports, trips and ratings. It can also reset the account by removing all seeded data.

VOTER_EMAIL_DOMAIN = "demo-rider.metropulse.invalid"
VOTER_COUNT = 12
ACCOUNT_AGE_DAYS = 120

TRIPS = [(2, 3), (5, 3), (9, 2)]
TRIP_LINE = "1"

REPORTS = [
    ("127", "1", "delay", "medium", "Uptown 1 holding at the platform, conductor says signal problems.", 24 * 2, 2),
    ("635", "6", "accessibility", "high", "Elevator to the downtown 4/5/6 platform is out. Use the 16 St entrance.", 24 * 4, 3),
    ("R31", "R", "crowding", "medium", "Platform packed after the game let out, expect to wait 2-3 trains.", 24 * 6, 1),
    ("G14", "E", "safety", "high", "Person acting erratically on the Manhattan-bound E platform. Agent notified.", 24 * 9, 2),
    ("A15", "A", "cleanliness", "low", "Spill near the downtown A/C stairs, mind your step.", 24 * 11, 1),
    ("127", None, "other", "low", "Turnstiles by the 7th Ave exit are all down to one working gate.", 24 * 14, 1),
    ("635", "L", "delay", "medium", "L trains running every 12 minutes, much longer than posted.", 24 * 17, 2),
    ("R31", None, "accessibility", "medium", "Escalator to the street level is stopped, stairs only.", 24 * 20, 1),
    ("G14", "7", "crowding", "high", "Rush hour 7 trains too full to board, skipped two in a row.", 24 * 24, 1),
    ("A15", "C", "delay", "low", "Downtown C running local-only slow, about 5 minutes behind.", 24 * 28, 1),
    ("127", "2", "delay", "medium", "Downtown 2 stuck between stations, announcements say about 10 minutes.", 0.75, 2),
    ("635", None, "cleanliness", "low", "Uptown side has a big puddle by the stairs from the rain.", 0.3, 1),
]


def find_account(db, email):
    profile = db.query(Profile).filter(Profile.email == email).first()
    if profile is None:
        raise SystemExit(f"No profile with email {email}. Sign up in the app and sign in once first.")
    return profile


def reset(db, account):
    voter_ids = [p.id for p in db.query(Profile.id).filter(Profile.email.like(f"%@{VOTER_EMAIL_DOMAIN}"))]
    removed_reports = db.query(Report).filter(Report.author_id == account.id).delete(synchronize_session=False)
    removed_trips = db.query(CommuteTrip).filter(CommuteTrip.creator_id == account.id).delete(synchronize_session=False)
    if voter_ids:
        db.query(ReportUpvote).filter(ReportUpvote.user_id.in_(voter_ids)).delete(synchronize_session=False)
        db.query(TripRating).filter(TripRating.rater_id.in_(voter_ids)).delete(synchronize_session=False)
        db.query(CommuteTripMember).filter(CommuteTripMember.user_id.in_(voter_ids)).delete(synchronize_session=False)
        db.query(Profile).filter(Profile.id.in_(voter_ids)).delete(synchronize_session=False)
    db.commit()
    print(f"Removed {removed_reports} reports, {removed_trips} trips and {len(voter_ids)} demo voter profiles.")


def seed(db, account):
    now = datetime.now(timezone.utc)

    account.created_at = now - timedelta(days=ACCOUNT_AGE_DAYS)

    voters = [
        Profile(
            id=uuid4(),
            email=f"rider{i}@{VOTER_EMAIL_DOMAIN}",
            display_name=f"Demo Rider {i}",
            created_at=now - timedelta(days=30),
        )
        for i in range(1, VOTER_COUNT + 1)
    ]
    db.add_all(voters)
    db.flush() 

    stations = {s.id: s for s in db.query(Station).filter(Station.id.in_({r[0] for r in REPORTS}))}
    upvote_total = 0
    for i, (station_id, line, category, severity, description, hours_ago, upvotes) in enumerate(REPORTS):
        station = stations.get(station_id)
        if station is None:
            print(f"Skipping a report: station {station_id} not found.")
            continue
        if line and line not in (station.lines or []):
            line = None  
        report = Report(
            id=uuid4(),
            author_id=account.id,
            station_id=station_id,
            line=line,
            category=category,
            severity=severity,
            description=description,
            created_at=now - timedelta(hours=hours_ago),
        )
        db.add(report)
        for j in range(upvotes):
            voter = voters[(i + j) % VOTER_COUNT]
            db.add(ReportUpvote(report_id=report.id, user_id=voter.id, created_at=report.created_at))
        upvote_total += upvotes

    rating_total = seed_trips(db, account, voters, now)
    db.commit()

    stats = get_users_stats(db, [account.id])[account.id]
    score = compute_trust_score(stats)
    print(
        f"Seeded {stats.reports_submitted} reports, {upvote_total} upvotes and {rating_total} trip ratings. "
        f"Account age {stats.account_age_days} days -> score {score}, tier {trust_tier(score)}."
    )


def seed_trips(db, account, voters, now):
    """Completed trips where companions rated the demo account. Returns the rating count."""
    stops = (
        db.query(Station)
        .filter(Station.lines.any(TRIP_LINE))
        .order_by(Station.id)
        .limit(2)
        .all()
    )
    if len(stops) < 2:
        print(f"Skipping trips: fewer than two stations on the {TRIP_LINE} line.")
        return 0

    total = 0
    for i, (days_ago, raters) in enumerate(TRIPS):
        meetup = now - timedelta(days=days_ago)
        trip = CommuteTrip(
            id=uuid4(),
            creator_id=account.id,
            train_line=TRIP_LINE,
            departure_station_id=stops[i % 2].id,
            destination_station_id=stops[(i + 1) % 2].id,
            meetup_at=meetup,
            meetup_end_at=meetup + timedelta(minutes=20),
            created_at=meetup - timedelta(hours=3),
        )
        db.add(trip)
        db.flush()
        companions = [voters[(i * 3 + j) % len(voters)] for j in range(raters)]
        db.add(CommuteTripMember(trip_id=trip.id, user_id=account.id, joined_at=trip.created_at))
        for companion in companions:
            db.add(CommuteTripMember(trip_id=trip.id, user_id=companion.id, joined_at=trip.created_at))
            db.add(TripRating(trip_id=trip.id, rater_id=companion.id, ratee_id=account.id, positive=True))
        total += raters
    return total


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--email", required=True, help="Email of the dedicated demo account")
    parser.add_argument("--reset", action="store_true", help="Remove seeded data and stop")
    parser.add_argument("--force", action="store_true", help="Allow an email without 'demo' in it")
    args = parser.parse_args()

    if "demo" not in args.email.lower() and not args.force:
        raise SystemExit("This deletes the account's reports. Use a demo account, or pass --force.")

    db = SessionLocal()
    try:
        account = find_account(db, args.email)
        reset(db, account) 
        if not args.reset:
            seed(db, account)
    finally:
        db.close()


if __name__ == "__main__":
    main()
