import type { Station } from '../types/station'

// One map stop: every GTFS stop that shares an MTA complex_id (e.g. the three
// Atlantic Av-Barclays Ctr platforms). Stations without a complex_id stand alone.
export interface StationComplex {
  id: string
  name: string
  borough: string
  lines: string[]
  latitude: number
  longitude: number
  ada: number // 0 none, 1 every stop fully accessible, 2 some/partial
  stops: Station[]
}

// MTA map order, so bullets read 1 2 3 ... A C E ... instead of seed order
const LINE_ORDER = [
  '1', '2', '3', '4', '5', '6', '7',
  'A', 'C', 'E', 'B', 'D', 'F', 'M', 'G', 'J', 'Z', 'L', 'N', 'Q', 'R', 'W', 'S', 'SIR',
]

const lineRank = (line: string) => {
  const i = LINE_ORDER.indexOf(line)
  return i === -1 ? LINE_ORDER.length : i
}

export const sortLines = (lines: string[]) => [...lines].sort((a, b) => lineRank(a) - lineRank(b))

// complexes whose stop names don't combine into a readable label
const NAME_OVERRIDES: Record<string, string> = {
  '605': '168 St-Washington Hts',
  '611': 'Times Sq-42 St / Port Authority',
  '624': 'World Trade Center / Chambers St / Park Pl',
}

function complexName(complexId: string, stops: Station[]): string {
  if (NAME_OVERRIDES[complexId]) return NAME_OVERRIDES[complexId]
  // busiest stop's name first, e.g. "Borough Hall / Court St"
  const names = [...stops].sort((a, b) => b.lines.length - a.lines.length).map((s) => s.name)
  return [...new Set(names)].join(' / ')
}

export function groupStationsByComplex(stations: Station[]): StationComplex[] {
  const groups = new Map<string, Station[]>()
  for (const station of stations) {
    const key = station.complex_id || `stop:${station.id}`
    const group = groups.get(key)
    if (group) group.push(station)
    else groups.set(key, [station])
  }

  return [...groups.entries()].map(([key, stops]) => {
    const placed = stops.filter((s) => s.latitude && s.longitude)
    const avg = (pick: (s: Station) => number) =>
      placed.length ? placed.reduce((sum, s) => sum + pick(s), 0) / placed.length : 0
    const allFull = stops.every((s) => s.ada === 1)
    const anyAccess = stops.some((s) => s.ada > 0)

    return {
      id: key,
      name: stops.length === 1 ? stops[0].name : complexName(key, stops),
      borough: stops[0].borough,
      lines: sortLines([...new Set(stops.flatMap((s) => s.lines))]),
      latitude: avg((s) => s.latitude),
      longitude: avg((s) => s.longitude),
      ada: allFull ? 1 : anyAccess ? 2 : 0,
      stops,
    }
  })
}

// the GTFS stop inside a complex where this line actually stops
export function stopForLine(complex: StationComplex, line: string): Station | undefined {
  return complex.stops.find((s) => s.lines.includes(line))
}

export function stationUrl(station: Station, line?: string): string {
  return line ? `/stations/${station.id}?line=${encodeURIComponent(line)}` : `/stations/${station.id}`
}
