import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { commuteService, LastRiderConfirmationRequired } from '../services/commuteService'
import type { CommuteTrip, TripStatus } from '../types/commuteTrip'
import type { Station } from '../types/station'
import { TrainLineBullet } from '../components/TrainLineBullet'
import { CommuteChat } from '../components/CommuteChat'
import { RateCompanions } from '../components/RateCompanions'
import { CommuteTripFilters } from '../components/CommuteTripFilters'
import { filterCommuteTrips, getTripStatus, isMyTrip } from '../lib/commuteTrips'
import { LINE_COLORS } from '../lib/mta'
import './SafeCommutePage.css'

function meetupTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })
}

function inputTime(value: string) {
  const date = new Date(value)
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

const DEFAULT_LEAD_MINUTES = 10
const DEFAULT_WINDOW_MINUTES = 15

function defaultTripWindow() {
  const start = new Date(Date.now() + DEFAULT_LEAD_MINUTES * 60_000)
  const end = new Date(start.getTime() + DEFAULT_WINDOW_MINUTES * 60_000)
  return { meetup: inputTime(start.toISOString()), meetupEnd: inputTime(end.toISOString()) }
}

const STATUS_LABELS: Record<TripStatus, string> = {
  upcoming: 'Upcoming', meeting_now: 'Meeting now', completed: 'Completed', cancelled: 'Cancelled',
}

const VIEWS = [{ id: 'trips', label: 'Trips' }, { id: 'chats', label: 'Chats' }] as const
type View = (typeof VIEWS)[number]['id']

function TripDetails({ trip, status, userId, linkProfiles = true, children }: {
  trip: CommuteTrip; status: TripStatus; userId?: string; linkProfiles?: boolean; children?: ReactNode
}) {
  const location = useLocation()
  const isCreator = trip.creator.id === userId
  const line = trip.train_line
  const lineColor = line ? LINE_COLORS[line] : undefined

  return (
    <>
      <div className="sc-card-overview">
        <div className="sc-card-header">
          <span className={`sc-trip-status sc-trip-status-${status}`}>{STATUS_LABELS[status]}</span>
          <p className="sc-time">
            <span className="sc-time-label">Meet</span>{' '}
            <time dateTime={trip.meetup_at}>{meetupTime(trip.meetup_at)}</time> –{' '}
            <time dateTime={trip.meetup_end_at}>{meetupTime(trip.meetup_end_at)}</time>
          </p>
        </div>
        <div className="sc-card-route">
          {line ? (
            <div className="sc-card-line" style={{ backgroundColor: lineColor ?? '#808183' }}>
              <span aria-hidden="true"><TrainLineBullet line={line} /></span>
              <strong>{line} train</strong>
            </div>
          ) : <p className="sc-legacy-line">Train line was not specified for this earlier trip.</p>}
          <h4>{trip.departure_station.name} <span aria-label="to">→</span> {trip.destination_station.name}</h4>
        </div>
      </div>
      <section className="sc-riders">
        <h5>
          <span>Commute group</span>{' '}
          <span className="sc-rider-count">{trip.participants.length} {trip.participants.length === 1 ? 'Rider' : 'Riders'}</span>
        </h5>
        <div className="sc-riders-body">
          {trip.participants.length ? (
            <ul className="sc-members">
              {trip.participants.map((participant) => (
                <li key={participant.id}>
                  {participant.id === userId ? `${participant.display_name} (you)` : !linkProfiles ? participant.display_name : (
                    <Link className="sc-profile-link" to={`/profile/${participant.id}`} state={{ backgroundLocation: location }}>
                      {participant.display_name}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : <p>{status === 'cancelled' ? 'No riders remain.' : 'No riders have joined yet.'}</p>}
        </div>
      </section>
      {children}
      <footer className="sc-card-footer">
        <span>Created by {isCreator || !linkProfiles ? <strong>{trip.creator.display_name}</strong> : (
          <Link className="sc-profile-link" to={`/profile/${trip.creator.id}`} state={{ backgroundLocation: location }}>
            <strong>{trip.creator.display_name}</strong>
          </Link>
        )}</span>
        {isCreator && <span className="sc-tag">Your trip</span>}
      </footer>
    </>
  )
}

export function SafeCommutePage({ stations }: { stations: Station[] }) {
  const { user, session, profile } = useAuth()
  const { tripId } = useParams<{ tripId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const view: View = searchParams.get('tab') === 'chats' ? 'chats' : 'trips'
  const chatSearch = searchParams.get('q') ?? ''
  const chatsSearch = new URLSearchParams(searchParams)
  chatsSearch.set('tab', 'chats')
  const token = session?.access_token
  const [trips, setTrips] = useState<CommuteTrip[]>([])
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [formFeedback, setFormFeedback] = useState<{ message: string; isError: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [trainLine, setTrainLine] = useState('')
  const [filterLine, setFilterLine] = useState('')
  const [statusTab, setStatusTab] = useState<TripStatus>('upcoming')
  const [myTripsOnly, setMyTripsOnly] = useState(false)
  const conversationHeading = useRef<HTMLHeadingElement>(null)
  const [filterSearch, setFilterSearch] = useState('')
  const [editingTripId, setEditingTripId] = useState<string | null>(null)
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null)
  const cancelDialog = useRef<HTMLDialogElement>(null)
  const cancelDialogOpen = confirmCancelId !== null
  const [leaveConfirmation, setLeaveConfirmation] = useState<{ tripId: string; lastRider: boolean } | null>(null)
  const leaveDialog = useRef<HTMLDialogElement>(null)
  const leaveDialogOpen = leaveConfirmation !== null
  const formSection = useRef<HTMLElement>(null)
  const [departure, setDeparture] = useState('')
  const [destination, setDestination] = useState('')
  const [initialWindow] = useState(defaultTripWindow)
  const [meetup, setMeetup] = useState(initialWindow.meetup)
  const [meetupEnd, setMeetupEnd] = useState(initialWindow.meetupEnd)
  const generation = useRef(0)
  const mutating = useRef(false)
  const invalidateRequests = useCallback(() => { generation.current++ }, [])
  const availableLines = [...new Set(stations.flatMap((station) => station.lines))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const lineStations = stations.filter((station) => station.lines.includes(trainLine))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))

  function chooseLine(line: string) {
    setTrainLine(line)
    setDeparture('')
    setDestination('')
  }

  const refresh = useCallback(async () => {
    if (!token || mutating.current) return
    const current = ++generation.current
    try {
      const data = await commuteService.list(token)
      if (current === generation.current) {
        const refreshedAt = Date.now()
        setTrips(data)
        setNow(refreshedAt)
        setFilterLine((selected) => data.some((trip) => trip.train_line === selected) ? selected : '')
        setError('')
      }
    } catch (err) {
      if (current === generation.current) setError(err instanceof Error ? err.message : 'Could not load trips.')
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const initial = window.setTimeout(() => { void refresh() }, 0)
    const timer = window.setInterval(() => { setNow(Date.now()); void refresh() }, 15000)
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(initial)
      invalidateRequests()
    }
  }, [refresh, invalidateRequests])

  useEffect(() => {
    const dialog = leaveDialog.current
    if (leaveDialogOpen) dialog?.showModal()
    else dialog?.close()
  }, [leaveDialogOpen])

  useEffect(() => {
    const dialog = cancelDialog.current
    if (cancelDialogOpen) dialog?.showModal()
    else dialog?.close()
  }, [cancelDialogOpen])

  useEffect(() => {
    if (tripId) conversationHeading.current?.focus()
  }, [tripId])

  function resetForm() {
    setFormFeedback(null)
    setEditingTripId(null)
    setTrainLine('')
    setDeparture('')
    setDestination('')
    const defaults = defaultTripWindow()
    setMeetup(defaults.meetup)
    setMeetupEnd(defaults.meetupEnd)
  }

  function editTrip(trip: CommuteTrip) {
    setFormFeedback(null)
    setEditingTripId(trip.id)
    setTrainLine(trip.train_line || '')
    setDeparture(trip.departure_station.id)
    setDestination(trip.destination_station.id)
    setMeetup(inputTime(trip.meetup_at))
    setMeetupEnd(inputTime(trip.meetup_end_at))
    setError('')
    setNotice('')
    formSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function cancelTrip(tripId: string) {
    if (!token || mutating.current) return
    mutating.current = true
    generation.current++
    setBusy(`cancel:${tripId}`)
    setError('')
    setNotice('')
    try {
      const updated = await commuteService.cancel(token, tripId)
      setTrips((previous) => previous.map((item) => item.id === updated.id ? updated : item))
      if (editingTripId === tripId) resetForm()
      setStatusTab('cancelled')
      setFilterLine('')
      setFilterSearch('')
      setNotice('Trip cancelled. It remains available in the Cancelled tab.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel this trip.')
    } finally {
      mutating.current = false
      setBusy(null)
      setConfirmCancelId(null)
    }
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || mutating.current) return
    setError('')
    setNotice('')
    setFormFeedback(null)
    if (!trainLine || !lineStations.some((station) => station.id === departure) || !lineStations.some((station) => station.id === destination)) {
      setFormFeedback({ message: 'Choose a train line and two stations served by that line.', isError: true })
      return
    }
    if (departure === destination) {
      setFormFeedback({ message: 'Choose different departure and destination stations.', isError: true })
      return
    }
    const start = new Date(meetup)
    const end = new Date(meetupEnd)
    // oxlint-disable-next-line react/purity -- The clock is read only when the form is submitted.
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start.getTime() <= Date.now() || end <= start) {
      setFormFeedback({ message: 'Choose a future meetup time and an end time after it.', isError: true })
      return
    }
    mutating.current = true
    generation.current++
    setBusy('publish')
    try {
      const input = {
        train_line: trainLine,
        departure_station_id: departure, destination_station_id: destination,
        meetup_at: start.toISOString(), meetup_end_at: end.toISOString(),
      }
      const trip = editingTripId
        ? await commuteService.update(token, editingTripId, input)
        : await commuteService.publish(token, input)
      setTrips((previous) => [...previous.filter((item) => item.id !== trip.id), trip]
        .sort((a, b) => Date.parse(a.meetup_at) - Date.parse(b.meetup_at)))
      resetForm()
      setFilterLine('')
      setFilterSearch('')
      setStatusTab('upcoming')
      if (editingTripId) {
        setFormFeedback({ message: 'Trip updated. Everyone in the group will see the changes.', isError: false })
      }
    } catch (err) {
      setFormFeedback({ message: err instanceof Error ? err.message : 'Could not save your trip.', isError: true })
    } finally {
      mutating.current = false
      setBusy(null)
      setLoading(false)
    }
  }

  async function updateMembership(tripId: string, joining: boolean, confirmCancellation = false) {
    if (!token || mutating.current) return
    mutating.current = true
    generation.current++
    setBusy(tripId)
    setError('')
    setNotice('')
    try {
      const updated = joining
        ? await commuteService.join(token, tripId)
        : await commuteService.leave(token, tripId, confirmCancellation)
      setTrips((previous) => previous.map((item) => item.id === updated.id ? updated : item))
      setLeaveConfirmation(null)
      if (updated.cancelled_at) {
        if (editingTripId === tripId) resetForm()
        setStatusTab('cancelled')
        setFilterLine('')
        setFilterSearch('')
        if (!isMyTrip(updated, user?.id)) setMyTripsOnly(false)
        setNotice('You left the commute group. The trip was cancelled because no riders remain.')
      } else {
        setNotice(joining ? 'You joined the trip.' : 'You left the trip.')
      }
    } catch (err) {
      if (err instanceof LastRiderConfirmationRequired) {
        setLeaveConfirmation({ tripId, lastRider: true })
      } else {
        setLeaveConfirmation(null)
        setError(err instanceof Error ? err.message : 'Could not update your membership.')
      }
    } finally {
      mutating.current = false
      setBusy(null)
    }
  }

  const creatorName = profile?.display_name || profile?.full_name || user?.user_metadata?.display_name || user?.user_metadata?.full_name || 'Commuter'
  const scopedTrips = trips.filter((trip) => !myTripsOnly || isMyTrip(trip, user?.id))
  const statusCounts: Record<TripStatus, number> = { upcoming: 0, meeting_now: 0, completed: 0, cancelled: 0 }
  for (const trip of scopedTrips) statusCounts[getTripStatus(trip, now)]++
  const statusTrips = scopedTrips.filter((trip) => getTripStatus(trip, now) === statusTab)
  const activeLines = [...new Set(statusTrips.flatMap((trip) => trip.train_line ? [trip.train_line] : []))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const activeFilterLine = activeLines.includes(filterLine) ? filterLine : ''
  const visibleTrips = filterCommuteTrips(trips, {
    status: statusTab, myTripsOnly, line: activeFilterLine, search: filterSearch,
  }, user?.id, now)
  const chatTrips = trips.filter((trip) => {
    const status = getTripStatus(trip, now)
    return (status === 'upcoming' || status === 'meeting_now') &&
      trip.participants.some((participant) => participant.id === user?.id)
  })
  const chatQuery = chatSearch.trim().toLowerCase().replace(/\s+/g, ' ')
  const matchingChatTrips = chatQuery ? chatTrips.filter((trip) => [
    `${trip.departure_station.name} to ${trip.destination_station.name}`,
    trip.train_line && `${trip.train_line} train`, STATUS_LABELS[getTripStatus(trip, now)],
    trip.creator.display_name, ...trip.participants.map((participant) => participant.display_name),
  ].some((value) => value?.toLowerCase().includes(chatQuery))) : chatTrips

  function selectView(next: View) {
    const params = new URLSearchParams(searchParams)
    if (next === 'chats') params.set('tab', 'chats')
    else params.delete('tab')
    setSearchParams(params)
  }

  function updateChatSearch(query: string) {
    const params = new URLSearchParams(searchParams)
    if (query) params.set('q', query)
    else params.delete('q')
    setSearchParams(params, { replace: true })
  }

  function navigateViews(event: KeyboardEvent<HTMLDivElement>) {
    let next: View
    if (event.key === 'Home') next = 'trips'
    else if (event.key === 'End') next = 'chats'
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = view === 'trips' ? 'chats' : 'trips'
    else return
    event.preventDefault()
    selectView(next)
    event.currentTarget.querySelector<HTMLButtonElement>(`#sc-view-${next}`)?.focus()
  }

  function clearFilters() {
    setMyTripsOnly(false)
    setFilterLine('')
    setFilterSearch('')
  }

  if (tripId) {
    const chatTrip = chatTrips.find((trip) => trip.id === tripId)
    return (
      <main className="safe-commute sc-conversation">
        <Link className="sc-chat-back" to={{ pathname: '/safe-commute', search: chatsSearch.toString() }} replace>
          <span aria-hidden="true">←</span> Back to Chats
        </Link>
        <h2 ref={conversationHeading} tabIndex={-1}>Group chat</h2>
        {loading ? <p role="status">Loading trip…</p> : chatTrip && token && user ? (
          <>
            <article className="sc-card sc-trip-card">
              <TripDetails trip={chatTrip} status={getTripStatus(chatTrip, now)} userId={user.id} />
            </article>
            <CommuteChat key={chatTrip.id} tripId={chatTrip.id} token={token} userId={user.id} />
          </>
        ) : error ? <p className="sc-error" role="alert">{error}</p> : (
          <div className="sc-empty">This chat is available to current riders on Upcoming or Meeting now trips.</div>
        )}
      </main>
    )
  }

  return (
    <main className="safe-commute">
      <div className="sc-heading">
        <div>
          <h2 className="page-title">SafeCommute</h2>
          <p>Find your next commute group. Meet at the station and ride together.</p>
        </div>
        <button type="button" className="sc-secondary" onClick={() => { void refresh() }} disabled={busy !== null}>Refresh trips</button>
      </div>

      {error && <p className="sc-error" role="alert">{error}</p>}
      <p className="sc-notice" role="status">{notice}</p>

      <dialog
        ref={cancelDialog}
        className="sc-confirm-dialog"
        role="alertdialog"
        aria-labelledby="sc-cancel-question"
        onCancel={(event) => {
          event.preventDefault()
          if (!mutating.current) setConfirmCancelId(null)
        }}
      >
        <p id="sc-cancel-question">Cancel this trip? It will move to Cancelled for everyone in the group.</p>
        <div className="sc-confirm-actions">
          <button type="button" className="sc-secondary" disabled={busy !== null} onClick={() => setConfirmCancelId(null)}>Keep trip</button>
          <button type="button" className="sc-danger" disabled={busy !== null} onClick={() => {
            if (confirmCancelId) void cancelTrip(confirmCancelId)
          }}>{busy !== null ? 'Cancelling…' : 'Confirm cancellation'}</button>
        </div>
      </dialog>

      <dialog
        ref={leaveDialog}
        className="sc-confirm-dialog"
        role="alertdialog"
        aria-labelledby="sc-leave-question"
        onCancel={(event) => {
          event.preventDefault()
          if (!mutating.current) setLeaveConfirmation(null)
        }}
      >
        <p id="sc-leave-question" aria-live="polite">
          {leaveConfirmation?.lastRider
            ? 'As the only remaining rider in this commute group, leaving this commute group will cancel it. Are you sure you want to leave this commute group?'
            : 'Are you sure you want to leave this commute group?'}
        </p>
        <div className="sc-confirm-actions">
          <button type="button" className="sc-secondary" disabled={busy !== null} onClick={() => setLeaveConfirmation(null)}>No</button>
          <button type="button" className="sc-primary" disabled={busy !== null} onClick={() => {
            if (leaveConfirmation) void updateMembership(leaveConfirmation.tripId, false, leaveConfirmation.lastRider)
          }}>Yes</button>
        </div>
      </dialog>

      <div className="sc-status-tabs sc-view-tabs" role="tablist" aria-label="SafeCommute" onKeyDown={navigateViews}>
        {VIEWS.map(({ id, label }) => (
          <button key={id} id={`sc-view-${id}`} type="button" role="tab"
            aria-selected={view === id} aria-controls={`sc-view-panel-${id}`}
            tabIndex={view === id ? 0 : -1} className={view === id ? 'active' : ''}
            onClick={() => selectView(id)}>
            {label}
          </button>
        ))}
      </div>

      <div id="sc-view-panel-trips" className="sc-layout" role="tabpanel" aria-labelledby="sc-view-trips"
        hidden={view !== 'trips'}>
        <section ref={formSection} className="sc-publish" aria-labelledby="publish-trip-heading">
          <h3 id="publish-trip-heading">{editingTripId ? 'Edit trip' : 'Plan a trip'}</h3>
          <p>{editingTripId ? <>Editing your trip as <strong>{creatorName}</strong>. Changes will be visible to the group.</> : <>Publishing as <strong>{creatorName}</strong>. You automatically join your trip.</>}</p>
          <form noValidate onSubmit={(event) => { void publish(event) }}>
            <fieldset className="sc-trip-fields" disabled={busy !== null}>
            <label htmlFor="sc-train-line">Train line</label>
            <select id="sc-train-line" required value={trainLine} onChange={(event) => chooseLine(event.target.value)}>
              <option value="">Choose a train line</option>
              {availableLines.map((line) => <option key={line} value={line}>{line} train</option>)}
            </select>
            {trainLine && <div className="sc-selected-line"><TrainLineBullet line={trainLine} /><span>Choose two stations on the {trainLine} line.</span></div>}
            <label htmlFor="sc-departure">Departure station</label>
            <select id="sc-departure" required disabled={!trainLine} value={departure} onChange={(event) => setDeparture(event.target.value)}>
              <option value="">{trainLine ? 'Choose a station' : 'Choose a train line first'}</option>
              {lineStations.map((station) => <option key={station.id} value={station.id}>{station.name} · {station.borough} ({station.id})</option>)}
            </select>
            <label htmlFor="sc-destination">Destination station</label>
            <select id="sc-destination" required disabled={!trainLine} value={destination} onChange={(event) => setDestination(event.target.value)}>
              <option value="">{trainLine ? 'Choose a station' : 'Choose a train line first'}</option>
              {lineStations.map((station) => <option key={station.id} value={station.id} disabled={station.id === departure}>{station.name} · {station.borough} ({station.id})</option>)}
            </select>
            <label htmlFor="sc-meetup">Meetup window starts</label>
            <input id="sc-meetup" type="datetime-local" required value={meetup} onChange={(event) => setMeetup(event.target.value)} />
            <label htmlFor="sc-meetup-end">Meetup window ends</label>
            <input id="sc-meetup-end" type="datetime-local" required value={meetupEnd} min={meetup || undefined} onChange={(event) => setMeetupEnd(event.target.value)} />
            <small>Enter times in your device’s local time zone. Trip cards shown in Eastern Standard Time.</small>
            {!stations.length && <p role="status">Stations are unavailable. Check the backend connection and refresh the page.</p>}
            <button className="sc-primary" type="submit" disabled={busy !== null || !trainLine || !stations.length}>{busy === 'publish' ? (editingTripId ? 'Saving…' : 'Publishing…') : editingTripId ? 'Save changes' : 'Publish trip'}</button>
            {formFeedback && (
              <p className={`sc-form-feedback${formFeedback.isError ? ' sc-error' : ''}`}
                role={formFeedback.isError ? 'alert' : 'status'}>{formFeedback.message}</p>
            )}
            {editingTripId && <button className="sc-secondary" type="button" onClick={resetForm}>Discard changes</button>}
            </fieldset>
          </form>
        </section>

        <section className="sc-feed" aria-labelledby="upcoming-trips-heading" aria-busy={loading}>
          <h3 id="upcoming-trips-heading">Trips <span className="sc-count">{visibleTrips.length}</span></h3>
          <CommuteTripFilters status={statusTab} counts={statusCounts} myTripsOnly={myTripsOnly}
            line={activeFilterLine} lines={activeLines.map((line) => ({ id: line, count: statusTrips.filter((trip) => trip.train_line === line).length }))}
            search={filterSearch} total={statusTrips.length}
            onStatusChange={(status) => { setStatusTab(status); setFilterLine('') }}
            onMyTripsChange={(value) => { setMyTripsOnly(value); setFilterLine('') }}
            onLineChange={setFilterLine} onSearchChange={setFilterSearch} onReset={clearFilters} />
          <div id="sc-trip-panel" role="tabpanel" aria-labelledby={`sc-tab-${statusTab}`} tabIndex={0}>
          {(activeFilterLine || filterSearch.trim() || myTripsOnly) && <p className="sc-filter-summary" role="status">Showing {visibleTrips.length} of {statusTrips.length} trips.</p>}
          {loading ? <p role="status">Loading trips…</p> : visibleTrips.length === 0 && (
            <div className="sc-empty">{error ? 'Trips could not be loaded. Use Refresh trips to try again.' : statusTrips.length ? 'No trips match your search or filters.' : `No ${STATUS_LABELS[statusTab].toLowerCase()} trips${myTripsOnly ? ' created or joined by you' : ''}.`}</div>
          )}
          {visibleTrips.map((trip) => {
            const joined = trip.participants.some((participant) => participant.id === user?.id)
            const status = getTripStatus(trip, now)
            const isCreator = trip.creator.id === user?.id
            const active = status === 'upcoming' || status === 'meeting_now'
            return (
              <article className="sc-card sc-trip-card" key={trip.id}>
                <TripDetails trip={trip} status={status} userId={user?.id}>
                  {active && <div className="sc-trip-actions">
                    {isCreator && status === 'upcoming' && <button type="button" className="sc-secondary" disabled={busy !== null} onClick={() => editTrip(trip)}>Edit trip</button>}
                    {!joined && <button type="button" className="sc-primary" disabled={busy !== null} onClick={() => { void updateMembership(trip.id, true) }}>
                      {busy === trip.id ? 'Updating…' : 'Join trip'}
                    </button>}
                    {(joined || isCreator) && (
                      <div className="sc-trip-actions-right">
                        {joined && <button type="button" className="sc-danger" disabled={busy !== null}
                          onClick={() => setLeaveConfirmation({ tripId: trip.id, lastRider: trip.participants.length === 1 })}>
                          {busy === trip.id ? 'Updating…' : 'Leave trip'}
                        </button>}
                        {isCreator && <button type="button" className="sc-danger" disabled={busy !== null} onClick={() => setConfirmCancelId(trip.id)}>Cancel trip</button>}
                      </div>
                    )}
                  </div>}
                  {status === 'completed' && joined && token && user && (
                    <RateCompanions trip={trip} token={token} userId={user.id} />
                  )}
                </TripDetails>
              </article>
            )
          })}
          </div>
        </section>
      </div>

      <section id="sc-view-panel-chats" role="tabpanel" aria-labelledby="sc-view-chats"
        hidden={view !== 'chats'} tabIndex={0} aria-busy={loading}>
        <label className="sc-search-field">
          Search Chats
          <input type="search" value={chatSearch} onChange={(event) => updateChatSearch(event.target.value)}
            placeholder="Search by station, line, or rider" />
        </label>
        {view === 'chats' && (loading ? <p role="status">Loading chats…</p> : <>
          {chatTrips.length === 0 && (
            <div className="sc-empty">{error ? 'Chats could not be loaded. Use Refresh trips to try again.' : 'Join an upcoming trip or a trip that’s meeting now to open its chat here.'}</div>
          )}
          {chatTrips.length > 0 && matchingChatTrips.length === 0 && (
            <div className="sc-empty" role="status">No chats match your search.</div>
          )}
          {token && user && matchingChatTrips.length > 0 && (
            <div className="sc-chat-grid">
              {matchingChatTrips.map((trip) => (
                <Link className="sc-card sc-trip-card sc-chat-card" key={trip.id}
                  to={{ pathname: `/safe-commute/chats/${trip.id}`, search: chatsSearch.toString() }}
                  aria-label={`${trip.departure_station.name} to ${trip.destination_station.name} group chat`}>
                  <TripDetails trip={trip} status={getTripStatus(trip, now)} userId={user.id} linkProfiles={false} />
                </Link>
              ))}
            </div>
          )}
        </>)}
      </section>
    </main>
  )
}
