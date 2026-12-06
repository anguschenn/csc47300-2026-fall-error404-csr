import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { LINE_COLORS } from '../lib/mta'
import { LocateIcon, MapPinIcon, SearchIcon } from './icons'
import type { StationComplex } from '../lib/stationComplexes'
import './StationSearch.css'

export interface PlaceResult {
  label: string
  latitude: number
  longitude: number
}

interface StationSearchProps {
  complexes: StationComplex[]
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
  | { kind: 'locate' }

export function StationSearch({ complexes, onPickStation, onPickPlace }: StationSearchProps) {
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

  const options: Option[] = useMemo(
    () => [
      ...stations.map((complex) => ({ kind: 'station' as const, complex })),
      ...places.map((place) => ({ kind: 'place' as const, place })),
      ...(query.trim() ? [] : [{ kind: 'locate' as const }]),
    ],
    [stations, places, query]
  )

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
    setLocateError(null)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        onPickPlace({ label: 'Your location', latitude: coords.latitude, longitude: coords.longitude })
        setOpen(false)
      },
      () => setLocateError('Could not get your location. Check browser permissions.'),
      { enableHighAccuracy: true, timeout: 10_000 }
    )
  }

  const choose = (option: Option) => {
    if (option.kind === 'locate') {
      locateMe()
      return
    }
    if (option.kind === 'station') {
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
  const firstPlace = stations.length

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
            const groupHeader =
              option.kind === 'station' && i === 0 ? 'Stations'
              : option.kind === 'place' && i === firstPlace ? 'Places · nearest stations'
              : null
            return (
              <li key={i} role="presentation">
                {groupHeader && <div className="station-search-group">{groupHeader}</div>}
                <div
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  className={`station-search-option${i === active ? ' active' : ''}`}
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
                      <span className="station-search-lines">
                        {option.complex.lines.map((l) => (
                          <span
                            key={l}
                            className="station-search-bullet"
                            style={{
                              background: LINE_COLORS[l] ?? '#808183',
                              color: ['N', 'Q', 'R', 'W'].includes(l) ? '#000' : '#fff',
                            }}
                          >
                            {l}
                          </span>
                        ))}
                      </span>
                    </>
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
