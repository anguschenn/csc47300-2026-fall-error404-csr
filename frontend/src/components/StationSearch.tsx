import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { LINE_COLORS } from '../lib/mta'
import { HomeIcon, LocateIcon, MapPinIcon, PencilIcon, PlusIcon, SearchIcon, WorkIcon } from './icons'
import type { StationComplex } from '../lib/stationComplexes'
import './StationSearch.css'

export interface PlaceResult {
  label: string
  latitude: number
  longitude: number
}

interface StationSearchProps {
  complexes: StationComplex[]
  // saved commute stops from the profile, shown before the user types
  homeStationId?: string | null
  workStationId?: string | null
  // opens the profile so Home/Work can be set; omitted when signed out
  onEditCommute?: () => void
  onPickStation: (complex: StationComplex) => void
  onPickPlace: (place: PlaceResult) => void
}

// NYC Planning Labs geocoder: free, no key, NYC-only, built for autocomplete
const GEOSEARCH_URL = 'https://geosearch.planninglabs.nyc/v2/autocomplete'
const MAX_STATIONS = 6
const MAX_PLACES = 4
const PLACE_DEBOUNCE_MS = 300

const ABBREVIATIONS: Record<string, string> = {
  street: 'st', avenue: 'av', ave: 'av', square: 'sq', place: 'pl', road: 'rd',
  boulevard: 'blvd', parkway: 'pkwy', center: 'ctr', centre: 'ctr', junction: 'jct',
  heights: 'hts', park: 'pk', east: 'e', west: 'w', north: 'n', south: 's', saint: 'st',
}

// "W. 14th Street" and "w 4 st" both become MTA-style tokens: ['w', '14', 'st']
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/(\d+)(st|nd|rd|th)\b/g, '$1')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => ABBREVIATIONS[t] ?? t)
}

interface IndexedComplex {
  complex: StationComplex
  name: string
  tokens: string[]
}

type Option =
  | { kind: 'station'; complex: StationComplex }
  | { kind: 'place'; place: PlaceResult }
  | { kind: 'saved'; complex: StationComplex; role: CommuteRole }
  | { kind: 'edit-commute' }
  | { kind: 'locate' }

type CommuteRole = 'home' | 'work' | 'home-work'

const COMMUTE_LABELS: Record<CommuteRole, string> = {
  home: 'Home',
  work: 'Work',
  'home-work': 'Home & Work',
}

// saved ids are GTFS stop ids, but the map groups stops into complexes
function findComplex(complexes: StationComplex[], id?: string | null): StationComplex | undefined {
  const key = id?.trim().toLowerCase()
  if (!key) return undefined
  return complexes.find(
    (complex) =>
      complex.id.toLowerCase() === key ||
      complex.stops.some((stop) => stop.id.toLowerCase() === key)
  )
}

const optionGroup = (option: Option): string => {
  switch (option.kind) {
    case 'saved':
    case 'edit-commute':
      return 'Your commute'
    case 'station':
      return 'Stations'
    case 'place':
      return 'Places · nearest stations'
    case 'locate':
      return 'Nearby'
  }
}

function LineBullets({ lines }: { lines: string[] }) {
  return (
    <span className="station-search-lines">
      {lines.map((line) => (
        <span
          key={line}
          className="station-search-bullet"
          style={{
            background: LINE_COLORS[line] ?? '#808183',
            color: ['N', 'Q', 'R', 'W'].includes(line) ? '#000' : '#fff',
          }}
        >
          {line}
        </span>
      ))}
    </span>
  )
}

export function StationSearch({
  complexes,
  homeStationId,
  workStationId,
  onEditCommute,
  onPickStation,
  onPickPlace,
}: StationSearchProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  // geocoder results tagged with the text they answer, so stale ones are ignored
  const [placeResult, setPlaceResult] = useState<{ text: string; places: PlaceResult[] } | null>(null)
  const [locateError, setLocateError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const index = useMemo<IndexedComplex[]>(
    () =>
      complexes.map((complex) => ({
        complex,
        name: tokenize(complex.name).join(' '),
        // every stop name in the hub, so "Port Authority" finds Times Sq
        tokens: [...new Set(tokenize([complex.name, ...complex.stops.map((s) => s.name)].join(' ')))],
      })),
    [complexes]
  )

  const queryTokens = useMemo(() => tokenize(query), [query])
  const placeText = query.trim()
  const geocodable = placeText.length >= 3
  const placesLoading = geocodable && placeResult?.text !== placeText
  const places = useMemo(
    () => (geocodable && placeResult?.text === placeText ? placeResult.places : []),
    [geocodable, placeResult, placeText]
  )

  const stations = useMemo(() => {
    if (!queryTokens.length) return []
    const joined = queryTokens.join(' ')
    return index
      .filter(({ tokens }) =>
        queryTokens.every((q, i) => {
          // finished numbers match exactly, so "14 st" doesn't pull in 145 St
          const exact = /^\d+$/.test(q) && i < queryTokens.length - 1
          return tokens.some((t) => (exact ? t === q : t.startsWith(q)))
        })
      )
      .map((entry) => ({
        entry,
        // exact/prefix name matches first, then busier hubs
        score: (entry.name === joined ? 4 : 0) + (entry.name.startsWith(joined) ? 2 : 0) + entry.complex.lines.length / 100,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_STATIONS)
      .map(({ entry }) => entry.complex)
  }, [index, queryTokens])

  // geocode addresses and landmarks as the user types
  useEffect(() => {
    if (!geocodable) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch(`${GEOSEARCH_URL}?text=${encodeURIComponent(placeText)}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((data: { features?: { properties: { label: string }; geometry: { coordinates: [number, number] } }[] }) => {
          const seen = new Set<string>()
          const found = (data.features ?? [])
            .map((f) => ({
              label: f.properties.label.replace(/, USA$/, ''),
              longitude: f.geometry.coordinates[0],
              latitude: f.geometry.coordinates[1],
            }))
            .filter((p) => !seen.has(p.label) && seen.add(p.label))
            .slice(0, MAX_PLACES)
          setPlaceResult({ text: placeText, places: found })
        })
        .catch((err) => {
          if (err.name !== 'AbortError') setPlaceResult({ text: placeText, places: [] })
        })
    }, PLACE_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [geocodable, placeText])

  // the stops saved on the profile, so they can be one click from the map
  const savedOptions = useMemo<Option[]>(() => {
    const home = findComplex(complexes, homeStationId)
    const work = findComplex(complexes, workStationId)

    if (home && work && home.id === work.id) {
      return [{ kind: 'saved', complex: home, role: 'home-work' }]
    }

    const saved: Option[] = []
    if (home) saved.push({ kind: 'saved', complex: home, role: 'home' })
    if (work) saved.push({ kind: 'saved', complex: work, role: 'work' })
    return saved
  }, [complexes, homeStationId, workStationId])

  const options: Option[] = useMemo(() => {
    const typedOptions: Option[] = [
      ...stations.map((complex) => ({ kind: 'station' as const, complex })),
      ...places.map((place) => ({ kind: 'place' as const, place })),
    ]

    // quick access only in the untouched field, never mixed with search hits
    if (query.trim()) return typedOptions

    return [
      ...savedOptions,
      ...(onEditCommute ? [{ kind: 'edit-commute' as const }] : []),
      { kind: 'locate' as const },
    ]
  }, [stations, places, query, savedOptions, onEditCommute])

  // close when clicking anywhere else
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const locateMe = () => {
    if (!navigator.geolocation) {
      setLocateError('Location is not supported in this browser.')
      return
    }
    if (!window.isSecureContext) {
      setLocateError('Location only works over https or on localhost.')
      return
    }
    setLocateError(null)

    const onFound = ({ coords }: GeolocationPosition) => {
      onPickPlace({ label: 'Your location', latitude: coords.latitude, longitude: coords.longitude })
      setOpen(false)
    }
    const onFailed = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        setLocateError('Location is blocked. Allow it for this site, and for your browser in system settings.')
      } else if (err.code === err.TIMEOUT) {
        setLocateError('Finding your location took too long. Try again.')
      } else {
        setLocateError('Your location is unavailable right now. Check that location services are on.')
      }
    }

    // laptops without GPS can be slow to give a precise fix, so fall back to a
    // quicker Wi-Fi estimate (or a recent cached one) before giving up
    navigator.geolocation.getCurrentPosition(
      onFound,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) return onFailed(err)
        navigator.geolocation.getCurrentPosition(onFound, onFailed, {
          enableHighAccuracy: false,
          timeout: 15_000,
          maximumAge: 5 * 60_000,
        })
      },
      { enableHighAccuracy: true, timeout: 8_000 }
    )
  }

  const choose = (option: Option) => {
    if (option.kind === 'locate') {
      locateMe()
      return
    }
    if (option.kind === 'edit-commute') {
      onEditCommute?.()
    } else if (option.kind === 'saved') {
      // keep the field empty so the commute shortcuts stay one click away
      onPickStation(option.complex)
      setQuery('')
    } else if (option.kind === 'station') {
      onPickStation(option.complex)
      setQuery(option.complex.name)
    } else {
      onPickPlace(option.place)
      setQuery(option.place.label)
    }
    setOpen(false)
    inputRef.current?.blur()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      if (!options.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (i + step + options.length) % options.length)
    } else if (e.key === 'Enter' && open && options[active]) {
      e.preventDefault()
      choose(options[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const optionId = (i: number) => `${listId}-opt-${i}`
  const showList = open && (options.length > 0 || placesLoading || queryTokens.length > 0)

  return (
    <div ref={rootRef} className="station-search" role="search">
      <div className="station-search-field">
        <SearchIcon className="station-search-icon" size={16} />
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder="Search a station or address"
          aria-label="Search stations or addresses"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && options[active] ? optionId(active) : undefined}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
            setOpen(true)
            setLocateError(null)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
      </div>

      {locateError && <div className="station-search-error">{locateError}</div>}

      {showList && (
        <ul className="station-search-results" id={listId} role="listbox">
          {options.map((option, i) => {
            const group = optionGroup(option)
            const showGroup = i === 0 || optionGroup(options[i - 1]) !== group
            return (
              <li key={i} role="presentation">
                {showGroup && <div className="station-search-group">{group}</div>}
                <div
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  className={`station-search-option${i === active ? ' active' : ''}${
                    option.kind === 'edit-commute' ? ' station-search-option-edit' : ''
                  }`}
                  onPointerEnter={() => setActive(i)}
                  // pointerdown so the input's blur doesn't eat the click
                  onPointerDown={(e) => {
                    e.preventDefault()
                    choose(option)
                  }}
                >
                  {option.kind === 'station' && (
                    <>
                      <span className="station-search-name">{option.complex.name}</span>
                      <LineBullets lines={option.complex.lines} />
                    </>
                  )}
                  {option.kind === 'saved' && (
                    <>
                      <span className="station-search-name station-search-with-icon">
                        {option.role === 'work' ? (
                          <WorkIcon className="station-search-option-icon" size={15} />
                        ) : (
                          <HomeIcon className="station-search-option-icon" size={15} />
                        )}
                        <span className="station-search-role">{COMMUTE_LABELS[option.role]}</span>
                        <span className="station-search-saved-name">{option.complex.name}</span>
                      </span>
                      <LineBullets lines={option.complex.lines} />
                    </>
                  )}
                  {option.kind === 'edit-commute' && (
                    <span className="station-search-name station-search-with-icon">
                      {savedOptions.length ? (
                        <PencilIcon className="station-search-option-icon" size={15} />
                      ) : (
                        <PlusIcon className="station-search-option-icon" size={15} />
                      )}
                      <span>
                        {savedOptions.length ? 'Edit home & work' : 'Set home & work stations'}
                      </span>
                    </span>
                  )}
                  {option.kind === 'place' && (
                    <span className="station-search-name station-search-with-icon">
                      <MapPinIcon className="station-search-option-icon" size={15} />
                      <span>{option.place.label}</span>
                    </span>
                  )}
                  {option.kind === 'locate' && (
                    <span className="station-search-name station-search-with-icon">
                      <LocateIcon className="station-search-option-icon" size={15} />
                      <span>Stations near me</span>
                    </span>
                  )}
                </div>
              </li>
            )
          })}
          {placesLoading && !places.length && <li className="station-search-hint">Looking up places…</li>}
          {!placesLoading && !options.length && queryTokens.length > 0 && (
            <li className="station-search-hint">No stations or places match “{query.trim()}”.</li>
          )}
        </ul>
      )}
    </div>
  )
}
