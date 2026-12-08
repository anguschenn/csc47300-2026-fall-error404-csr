from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class UserStats(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    account_age_days: int = 0
    reports_submitted: int = 0
    up_votes_received: int = 0
    trip_ratings_positive: int = 0
    trip_ratings_negative: int = 0
