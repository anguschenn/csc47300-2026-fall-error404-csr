import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './StationMap.css'
import type { Station } from '../types/station'
import type { SubwayLineFeatureCollection } from '../types/subwayLine'
import { LINE_COLORS, alertsForStops, fetchServiceAlerts, type ServiceAlert } from '../lib/mta'
import { groupStationsByComplex, stationUrl, stopForLine, type StationComplex } from '../lib/stationComplexes'
import { StationSearch, type PlaceResult } from './StationSearch'
import { MAP_PIN_SVG } from './icons'

interface StationMapProps {
  stations: Station[]
  apiUrl?: string
  // line is set when the user picked one line at a multi-line stop
  onStationClick?: (station: Station, line?: string) => void
  // show the station / address search box
  searchable?: boolean
  // saved commute stops, offered as shortcuts before the user types
  homeStationId?: string | null
  workStationId?: string | null
  onEditCommute?: () => void
}

const ALERTS_REFRESH_MS = 60_000
const MAX_POPUP_ALERTS = 3

const NEAREST_COUNT = 3
const WALK_MPH = 3
// street grids make real walks longer than a straight line
const WALK_DETOUR = 1.25

// straight-line distance in miles
function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLng = (lng2 - lng1) * rad
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(a))
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// bounds around nyc
const NYC_BOUNDS: L.LatLngBoundsExpression = [
  [40.48, -74.30],
  [40.94, -73.68],
]

export function StationMap({
  stations,
  apiUrl,
  onStationClick,
  searchable = false,
  homeStationId,
  workStationId,
  onEditCommute,
}: StationMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<L.Map | null>(null)
  const markersLayerRef = useRef<L.LayerGroup | null>(null)
  const placeLayerRef = useRef<L.LayerGroup | null>(null)
  // complex id -> its clickable marker, so search can open a station's popup
  const hitTargetsRef = useRef(new Map<string, L.CircleMarker>())
  const [lineColors, setLineColors] = useState<Record<string, string>>({})
  const [tileError, setTileError] = useState(false)
  // read when a popup opens, so refreshing alerts doesn't rebuild every marker
  const alertsRef = useRef<ServiceAlert[]>([])

  const resolvedApiUrl = apiUrl || (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:8000'

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return

    const map = L.map(mapContainerRef.current, {
      center: [40.73061, -73.935242],
      zoom: 11,
      minZoom: 10,
      maxZoom: 18,
      maxBounds: NYC_BOUNDS,
      maxBoundsViscosity: 1.0,
      zoomControl: false,
    })

    // Keep zoom controls accessible below the menu overlay on the landing map.
    L.control.zoom({ position: 'bottomleft' }).addTo(map)

    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    })

    let failedTiles = 0
    tileLayer.on('tileerror', () => {
      failedTiles++
      if (failedTiles >= 3) setTileError(true)
    })
    tileLayer.addTo(map)

    // keep lines below markers
    map.createPane('subwayLines').style.zIndex = '400'
    map.createPane('stationMarkers').style.zIndex = '450'

    markersLayerRef.current = L.layerGroup().addTo(map)
    placeLayerRef.current = L.layerGroup().addTo(map)
    mapInstanceRef.current = map

    // fetch subway line tracks from backend
    fetch(`${resolvedApiUrl}/api/v1/subway-lines/geojson`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((geojsonData: SubwayLineFeatureCollection) => {
        if (!mapInstanceRef.current) return

        const colors: Record<string, string> = {}
        geojsonData.features.forEach((feat) => {
          const s = feat.properties?.service || feat.properties?.id
          if (s && feat.properties?.color) {
            colors[s] = feat.properties.color
          }
        })
        setLineColors(colors)

        L.geoJSON(geojsonData, {
          pane: 'subwayLines',
          style: (feature) => ({
            color: feature?.properties?.color || '#808183',
            weight: 3.5,
            opacity: 0.9,
            lineCap: 'round',
            lineJoin: 'round',
          }),
          onEachFeature: (feature, layer) => {
            const service = feature?.properties?.service || feature?.properties?.id || ''
            const name = feature?.properties?.name || ''
            if (service) {
              layer.bindTooltip(
                `<strong>${service} Train</strong>${name ? `<br/><span class="subway-line-tooltip-name">${name}</span>` : ''}`,
                { sticky: true, direction: 'top', opacity: 0.95 }
              )
            }
          },
        }).addTo(map)
      })
      .catch((err) => console.warn('Could not load subway lines:', err))

    return () => {
      map.remove()
      mapInstanceRef.current = null
      markersLayerRef.current = null
      placeLayerRef.current = null
    }
  }, [resolvedApiUrl])

  useEffect(() => {
    const load = () =>
      fetchServiceAlerts()
        .then((alerts) => {
          alertsRef.current = alerts
        })
        .catch((err) => console.warn('Could not load service alerts:', err))
    load()
    const timer = setInterval(load, ALERTS_REFRESH_MS)
    return () => clearInterval(timer)
  }, [])

  // one dot per station complex (transfer hubs collapse into a single stop)
  const complexes = useMemo(() => groupStationsByComplex(stations), [stations])

  useEffect(() => {
    const markersLayer = markersLayerRef.current
    if (!markersLayer) return

    markersLayer.clearLayers()
    hitTargetsRef.current.clear()

    complexes.forEach((complex) => {
      if (!complex.latitude || !complex.longitude) return

      // transfer hubs get a slightly larger dot
      const baseRadius = complex.stops.length > 1 ? 4.5 : 3.5

      // visual dot
      const marker = L.circleMarker([complex.latitude, complex.longitude], {
        pane: 'stationMarkers',
        radius: baseRadius,
        fillColor: '#111827',
        color: '#ffffff',
        weight: 2,
        opacity: 1,
        fillOpacity: 1,
        interactive: false,
      })

      // invisible larger click target
      const hitTarget = L.circleMarker([complex.latitude, complex.longitude], {
        pane: 'stationMarkers',
        radius: 13,
        opacity: 0,
        fillOpacity: 0,
        stroke: false,
      })

      hitTarget.on('mouseover', () => {
        marker.setRadius(baseRadius + 2)
        marker.setStyle({ weight: 2.5 })
        marker.bringToFront()
      })

      hitTarget.on('mouseout', () => {
        marker.setRadius(baseRadius)
        marker.setStyle({ weight: 2 })
      })

      const badgeStyle = (line: string) => {
        const bg = lineColors[line] || LINE_COLORS[line] || '#333'
        const txtColor = ['N', 'Q', 'R', 'W'].includes(line.toUpperCase()) ? '#000' : '#fff'
        return `background:${bg};color:${txtColor};`
      }

      const pickLine = Boolean(onStationClick) && complex.lines.length > 1

      // swap "[A]" route codes in alert text for mini bullets
      const withBullets = (text: string) =>
        escapeHtml(text).replace(/\[([A-Z0-9]{1,3})\]/g, (match, code: string) => {
          const route = /^\dX$/.test(code) ? code[0] : code
          return route in LINE_COLORS
            ? `<span class="station-badge station-badge-mini" style="${badgeStyle(route)}">${route}</span>`
            : match
        })

      const buildPopup = () => {
        const alerts = alertsForStops(alertsRef.current, complex.stops)
        const alertedLines = new Set(alerts.flatMap((a) => a.lines))

        // with several lines, each bullet is a link to that line's platform
        const linesBadges = complex.lines
          .map((line) => {
            const stop = stopForLine(complex, line)
            const alertClass = alertedLines.has(line) ? ' has-alert' : ''
            const label = `${line} train${alertedLines.has(line) ? ' (active alert)' : ''}`
            if (pickLine && stop) {
              return `<a class="station-badge station-line-link${alertClass}" style="${badgeStyle(line)}"
                href="${stationUrl(stop, line)}" data-stop-id="${stop.id}" data-line="${line}"
                title="${label} arrivals" aria-label="${label} arrivals">${line}</a>`
            }
            return `<span class="station-badge${alertClass}" style="${badgeStyle(line)}" title="${label}">${line}</span>`
          })
          .join(' ')

        const adaHtml =
          complex.ada > 0
            ? `<div class="station-ada-accessible">♿ ${
                complex.ada === 1 ? 'Fully Accessible' : 'Partially Accessible'
              }</div>`
            : ''

        const alertsHtml = alerts.length
          ? `<div class="station-popup-alerts">
              <div class="station-popup-alerts-title">⚠️ ${alerts.length} active alert${alerts.length > 1 ? 's' : ''}</div>
              <ul>
                ${alerts
                  .slice(0, MAX_POPUP_ALERTS)
                  .map((a) => `<li>${withBullets(a.header)}</li>`)
                  .join('')}
              </ul>
              ${
                alerts.length > MAX_POPUP_ALERTS
                  ? `<div class="station-popup-alerts-more">+${alerts.length - MAX_POPUP_ALERTS} more on the station page</div>`
                  : ''
              }
            </div>`
          : ''

        let actionHtml = ''
        if (onStationClick && pickLine) {
          actionHtml = '<div class="station-popup-hint">Pick a line for live arrivals &amp; alerts</div>'
        } else if (onStationClick) {
          const stop = complex.stops[0]
          actionHtml = `<a class="station-popup-link" href="${stationUrl(stop, complex.lines[0])}"
            data-stop-id="${stop.id}" data-line="${complex.lines[0] ?? ''}">Live arrivals &amp; alerts →</a>`
        }

        return `
          <div class="station-popup">
            <h4 class="station-popup-title">${escapeHtml(complex.name)}</h4>
            <span class="station-popup-borough">${escapeHtml(complex.borough)}</span>
            ${pickLine ? actionHtml : ''}
            <div class="station-badges-row">${linesBadges}</div>
            ${adaHtml}
            ${alertsHtml}
            ${pickLine ? '' : actionHtml}
          </div>
        `
      }

      hitTarget.bindPopup(buildPopup, {
        closeButton: true,
        autoPan: true,
        offset: [0, -4],
        maxWidth: 280,
      })

      hitTarget.bindTooltip(complex.name, {
        direction: 'top',
        offset: [0, -6],
        opacity: 0.9,
      })

      if (onStationClick) {
        hitTarget.on('popupopen', (e) => {
          const links = e.popup.getElement()?.querySelectorAll<HTMLAnchorElement>('a[data-stop-id]') ?? []
          links.forEach((link) => {
            link.onclick = (ev) => {
              // let cmd/ctrl/shift/middle-click open a new tab natively
              if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return
              const stop = complex.stops.find((s) => s.id === link.dataset.stopId)
              if (!stop) return
              ev.preventDefault()
              onStationClick(stop, link.dataset.line || undefined)
            }
          })
        })
      }

      marker.addTo(markersLayer)
      hitTarget.addTo(markersLayer)
      hitTargetsRef.current.set(complex.id, hitTarget)
    })
  }, [complexes, lineColors, onStationClick])

  // fly to a station and open its popup (line picker, alerts)
  const selectComplex = useCallback((complex: StationComplex) => {
    const map = mapInstanceRef.current
    const target = hitTargetsRef.current.get(complex.id)
    if (!map || !target) return
    map.closePopup()
    map.flyTo([complex.latitude, complex.longitude], Math.max(map.getZoom(), 15), { duration: 0.8 })
    map.once('moveend', () => target.openPopup())
  }, [])

  // drop a pin on a searched place and list the closest stations
  const selectPlace = useCallback(
    (place: PlaceResult) => {
      const map = mapInstanceRef.current
      const layer = placeLayerRef.current
      if (!map || !layer) return
      layer.clearLayers()

      const nearest = complexes
        .filter((c) => c.latitude && c.longitude)
        .map((c) => ({ complex: c, miles: milesBetween(place.latitude, place.longitude, c.latitude, c.longitude) }))
        .sort((a, b) => a.miles - b.miles)
        .slice(0, NEAREST_COUNT)

      const listHtml = nearest
        .map(({ complex, miles }) => {
          const walkMin = Math.max(1, Math.round(((miles * WALK_DETOUR) / WALK_MPH) * 60))
          const badges = complex.lines
            .map((l) => {
              const txt = ['N', 'Q', 'R', 'W'].includes(l) ? '#000' : '#fff'
              return `<span class="station-badge" style="background:${LINE_COLORS[l] ?? '#333'};color:${txt};">${l}</span>`
            })
            .join('')
          return `<li><button type="button" class="nearest-station" data-complex-id="${escapeHtml(complex.id)}">
              <span class="nearest-station-name">${escapeHtml(complex.name)}</span>
              <span class="nearest-station-meta">${badges}&nbsp;· ${miles.toFixed(1)} mi · ~${walkMin} min walk</span>
            </button></li>`
        })
        .join('')

      const pin = L.marker([place.latitude, place.longitude], {
        icon: L.divIcon({ className: 'place-pin', html: MAP_PIN_SVG, iconSize: [30, 30], iconAnchor: [15, 29] }),
        keyboard: false,
      })
      pin.bindPopup(
        `<div class="station-popup">
          <h4 class="station-popup-title">${escapeHtml(place.label)}</h4>
          <span class="station-popup-borough">Nearest stations</span>
          <ul class="nearest-list">${listHtml}</ul>
        </div>`,
        { offset: [0, -26], maxWidth: 280 }
      )
      pin.on('popupopen', (e) => {
        e.popup.getElement()?.querySelectorAll<HTMLButtonElement>('[data-complex-id]').forEach((btn) => {
          btn.onclick = () => {
            const hit = nearest.find((n) => n.complex.id === btn.dataset.complexId)
            if (hit) selectComplex(hit.complex)
          }
        })
      })
      pin.addTo(layer)

      // frame the pin together with its nearest stations
      const bounds = L.latLngBounds([[place.latitude, place.longitude]])
      nearest.forEach(({ complex }) => bounds.extend([complex.latitude, complex.longitude]))
      map.closePopup()
      map.flyToBounds(bounds.pad(0.35), { maxZoom: 16, duration: 0.8 })
      map.once('moveend', () => pin.openPopup())
    },
    [complexes, selectComplex]
  )

  return (
    <div className="station-map-wrapper">
      <div ref={mapContainerRef} className="station-map-container" />

      {searchable && (
        <StationSearch
          complexes={complexes}
          homeStationId={homeStationId}
          workStationId={workStationId}
          onEditCommute={onEditCommute}
          onPickStation={selectComplex}
          onPickPlace={selectPlace}
        />
      )}

      {tileError && (
        <div className="tile-error-banner">
          ⚠️ Map tiles unavailable. Subway lines and stations are still active.
        </div>
      )}
    </div>
  )
}
