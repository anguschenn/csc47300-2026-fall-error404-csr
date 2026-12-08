import type { CommuteMessage, CommuteTrip, CommuteTripCreate, TripRating } from '../types/commuteTrip'

const API_URL = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:8000'

export class LastRiderConfirmationRequired extends Error {}

export class CommuteRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function request<T>(token: string, path = '', options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}/api/v1/commute-trips${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    const detail = body.detail
    if (response.status === 409 && detail?.code === 'last_rider_confirmation_required') {
      throw new LastRiderConfirmationRequired('Confirm cancellation before leaving this commute group.')
    }
    const message = typeof detail === 'string' ? detail : Array.isArray(detail)
      ? detail.map((item: { msg: string }) => item.msg).join(' ')
      : `SafeCommute is unavailable (${response.status}). Please try again.`
    throw new CommuteRequestError(response.status === 401 ? 'Your session expired. Please sign in again.' : message, response.status)
  }
  return response.json() as Promise<T>
}

export const commuteService = {
  list: (token: string) => request<CommuteTrip[]>(token),
  publish: (token: string, trip: CommuteTripCreate) => request<CommuteTrip>(token, '', {
    method: 'POST', body: JSON.stringify(trip),
  }),
  join: (token: string, tripId: string) =>
    request<CommuteTrip>(token, `/${tripId}/membership`, { method: 'PUT' }),
  leave: (token: string, tripId: string, confirmCancellation: boolean) =>
    request<CommuteTrip>(token, `/${tripId}/membership?confirm_cancellation=${confirmCancellation}`, { method: 'DELETE' }),
  update: (token: string, tripId: string, trip: CommuteTripCreate) =>
    request<CommuteTrip>(token, `/${tripId}`, { method: 'PUT', body: JSON.stringify(trip) }),
  cancel: (token: string, tripId: string) =>
    request<CommuteTrip>(token, `/${tripId}/cancel`, { method: 'POST' }),
  listMessages: (token: string, tripId: string, signal: AbortSignal) =>
    request<CommuteMessage[]>(token, `/${tripId}/messages`, { signal, cache: 'no-store' }),
  sendMessage: (token: string, tripId: string, body: string) =>
    request<CommuteMessage>(token, `/${tripId}/messages`, { method: 'POST', body: JSON.stringify({ body }) }),
  listMyRatings: (token: string, tripId: string) =>
    request<TripRating[]>(token, `/${tripId}/ratings`),
  rateCompanion: (token: string, tripId: string, userId: string, positive: boolean) =>
    request<TripRating>(token, `/${tripId}/ratings/${userId}`, { method: 'PUT', body: JSON.stringify({ positive }) }),
}
