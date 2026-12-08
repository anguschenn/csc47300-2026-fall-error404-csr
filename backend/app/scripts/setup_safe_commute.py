from sqlalchemy import text
from app.database import engine
from app.models.profile import Profile 
from app.models.station import Station
from app.models.commute_trip import CommuteTrip, CommuteTripMember, CommuteTripMessage
from app.models.trip_rating import TripRating


def setup_safe_commute():
    with engine.begin() as connection:
        CommuteTrip.__table__.create(connection, checkfirst=True)
        CommuteTripMember.__table__.create(connection, checkfirst=True)
        CommuteTripMessage.__table__.create(connection, checkfirst=True)
        TripRating.__table__.create(connection, checkfirst=True)
        connection.execute(text("ALTER TABLE commute_trips ADD COLUMN IF NOT EXISTS train_line VARCHAR(16)"))
        connection.execute(text("ALTER TABLE commute_trips ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ"))
        connection.execute(text("ALTER TABLE commute_trips ENABLE ROW LEVEL SECURITY"))
        connection.execute(text("ALTER TABLE commute_trip_members ENABLE ROW LEVEL SECURITY"))
        connection.execute(text("ALTER TABLE commute_trip_messages ENABLE ROW LEVEL SECURITY"))
        connection.execute(text("ALTER TABLE trip_ratings ENABLE ROW LEVEL SECURITY"))
    print("SafeCommute tables are ready.")


if __name__ == "__main__":
    setup_safe_commute()
