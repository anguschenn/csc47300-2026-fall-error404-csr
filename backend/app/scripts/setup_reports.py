"""Run from backend: python -m app.scripts.setup_reports."""
from app.database import engine
from app.models.profile import Profile  # Register existing foreign-key targets.
from app.models.station import Station
from app.models.report import Report, ReportUpvote
from sqlalchemy import text


def setup_reports():
    # Only create the two new tables; existing tables and data are untouched.
    with engine.begin() as connection:
        Report.__table__.create(connection, checkfirst=True)
        ReportUpvote.__table__.create(connection, checkfirst=True)
        # Access goes through authenticated FastAPI endpoints using the backend DB role.
        # No direct Supabase anon/authenticated access policies are granted.
        connection.execute(text("ALTER TABLE reports ENABLE ROW LEVEL SECURITY"))
        connection.execute(text("ALTER TABLE report_upvotes ENABLE ROW LEVEL SECURITY"))
    print("Report tables are ready.")


if __name__ == "__main__":
    setup_reports()
