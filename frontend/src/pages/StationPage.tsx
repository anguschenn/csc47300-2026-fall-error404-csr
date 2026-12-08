import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  LINE_COLORS,
  SEVERITY_LABELS,
  alertsForStops,
  fetchArrivals,
  fetchDirectionLabels,
  fetchServiceAlerts,
  type Arrival,
  type StationAlert,
} from '../lib/mta'
import { groupStationsByComplex, stationUrl, stopForLine, type StationComplex } from '../lib/stationComplexes'
import type { Station } from '../types/station'
import './StationPage.css'

const REFRESH_MS = 30_000
const MAX_ARRIVALS = 8

interface StationPageProps {
  stations: Station[]
}

function RouteBullet({ route, express = false, small = false }: { route: string; express?: boolean; small?: boolean }) {
  const textColor = ['N', 'Q', 'R', 'W'].includes(route) ? '#000' : '#fff'
  return (
    <span
      className={`route-bullet${express ? ' route-bullet-express' : ''}${small ? ' route-bullet-small' : ''}`}
      style={{ background: LINE_COLORS[route] ?? '#808183', color: textColor }}
      title={express ? `${route} Express` : undefined}
    >
      <span>{route}</span>
    </span>
  )
}

// swap the MTA's "[A]" / "[6X]" route codes in alert text for line bullets
function withRouteBullets(text: string): ReactNode[] {
  return text.split(/\[([^\]]+)\]/).map((part, i) => {
    if (i % 2 === 0) return part
    const express = /^\dX$/.test(part)
    const route = express ? part[0] : part
    return route in LINE_COLORS ? <RouteBullet key={i} route={route} express={express} small /> : `[${part}]`
  })
}

export function StationPage({ stations }: StationPageProps) {
  const { stationId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const station = stations.find((s) => s.id === stationId)
  const complexes = useMemo(() => groupStationsByComplex(stations), [stations])

  // ignore ?line= values this platform doesn't serve and fall back to every line here
  const requestedLine = searchParams.get('line')?.toUpperCase() ?? null
  const line = station && requestedLine && station.lines.includes(requestedLine) ? requestedLine : null

  const complex = station ? complexes.find((c) => c.stops.some((s) => s.id === station.id)) : undefined
  // alerts cover the whole complex so riders see problems on lines they might transfer to
  const hubStops = useMemo(() => complex?.stops ?? (station ? [station] : []), [complex, station])

  // only fetch feeds and line-wide alerts for the chosen line
  const scopedStation = useMemo(
    () => (station && line ? { ...station, lines: [line] } : station),
    [station, line]
  )

  if (!station || !scopedStation) {
    return (
      <div className="station-page">
        <Link to="/" className="station-back-link">← Back to map</Link>
        <div className="station-empty">
          {stations.length ? `No station with ID "${stationId}".` : 'Loading station…'}
        </div>
      </div>
    )
  }

  // remount per station and line so live state starts fresh
  return (
    <StationDetails
      key={`${station.id}:${line ?? 'all'}`}
      station={scopedStation}
      stopName={station.name}
      line={line}
      complex={complex}
      hubStops={hubStops}
      stations={stations}
    />
  )
}

interface StationDetailsProps {
  station: Station
  stopName: string
  line: string | null
  complex?: StationComplex
  hubStops: Station[]
  stations: Station[]
}

function StationDetails({ station, stopName, line, complex, hubStops, stations }: StationDetailsProps) {
  const [labels, setLabels] = useState({ N: 'Northbound', S: 'Southbound' })
  const [arrivals, setArrivals] = useState<Record<'N' | 'S', Arrival[]> | null>(null)
  const [alerts, setAlerts] = useState<StationAlert[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  // bumping this re-runs the load effect, which also restarts the 30s timer
  const [refreshCount, setRefreshCount] = useState(0)

  useEffect(() => {
    fetchDirectionLabels(station.id).then(setLabels)
  }, [station.id])

  useEffect(() => {
    const load = () => {
      fetchArrivals(station, stations)
        .then((data) => {
          // a platform can serve several lines (B and Q at Atlantic Av), so keep just the picked one
          setArrivals(
            line
              ? { N: data.N.filter((a) => a.route === line), S: data.S.filter((a) => a.route === line) }
              : data
          )
          setUpdatedAt(new Date())
          setError(null)
        })
        .catch(() => setError('Live train times are unavailable right now.'))
      fetchServiceAlerts()
        .then((all) => setAlerts(alertsForStops(all, hubStops)))
        .catch(() => setAlerts([]))
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [station, stations, hubStops, line, refreshCount])

  const isHub = Boolean(complex && complex.lines.length > 1)
  const title = complex && complex.stops.length > 1 ? complex.name : stopName

  // the picked line (or every line on this platform) first, the rest of the hub after
  const ownAlerts = alerts?.filter((a) => a.lines.some((l) => station.lines.includes(l))) ?? null
  const transferAlerts = alerts?.filter((a) => !a.lines.some((l) => station.lines.includes(l))) ?? []
  const otherLines = complex?.lines.filter((l) => !station.lines.includes(l)) ?? []

  const minutesAway = (arrivalTime: number) => {
    const minutes = Math.floor((arrivalTime * 1000 - (updatedAt?.getTime() ?? 0)) / 60_000)
    return minutes <= 0 ? 'Now' : `${minutes} min`
  }

  return (
    <div className="station-page">
      <Link to="/" className="station-back-link">← Back to map</Link>

      <section className="station-hero">
        <h2 className="station-name">
          {line && <RouteBullet route={line} />}
          {title}
        </h2>
        <div className="station-meta">
          {!line && station.lines.map((l) => <RouteBullet key={l} route={l} />)}
          {title !== stopName && <span>{stopName} platform</span>}
          <span>{station.borough}</span>
          {station.ada > 0 && <span className="station-ada">♿ Accessible</span>}
        </div>

        {complex && isHub && (
          <nav className="line-switcher" aria-label="Lines at this station">
            <span className="line-switcher-label">Lines here</span>
            {complex.lines.map((l) => {
              const stop = stopForLine(complex, l)
              if (!stop) return null
              const active = l === line
              return (
                <Link
                  key={l}
                  to={stationUrl(stop, l)}
                  className={`line-switcher-link${active ? ' active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  title={`${l} train arrivals`}
                >
                  <RouteBullet route={l} />
                </Link>
              )
            })}
          </nav>
        )}
      </section>

      <section>
        <div className="station-section-header">
          <h3>Next trains</h3>
          <div className="station-updated">
            {updatedAt && <span>Updated {updatedAt.toLocaleTimeString()}</span>}
            <button className="station-refresh" onClick={() => setRefreshCount((n) => n + 1)}>
              ↻ Refresh
            </button>
          </div>
        </div>

        {error && <div className="station-empty">{error}</div>}
        {!arrivals && !error && <div className="station-empty">Loading live train times…</div>}

        {arrivals && (
          <div className="direction-grid">
            {(['N', 'S'] as const).map((dir) => (
              <div key={dir} className="direction-card">
                <h4>{labels[dir]}</h4>
                {arrivals[dir].length === 0 && (
                  <div>No {line ? `${line} trains` : 'trains'} scheduled right now.</div>
                )}
                <ul className="arrival-list">
                  {arrivals[dir].slice(0, MAX_ARRIVALS).map((a) => (
                    <li key={a.tripId} className="arrival-row">
                      <RouteBullet route={a.route} express={a.isExpress} />
                      <span className="arrival-destination">{a.destination}</span>
                      <span className="arrival-time">{minutesAway(a.arrivalTime)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="station-section-header">
          <h3>{line ? <>Alerts for the <RouteBullet route={line} small /> train</> : 'Service alerts'}</h3>
        </div>

        {!ownAlerts && <div className="station-empty">Loading alerts…</div>}
        {ownAlerts?.length === 0 && (
          <div className="station-empty">
            ✓ No active alerts for {line ? `the ${line} train` : 'this station'}.
          </div>
        )}
        <AlertList alerts={ownAlerts ?? []} />
      </section>

      {isHub && alerts && otherLines.length > 0 && (
        <section>
          <div className="station-section-header">
            <h3>Transferring? Other lines here</h3>
            <div className="station-transfer-lines">
              {otherLines.map((l) => <RouteBullet key={l} route={l} small />)}
            </div>
          </div>
          {transferAlerts.length === 0 && (
            <div className="station-empty">✓ No active alerts on the other lines at this station.</div>
          )}
          <AlertList alerts={transferAlerts} />
        </section>
      )}
    </div>
  )
}

function AlertList({ alerts }: { alerts: StationAlert[] }) {
  return (
    <ul className="alert-list">
      {alerts.map((alert) => (
        <li
          key={alert.id}
          className={`alert-card ${alert.stationSpecific ? 'alert-station' : 'alert-line'} severity-${alert.severity}`}
        >
          <div className="alert-body">
            <div className="alert-type">
              <span className="alert-severity">{SEVERITY_LABELS[alert.severity]}</span>
              {alert.lines.map((l) => <RouteBullet key={l} route={l} small />)}
              <span>{alert.type ?? 'Alert'}</span>
            </div>
            <p>{withRouteBullets(alert.header)}</p>
            {alert.description && (
              <details>
                <summary>Details</summary>
                <p>{withRouteBullets(alert.description)}</p>
              </details>
            )}
          </div>
          <div className="alert-scope">{alert.stationSpecific ? 'This station' : 'Line-wide'}</div>
        </li>
      ))}
    </ul>
  )
}
