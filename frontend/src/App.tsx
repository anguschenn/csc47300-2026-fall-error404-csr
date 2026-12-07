import { useState, useEffect, useCallback, useRef } from 'react'
import { Routes, Route, useNavigate, useLocation, matchPath, Link, Navigate, type Location } from 'react-router-dom'
import { RequireAuth } from './components/RequireAuth'
import { SafeCommutePage } from './pages/SafeCommutePage'
import { StationMap } from './components/StationMap'
import { MovableMenu } from './components/MovableMenu'
import { AuthModal } from './components/AuthModal'
import { StationPage } from './pages/StationPage'
import { ReportsPage } from './pages/ReportsPage'
import { ProfileModalRoute } from './components/ProfileModal'
import { useAuth } from './context/useAuth'
import type { Station } from './types/station'
import { stationUrl } from './lib/stationComplexes'
import './App.css'

interface ConnectionStatus {
  loading: boolean
  connected: boolean
  message: string
}

function ProfileRedirect() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return null
  if (!user) return <Navigate to="/" replace />
  return <Navigate to={`/profile/${user.id}`} replace state={location.state} />
}

function App() {
  const apiUrl = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:8000'
  const { user, profile, isPasswordRecovery, clearPasswordRecovery } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation
  const routeLocation = backgroundLocation ?? location
  const isSafeCommutePage = Boolean(matchPath('/safe-commute', routeLocation.pathname)
    || matchPath('/safe-commute/chats/:tripId', routeLocation.pathname))
  const hasWorkspacePanel = isSafeCommutePage || Boolean(matchPath('/reports', routeLocation.pathname))
  const isMapWorkspace = !matchPath('/stations/:stationId', routeLocation.pathname)
  const stationNavigateRef = useRef(navigate)

  const [status, setStatus] = useState<ConnectionStatus>({
    loading: true,
    connected: false,
    message: 'Checking backend connection...'
  })
  const [stations, setStations] = useState<Station[]>([])
  const [loadingStations, setLoadingStations] = useState(false)
  const [authModalOpen, setAuthModalOpen] = useState(false)

  useEffect(() => {
    fetch(`${apiUrl}/api/health`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((data: { message?: string }) => {
        setStatus({
          loading: false,
          connected: true,
          message: data.message || 'Connected'
        })
        setLoadingStations(true)
        return fetch(`${apiUrl}/api/v1/stations`)
      })
      .then((res) => {
        if (res && res.ok) return res.json()
        return []
      })
      .then((data: Station[]) => {
        if (Array.isArray(data)) {
          setStations(data)
        }
      })
      .catch(() => {
        setStatus({
          loading: false,
          connected: false,
          message: 'Offline (FastAPI not detected on port 8000)'
        })
      })
      .finally(() => {
        setLoadingStations(false)
      })
  }, [apiUrl])

  useEffect(() => {
    stationNavigateRef.current = navigate
  }, [navigate])

  const openStation = useCallback((station: Station, line?: string) => {
    stationNavigateRef.current(stationUrl(station, line))
  }, [])

  const openProfile = useCallback(() => {
    if (!user) return
    navigate(`/profile/${user.id}`, { state: { backgroundLocation: location } })
  }, [user, navigate, location])

  const userDisplayName =
    profile?.display_name ||
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'Commuter'

  const menuPanel = isMapWorkspace ? (
    <Routes location={routeLocation}>
      <Route path="/reports" element={<ReportsPage stations={stations} />} />
      <Route path="/safe-commute" element={
        <RequireAuth><SafeCommutePage key={user?.id} stations={stations} /></RequireAuth>
      } />
      <Route path="/safe-commute/chats/:tripId" element={
        <RequireAuth><SafeCommutePage key={user?.id} stations={stations} /></RequireAuth>
      } />
      <Route path="*" element={
        <div className="status-row">
          <div className={`status-badge ${status.connected ? 'online' : 'offline'}`}>
            <span className="dot"></span>
            <span><strong>Backend:</strong> {status.loading ? 'Checking...' : status.message}</span>
          </div>
          {status.connected && (
            <div className="status-badge info">
              <span>
                <strong>Subway Stations:</strong>{' '}
                {loadingStations ? 'Loading stations...' : `${stations.length} loaded from Supabase`}
              </span>
            </div>
          )}
        </div>
      } />
    </Routes>
  ) : undefined

  return (
    <div className={`container${isMapWorkspace ? ' map-landing' : ''}`}>
      <MovableMenu overlay={isMapWorkspace} expandedPanel={hasWorkspacePanel} panel={menuPanel} panelKey={routeLocation.pathname}>
      <header className="app-header">
        <div className="brand-block">
          <div className="title-row">
            <h1>MetroPulse NYC 🚇</h1>
          </div>
          <p className="subtitle">Real-time transit tracker & commuter safety network.</p>
        </div>

        <div className="header-actions">
          {user ? (
            <Link
              className="user-profile-btn"
              to={`/profile/${user.id}`}
              state={{ backgroundLocation: location }}
              title="Manage your profile & commute stations"
            >
              <div className="user-profile-avatar">
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt={userDisplayName} />
                ) : (
                  <span>{userDisplayName.charAt(0).toUpperCase()}</span>
                )}
              </div>
              <span className="user-profile-name">{userDisplayName}</span>
            </Link>
          ) : (
            <button className="sign-in-btn" onClick={() => setAuthModalOpen(true)}>
              Sign In
            </button>
          )}
        </div>
      </header>

      <nav className="app-tabs" aria-label="Main navigation">
        <Link
          to="/"
          className={routeLocation.pathname === '/' ? 'active' : undefined}
          aria-current={routeLocation.pathname === '/' ? 'page' : undefined}
        >
          Transit map
        </Link>
        <Link
          to="/reports"
          className={routeLocation.pathname === '/reports' ? 'active' : undefined}
          aria-current={routeLocation.pathname === '/reports' ? 'page' : undefined}
        >
          Reports
        </Link>
        {user && (
          <Link
            to="/safe-commute"
            className={isSafeCommutePage ? 'active' : undefined}
            aria-current={isSafeCommutePage ? 'page' : undefined}
          >
            SafeCommute
          </Link>
        )}
      </nav>
      </MovableMenu>

      {isMapWorkspace ? (
        <div className="map-wrapper">
          <StationMap
            stations={stations}
            apiUrl={apiUrl}
            onStationClick={openStation}
            searchable
            homeStationId={profile?.home_station_id}
            workStationId={profile?.work_station_id}
            onEditCommute={user ? openProfile : undefined}
          />
        </div>
      ) : (
        <Routes location={routeLocation}>
          <Route path="/stations/:stationId" element={<StationPage stations={stations} />} />
        </Routes>
      )}

      {/* The modal always follows the real location, never the background one. */}
      <Routes>
        <Route path="/profile" element={<ProfileRedirect />} />
        <Route path="/profile/:userId" element={<ProfileModalRoute stations={stations} />} />
        <Route path="*" element={null} />
      </Routes>

      <AuthModal
        isOpen={authModalOpen || isPasswordRecovery}
        onClose={() => {
          setAuthModalOpen(false)
          clearPasswordRecovery()
        }}
      />
    </div>
  )
}

export default App
