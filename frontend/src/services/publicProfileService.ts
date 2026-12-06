import type { PublicProfile } from '../types/publicProfile'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:8000'

export class PublicProfileNotFoundError extends Error {
  constructor() {
    super('Profile not found')
    this.name = 'PublicProfileNotFoundError'
  }
}

// Public, unauthenticated endpoint. Only display name, avatar, and join date are returned.
export async function getPublicProfile(userId: string): Promise<PublicProfile> {
  const res = await fetch(`${API_BASE_URL}/api/v1/users/${encodeURIComponent(userId)}/profile`)

  if (res.status === 404) {
    throw new PublicProfileNotFoundError()
  }

  if (!res.ok) {
    throw new Error(`Could not load profile (HTTP ${res.status})`)
  }

  return res.json()
}
