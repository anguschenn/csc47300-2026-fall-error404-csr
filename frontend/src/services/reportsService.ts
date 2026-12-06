import type { Report, ReportCreate } from '../types/report'

const API_URL = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:8000'

async function request<T>(path: string, token?: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}/api/v1/reports${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    const detail = body.detail
    const message = typeof detail === 'string' ? detail : Array.isArray(detail)
      ? detail.map((item: { msg: string }) => item.msg.replace(/^Value error, /, '')).join(' ')
      : `Reports are unavailable (${response.status}). Please try again.`
    throw new Error(response.status === 401 ? 'Your session expired. Please sign in again.' : message)
  }
  return response.json() as Promise<T>
}

export const reportsService = {
  // Last 24 hours, newest first. With a token, `upvoted` reflects the signed-in viewer.
  list: (token?: string) => request<Report[]>('', token),

  // The server fills in the author from the token and the station name from the station ID.
  create: (token: string, input: ReportCreate) =>
    request<Report>('', token, { method: 'POST', body: JSON.stringify(input) }),

  toggleUpvote: (token: string, report: Report) =>
    request<Report>(`/${report.id}/upvote`, token, { method: report.upvoted ? 'DELETE' : 'PUT' }),
}
