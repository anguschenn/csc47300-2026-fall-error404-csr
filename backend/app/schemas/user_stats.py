from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class UserStats(BaseModel):
    """Raw counts behind a user's trust score and badges.

    Serialized in camelCase to match the frontend's UserStats type (types/trust.ts).
    """

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    account_age_days: int = 0
    # Incident feed activity (filled in once reports are stored in the database)
    reports_submitted: int = 0
    up_votes_received: int = 0
    # SafeCommute post-trip feedback (filled in once trip ratings exist)
    trip_ratings_positive: int = 0
    trip_ratings_negative: int = 0
