import { useEffect, useState } from 'react'
import { commuteService } from '../services/commuteService'
import type { CommuteTrip } from '../types/commuteTrip'
import './RateCompanions.css'

// This component allows a user to rate their companions after a commute trip.
export function RateCompanions({ trip, token, userId }: { trip: CommuteTrip; token: string; userId: string }) {
  const companions = trip.participants.filter((p) => p.id !== userId)
  const [ratings, setRatings] = useState<Record<string, boolean>>({})
  const [loaded, setLoaded] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!companions.length) return
    let cancelled = false
    commuteService.listMyRatings(token, trip.id)
      .then((list) => {
        if (!cancelled) setRatings(Object.fromEntries(list.map((r) => [r.user_id, r.positive])))
      })
      .catch(() => {
        if (!cancelled) setError('Could not load your ratings.')
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [token, trip.id, companions.length])

  if (!companions.length) return null

  async function rate(companionId: string, positive: boolean) {
    setBusyId(companionId)
    setError('')
    try {
      const saved = await commuteService.rateCompanion(token, trip.id, companionId, positive)
      setRatings((prev) => ({ ...prev, [saved.user_id]: saved.positive }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your rating.')
    } finally {
      setBusyId(null)
    }
  }

  const ratedCount = companions.filter((c) => c.id in ratings).length

  return (
    <section className="sc-rate" aria-label="Rate your companions">
      <h5>
        <span>Did you make it safely?</span>
        {loaded && <span className="sc-rate-progress">{ratedCount}/{companions.length} rated</span>}
      </h5>
      <ul className="sc-rate-list">
        {companions.map((companion) => {
          const rating = ratings[companion.id]
          const busy = busyId === companion.id
          return (
            <li key={companion.id}>
              <span className="sc-rate-name">{companion.display_name}</span>
              <span className="sc-rate-buttons">
                <button type="button" className={rating === true ? 'active-up' : ''}
                  aria-pressed={rating === true} disabled={!loaded || busy}
                  title={`Good trip with ${companion.display_name}`}
                  onClick={() => { void rate(companion.id, true) }}>
                  👍<span className="sr-only"> Good trip with {companion.display_name}</span>
                </button>
                <button type="button" className={rating === false ? 'active-down' : ''}
                  aria-pressed={rating === false} disabled={!loaded || busy}
                  title={`Problem with ${companion.display_name}`}
                  onClick={() => { void rate(companion.id, false) }}>
                  👎<span className="sr-only"> Problem with {companion.display_name}</span>
                </button>
              </span>
            </li>
          )
        })}
      </ul>
      {error && <p className="sc-rate-error" role="alert">{error}</p>}
    </section>
  )
}
