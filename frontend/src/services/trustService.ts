import type { UserStats } from '../types/trust'
import { EMPTY_STATS } from '../lib/trust'

const API_URL = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:8000'

// Public endpoint: stats are only counts, so no sign-in token is needed.
export async function getUserStats(userId: string): Promise<UserStats> {
  const response = await fetch(`${API_URL}/api/v1/users/${encodeURIComponent(userId)}/stats`)
  if (!response.ok) {
    throw new Error(`Could not load trust stats (${response.status}).`)
  }
  // Fill any field the server doesn't send yet with 0.
  return { ...EMPTY_STATS, ...((await response.json()) as Partial<UserStats>) }
}
