export interface CommutePerson {
  id: string
  display_name: string
}

export interface CommuteTrip {
  id: string
  creator: CommutePerson
  train_line: string | null
  departure_station: { id: string; name: string }
  destination_station: { id: string; name: string }
  meetup_at: string
  meetup_end_at: string
  cancelled_at: string | null
  status: TripStatus
  participants: CommutePerson[]
}

export type TripStatus = 'upcoming' | 'meeting_now' | 'completed' | 'cancelled'

export interface CommuteMessage {
  id: string
  author: { id: string; display_name: string }
  body: string
  created_at: string
}

export interface CommuteTripCreate {
  train_line: string
  departure_station_id: string
  destination_station_id: string
  meetup_at: string
  meetup_end_at: string
}

export interface TripRating {
  user_id: string
  positive: boolean
}
