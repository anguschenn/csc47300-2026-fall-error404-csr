import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { reportsService } from '../services/reportsService'
import type { Report, ReportCreate } from '../types/report'
import type { Station } from '../types/station'
import { ReportCard } from '../components/reports/ReportCard'
import { ReportFilters, type CategoryFilter } from '../components/reports/ReportFilters'
import { ReportForm } from '../components/reports/ReportForm'
import './ReportsPage.css'

// Display the reports page, which shows a feed of reports and a form to create new reports.
export function ReportsPage({ stations }: { stations: Station[] }) {
  const { user, session } = useAuth()
  const viewerId = user?.id ?? null
  const token = session?.access_token
  const [reports, setReports] = useState<Report[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [line, setLine] = useState('')
  const [now, setNow] = useState(() => Date.now())

  const lines = [...new Set(stations.flatMap((s) => s.lines))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

  // Reload when the viewer changes so "upvoted" reflects who is signed in
  useEffect(() => {
    let cancelled = false
    reportsService
      .list(token)
      .then((data) => {
        if (cancelled) return
        setReports(data)
        setError('')
      })
      .catch(() => {
        if (!cancelled) setError('Could not load reports.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // Keyed on the viewer, not the token, so a token refresh doesn't reload the feed
  }, [viewerId])

  // Keep "x min ago" labels fresh
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const visibleReports = reports.filter(
    (r) => (category === 'all' || r.category === category) && (!line || r.line === line)
  )
  // Handle creating a new report and updating the feed with it
  async function handleCreate(input: ReportCreate) {
    if (!user || !token) throw new Error('Sign in to post a report.')
    setNotice('')
    const created = await reportsService.create(token, input)
    setReports((prev) => [created, ...prev])
    setNow(Date.now())
    setNotice('Report posted. Thanks for looking out for other riders!')
  }

  // Handle toggling the upvote for a report and updating the feed with the new state
  async function handleToggleUpvote(report: Report) {
    if (!user || !token || busyId) return
    setBusyId(report.id)
    setError('')
    try {
      const updated = await reportsService.toggleUpvote(token, report)
      setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your upvote.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="reports-page">
      <div className="rp-heading">
        <div>
          <span className="rp-eyebrow">COMMUNITY REPORTS</span>
          <h2>Station Reports</h2>
        </div>
        <p className="rp-subtitle">Live issues reported by riders. Upvote what you are seeing too.</p>
      </div>

      <div className="rp-layout">
        <aside className="rp-post">
          <h3>Report an issue</h3>
          {user ? (
            <>
              <p>Help other riders by sharing what is happening at your station.</p>
              <ReportForm stations={stations} lines={lines} onSubmit={handleCreate} />
              {notice && <p className="rp-notice" role="status">{notice}</p>}
            </>
          ) : (
            <div className="rp-locked">
              <span className="rp-locked-icon" aria-hidden="true">🔒</span>
              <p>
                <strong>Sign in to post reports and upvote.</strong>
              </p>
              <p>Anyone can read reports. Use the Sign In button at the top of the page to join in.</p>
            </div>
          )}
        </aside>

        <section className="rp-feed" aria-label="Recent reports">
          <ReportFilters
            category={category}
            line={line}
            lines={lines}
            onCategoryChange={setCategory}
            onLineChange={setLine}
          />

          {error && <p className="rp-error" role="alert">{error}</p>}

          {loading ? (
            <div className="rp-empty">Loading reports...</div>
          ) : visibleReports.length === 0 ? (
            <div className="rp-empty">
              {reports.length ? 'No reports match these filters.' : 'No reports yet. All clear!'}
            </div>
          ) : (
            visibleReports.map((report) => (
              <ReportCard
                key={report.id}
                report={report}
                viewerId={viewerId}
                now={now}
                busy={busyId === report.id}
                onToggleUpvote={handleToggleUpvote}
              />
            ))
          )}
        </section>
      </div>
    </div>
  )
}
