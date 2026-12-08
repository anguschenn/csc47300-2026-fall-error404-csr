import GtfsRealtimeBindings from 'gtfs-realtime-bindings'
import type { Station } from '../types/station'
import { sortLines } from './stationComplexes'

// Public MTA feeds (no API key, CORS enabled), fetched straight from the browser
const FEED_BASE = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/'
const ALERTS_URL = `${FEED_BASE}camsys%2Fsubway-alerts.json`
const STATION_INFO_URL = 'https://data.ny.gov/resource/39hk-dx4f.json'

const FEED_FOR_LINE: Record<string, string[]> = {
  '1': ['nyct%2Fgtfs'], '2': ['nyct%2Fgtfs'], '3': ['nyct%2Fgtfs'], '4': ['nyct%2Fgtfs'],
  '5': ['nyct%2Fgtfs'], '6': ['nyct%2Fgtfs'], '7': ['nyct%2Fgtfs'],
  A: ['nyct%2Fgtfs-ace'], C: ['nyct%2Fgtfs-ace'], E: ['nyct%2Fgtfs-ace'],
  B: ['nyct%2Fgtfs-bdfm'], D: ['nyct%2Fgtfs-bdfm'], F: ['nyct%2Fgtfs-bdfm'], M: ['nyct%2Fgtfs-bdfm'],
  G: ['nyct%2Fgtfs-g'], J: ['nyct%2Fgtfs-jz'], Z: ['nyct%2Fgtfs-jz'], L: ['nyct%2Fgtfs-l'],
  N: ['nyct%2Fgtfs-nqrw'], Q: ['nyct%2Fgtfs-nqrw'], R: ['nyct%2Fgtfs-nqrw'], W: ['nyct%2Fgtfs-nqrw'],
  // the three shuttles live in different feeds
  S: ['nyct%2Fgtfs', 'nyct%2Fgtfs-ace', 'nyct%2Fgtfs-bdfm'],
  SIR: ['nyct%2Fgtfs-si'],
}

export const LINE_COLORS: Record<string, string> = {
  '1': '#EE352E', '2': '#EE352E', '3': '#EE352E',
  '4': '#00933C', '5': '#00933C', '6': '#00933C', '7': '#B933AD',
  A: '#0039A6', C: '#0039A6', E: '#0039A6',
  B: '#FF6319', D: '#FF6319', F: '#FF6319', M: '#FF6319',
  G: '#6CBE45', J: '#996633', Z: '#996633', L: '#A7A9AC',
  N: '#FCCC0A', Q: '#FCCC0A', R: '#FCCC0A', W: '#FCCC0A',
  S: '#808183', SIR: '#0039A6',
}

export interface Arrival {
  tripId: string
  route: string
  isExpress: boolean
  destination: string
  arrivalTime: number // unix seconds
}

// an active alert, parsed once and shared by the map and the station page
export interface ServiceAlert {
  id: string
  type: string | null
  header: string
  description: string | null
  // route/stop pairs from informed_entity; a route with no stop means the whole line
  entities: { route: string | null; stopId: string | null }[]
}

// a ServiceAlert as it applies to one station (or station complex)
export interface StationAlert {
  id: string
  type: string | null
  header: string
  description: string | null
  stationSpecific: boolean // names one of the station's platforms, not just a line
  lines: string[] // which of the station's lines it affects
  severity: AlertSeverity
}

// how disruptive an alert is, derived from the MTA's alert_type
export type AlertSeverity = 'major' | 'delay' | 'planned' | 'info'

export const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  major: 'Major',
  delay: 'Delays',
  planned: 'Planned work',
  info: 'Info',
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { major: 0, delay: 1, planned: 2, info: 3 }

// alert_type examples: "Delays", "Severe Delays", "Part Suspended", "Planned - Reroute", "Station Notice"
export function alertSeverity(type: string | null): AlertSeverity {
  const t = type?.toLowerCase() ?? ''
  if (t.startsWith('planned')) return 'planned'
  if (/suspend|severe|no trains/.test(t)) return 'major'
  if (/delay|slow|reroute|skipped|express to local|local to express|reduced service|multiple changes|cancel/.test(t)) {
    return 'delay'
  }
  return 'info'
}

// realtime route IDs -> the IDs used in Station.lines ('6X' -> '6', 'GS' -> 'S')
function normalizeRoute(routeId: string): string {
  if (['GS', 'FS', 'H'].includes(routeId)) return 'S'
  if (routeId === 'SI') return 'SIR'
  return routeId.length === 2 && routeId.endsWith('X') ? routeId[0] : routeId
}

const toNumber = (value: number | { toNumber(): number } | null | undefined) =>
  typeof value === 'number' ? value : value?.toNumber() ?? 0

export async function fetchArrivals(
  station: Station,
  stations: Station[]
): Promise<Record<'N' | 'S', Arrival[]>> {
  const feeds = [...new Set(station.lines.flatMap((line) => FEED_FOR_LINE[line] ?? []))]
  const names = new Map(stations.map((s) => [s.id, s.name]))
  const now = Date.now() / 1000
  const result: Record<'N' | 'S', Arrival[]> = { N: [], S: [] }

  const messages = await Promise.all(
    feeds.map(async (feed) => {
      const res = await fetch(FEED_BASE + feed)
      if (!res.ok) throw new Error(`MTA feed HTTP ${res.status}`)
      const buffer = new Uint8Array(await res.arrayBuffer())
      return GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(buffer)
    })
  )

  for (const message of messages) {
    for (const entity of message.entity) {
      const updates = entity.tripUpdate?.stopTimeUpdate
      if (!updates?.length) continue
      const terminalId = updates[updates.length - 1].stopId?.slice(0, -1) ?? ''

      for (const update of updates) {
        const direction = update.stopId === `${station.id}N` ? 'N' : update.stopId === `${station.id}S` ? 'S' : null
        const arrivalTime = toNumber(update.arrival?.time) || toNumber(update.departure?.time)
        if (!direction || arrivalTime < now - 30) continue
        result[direction].push({
          tripId: entity.tripUpdate?.trip.tripId ?? entity.id,
          route: normalizeRoute(entity.tripUpdate?.trip.routeId ?? ''),
          // express runs come through as '6X', '7X', '5X'
          isExpress: /^\dX$/.test(entity.tripUpdate?.trip.routeId ?? ''),
          destination: names.get(terminalId) ?? 'Train',
          arrivalTime,
        })
      }
    }
  }

  result.N.sort((a, b) => a.arrivalTime - b.arrivalTime)
  result.S.sort((a, b) => a.arrivalTime - b.arrivalTime)
  return result
}

export async function fetchDirectionLabels(stationId: string): Promise<Record<'N' | 'S', string>> {
  const fallback = { N: 'Northbound', S: 'Southbound' }
  try {
    const res = await fetch(`${STATION_INFO_URL}?gtfs_stop_id=${encodeURIComponent(stationId)}`)
    const [row] = await res.json()
    return {
      N: row?.north_direction_label || fallback.N,
      S: row?.south_direction_label || fallback.S,
    }
  } catch {
    return fallback
  }
}

interface RawAlertEntity {
  id: string
  alert: {
    active_period?: { start?: number; end?: number }[]
    informed_entity?: { route_id?: string; stop_id?: string }[]
    header_text?: { translation: { text: string; language: string }[] }
    description_text?: { translation: { text: string; language: string }[] }
    'transit_realtime.mercury_alert'?: { alert_type?: string }
  }
}

const englishText = (t?: { translation: { text: string; language: string }[] }) =>
  t?.translation.find((tr) => tr.language === 'en')?.text ?? null

// realtime stop IDs carry a direction ('235N'); stations are stored by parent ID ('235')
const parentStopId = (stopId: string) => (/^[A-Z0-9]{3}[NS]$/.test(stopId) ? stopId.slice(0, 3) : stopId)

const ALERTS_TTL_MS = 30_000
let alertsCache: { at: number; promise: Promise<ServiceAlert[]> } | null = null

// every active alert in the system; cached briefly so the map and station page share one request
export function fetchServiceAlerts(): Promise<ServiceAlert[]> {
  if (alertsCache && Date.now() - alertsCache.at < ALERTS_TTL_MS) return alertsCache.promise

  const promise = (async () => {
    const res = await fetch(ALERTS_URL)
    if (!res.ok) throw new Error(`MTA alerts HTTP ${res.status}`)
    const { entity } = (await res.json()) as { entity: RawAlertEntity[] }
    const now = Date.now() / 1000

    return entity
      .filter(({ alert }) => {
        const periods = alert.active_period ?? []
        return !periods.length || periods.some((p) => (p.start ?? 0) <= now && (!p.end || p.end >= now))
      })
      .map(({ id, alert }) => ({
        id,
        type: alert['transit_realtime.mercury_alert']?.alert_type ?? null,
        header: englishText(alert.header_text) ?? 'Service alert',
        description: englishText(alert.description_text),
        entities: (alert.informed_entity ?? []).map((e) => ({
          route: e.route_id ? normalizeRoute(e.route_id) : null,
          stopId: e.stop_id ? parentStopId(e.stop_id) : null,
        })),
      }))
  })()

  alertsCache = { at: Date.now(), promise }
  // don't keep a failed request around for the whole TTL
  promise.catch(() => {
    if (alertsCache?.promise === promise) alertsCache = null
  })
  return promise
}

// alerts touching any of these stops, or any line that serves them. Pass every stop in a
// complex to get hub-wide alerts (useful for transfers).
export function alertsForStops(alerts: ServiceAlert[], stops: Station[]): StationAlert[] {
  const linesAtStop = new Map(stops.map((s) => [s.id, s.lines]))
  const allLines = new Set(stops.flatMap((s) => s.lines))
  const result: StationAlert[] = []

  for (const alert of alerts) {
    const lines = new Set<string>()
    let stationSpecific = false

    for (const { route, stopId } of alert.entities) {
      if (stopId) {
        const servedHere = linesAtStop.get(stopId)
        if (!servedHere) continue
        stationSpecific = true
        if (route) {
          if (servedHere.includes(route)) lines.add(route)
        } else {
          servedHere.forEach((l) => lines.add(l))
        }
      } else if (route && allLines.has(route)) {
        lines.add(route)
      }
    }

    if (!stationSpecific && !lines.size) continue
    result.push({
      id: alert.id,
      type: alert.type,
      header: alert.header,
      description: alert.description,
      stationSpecific,
      lines: sortLines([...lines]),
      severity: alertSeverity(alert.type),
    })
  }

  // station-specific alerts first, then the most disruptive
  return result.sort(
    (a, b) =>
      Number(b.stationSpecific) - Number(a.stationSpecific) ||
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
  )
}
