from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models.commute_trip import CommuteTrip, CommuteTripMember, CommuteTripMessage
from app.models.profile import Profile
from app.models.station import Station
from app.models.trip_rating import TripRating
from app.schemas.commute_trip import (
    CommuteMessageCreate, CommuteMessageResponse, CommuteTripCreate, CommuteTripResponse,
    TripRatingInput, TripRatingResponse,
)
from app.schemas.profile import CurrentUser

router = APIRouter()


def commuter_profile(current_user, db):
    user_id = UUID(current_user.id)
    profile = db.get(Profile, user_id)
    if profile is None:
        metadata = current_user.user_metadata or {}
        profile = Profile(
            id=user_id,
            email=current_user.email or f"{user_id}@unknown.com",
            display_name=metadata.get("display_name") or metadata.get("full_name") or metadata.get("name") or "Commuter",
            full_name=metadata.get("full_name") or metadata.get("name"),
        )
        db.add(profile)
        db.flush()
    return profile


def person(profile):
    return {"id": profile.id, "display_name": profile.display_name or profile.full_name or "Commuter"}


def trip_status(trip, now=None):
    now = now or datetime.now(timezone.utc)
    if trip.cancelled_at is not None:
        return "cancelled"
    if now >= trip.meetup_end_at:
        return "completed"
    if now >= trip.meetup_at:
        return "meeting_now"
    return "upcoming"


def validate_trip_stations(data, db):
    for station_id in (data.departure_station_id, data.destination_station_id):
        station = db.get(Station, station_id)
        if not station:
            raise HTTPException(400, "One of the selected stations no longer exists.")
        if data.train_line not in {line.strip().upper() for line in (station.lines or [])}:
            raise HTTPException(400, f"{station.name} is not served by the {data.train_line} train. Choose both stations on the selected line.")


def creator_trip(trip_id, current_user, db):
    trip = db.query(CommuteTrip).filter(CommuteTrip.id == trip_id).with_for_update().first()
    if not trip:
        raise HTTPException(404, "Trip not found.")
    if str(trip.creator_id) != current_user.id:
        raise HTTPException(403, "Only the trip creator can edit or cancel this trip.")
    return trip


def trip_response(trip):
    return {
        "id": trip.id,
        "creator": person(trip.creator),
        "train_line": trip.train_line,
        "departure_station": trip.departure_station,
        "destination_station": trip.destination_station,
        "meetup_at": trip.meetup_at,
        "meetup_end_at": trip.meetup_end_at,
        "cancelled_at": trip.cancelled_at,
        "status": trip_status(trip),
        "participants": [person(member.profile) for member in sorted(
            trip.members, key=lambda member: (member.joined_at, str(member.user_id))
        )],
    }


@router.get("", response_model=list[CommuteTripResponse])
def list_trips(
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trips = db.query(CommuteTrip).options(
        selectinload(CommuteTrip.creator),
        selectinload(CommuteTrip.departure_station),
        selectinload(CommuteTrip.destination_station),
        selectinload(CommuteTrip.members).selectinload(CommuteTripMember.profile),
    ).order_by(
        CommuteTrip.meetup_at, CommuteTrip.id
    ).all()
    return [trip_response(trip) for trip in trips]


@router.post("", response_model=CommuteTripResponse, status_code=201)
def publish_trip(
    data: CommuteTripCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    validate_trip_stations(data, db)
    profile = commuter_profile(current_user, db)
    trip = CommuteTrip(creator_id=profile.id, **data.model_dump())
    db.add(trip)
    db.flush()
    # Publishing automatically joins the creator to their commute group.
    db.add(CommuteTripMember(trip_id=trip.id, user_id=profile.id))
    db.commit()
    db.refresh(trip)
    return trip_response(trip)


@router.put("/{trip_id}", response_model=CommuteTripResponse)
def update_trip(
    trip_id: UUID,
    data: CommuteTripCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trip = creator_trip(trip_id, current_user, db)
    if trip_status(trip) != "upcoming":
        raise HTTPException(409, "Only upcoming trips can be edited. Refresh to see this trip's current status.")
    validate_trip_stations(data, db)
    for field, value in data.model_dump().items():
        setattr(trip, field, value)
    db.commit()
    db.refresh(trip)
    return trip_response(trip)


@router.post("/{trip_id}/cancel", response_model=CommuteTripResponse)
def cancel_trip(
    trip_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trip = creator_trip(trip_id, current_user, db)
    if trip_status(trip) == "completed":
        raise HTTPException(409, "Completed trips cannot be cancelled.")
    if trip.cancelled_at is None:
        trip.cancelled_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(trip)
    return trip_response(trip)


def change_membership(trip_id, current_user, db, joining, confirm_cancellation=True):
    profile = commuter_profile(current_user, db)
    # Serialize joins and leaves so the final rider's removal and cancellation are atomic.
    trip = db.query(CommuteTrip).filter(CommuteTrip.id == trip_id).with_for_update().first()
    if not trip:
        raise HTTPException(404, "Trip not found.")
    if trip.cancelled_at is not None:
        raise HTTPException(409, "This trip has been cancelled. Membership is closed.")
    if trip.meetup_end_at <= datetime.now(timezone.utc):
        raise HTTPException(409, "This meetup window has ended. Refresh the trip list.")
    member = db.get(CommuteTripMember, (trip.id, profile.id))
    if joining and not member:
        db.add(CommuteTripMember(trip_id=trip.id, user_id=profile.id))
    elif not joining and member:
        another_rider = db.query(CommuteTripMember.user_id).filter(
            CommuteTripMember.trip_id == trip.id,
            CommuteTripMember.user_id != profile.id,
        ).first()
        if another_rider is None:
            if not confirm_cancellation:
                raise HTTPException(409, detail={"code": "last_rider_confirmation_required"})
            trip.cancelled_at = datetime.now(timezone.utc)
        db.delete(member)
    db.commit()
    db.refresh(trip)
    return trip_response(trip)


@router.put("/{trip_id}/membership", response_model=CommuteTripResponse)
def join_trip(
    trip_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return change_membership(trip_id, current_user, db, joining=True)


@router.delete("/{trip_id}/membership", response_model=CommuteTripResponse)
def leave_trip(
    trip_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    confirm_cancellation: bool = True,
):
    return change_membership(trip_id, current_user, db, joining=False, confirm_cancellation=confirm_cancellation)


def chat_trip(trip_id, user_id, db, writing=False):
    # Coordinate with membership changes so a concurrent leave cannot bypass the access check.
    trip = db.get(CommuteTrip, trip_id, with_for_update={"read": not writing})
    if not trip:
        raise HTTPException(404, "Trip not found.")
    if not db.get(CommuteTripMember, (trip_id, user_id)):
        raise HTTPException(403, "Only current riders can access this group chat.")
    return trip


def message_response(message):
    return {
        "id": message.id,
        "author": {"id": message.author.id, "display_name": message.author.display_name or "Commuter"},
        "body": message.body,
        "created_at": message.created_at,
    }


@router.get("/{trip_id}/messages", response_model=list[CommuteMessageResponse])
def list_messages(
    trip_id: UUID,
    response: Response,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat_trip(trip_id, UUID(current_user.id), db)
    messages = db.query(CommuteTripMessage).options(
        selectinload(CommuteTripMessage.author),
    ).filter_by(trip_id=trip_id).order_by(CommuteTripMessage.created_at, CommuteTripMessage.id).all()
    response.headers["Cache-Control"] = "no-store"
    return [message_response(message) for message in messages]


@router.post("/{trip_id}/messages", response_model=CommuteMessageResponse, status_code=201)
def send_message(
    trip_id: UUID,
    data: CommuteMessageCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = UUID(current_user.id)
    trip = chat_trip(trip_id, user_id, db, writing=True)
    now = datetime.now(timezone.utc)
    if trip_status(trip, now) in {"completed", "cancelled"}:
        raise HTTPException(409, "This group chat is read-only.")
    message = CommuteTripMessage(trip_id=trip_id, author_id=user_id, body=data.body, created_at=now)
    db.add(message)
    db.flush()
    result = message_response(message)
    db.commit()
    return result

def rating_trip(trip_id, rater_id, db):
    trip = db.get(CommuteTrip, trip_id)
    if not trip:
        raise HTTPException(404, "Trip not found.")
    if not db.get(CommuteTripMember, (trip_id, rater_id)):
        raise HTTPException(403, "Only riders on this trip can rate their companions.")
    return trip


@router.get("/{trip_id}/ratings", response_model=list[TripRatingResponse])
def list_my_ratings(
    trip_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """The ratings the signed-in rider has given on this trip."""
    rater_id = UUID(current_user.id)
    rating_trip(trip_id, rater_id, db)
    ratings = db.query(TripRating).filter_by(trip_id=trip_id, rater_id=rater_id).all()
    return [{"user_id": r.ratee_id, "positive": r.positive} for r in ratings]


@router.put("/{trip_id}/ratings/{user_id}", response_model=TripRatingResponse)
def rate_companion(
    trip_id: UUID,
    user_id: UUID,
    data: TripRatingInput,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Rate a companion after the trip ends. Rating again replaces the earlier rating."""
    rater_id = UUID(current_user.id)
    trip = rating_trip(trip_id, rater_id, db)
    status = trip_status(trip)
    if status == "cancelled":
        raise HTTPException(409, "Cancelled trips can't be rated.")
    if status != "completed":
        raise HTTPException(409, "You can rate your companions once the trip has ended.")
    if user_id == rater_id:
        raise HTTPException(400, "You can't rate yourself.")
    if not db.get(CommuteTripMember, (trip_id, user_id)):
        raise HTTPException(404, "That rider wasn't on this trip.")

    db.execute(
        insert(TripRating)
        .values(trip_id=trip_id, rater_id=rater_id, ratee_id=user_id, positive=data.positive)
        .on_conflict_do_update(
            index_elements=["trip_id", "rater_id", "ratee_id"],
            set_={"positive": data.positive},
        )
    )
    db.commit()
    return {"user_id": user_id, "positive": data.positive}
