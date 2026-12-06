import { useEffect, useState } from 'react'
import type { PublicProfile } from '../../types/publicProfile'
import { getPublicProfile, PublicProfileNotFoundError } from '../../services/publicProfileService'
import { TrustSection } from './TrustSection'
import './ProfileContent.css'
import './PublicProfileContent.css'

type LoadState = 'loading' | 'ready' | 'not-found' | 'error'

interface PublicProfileContentProps {
  userId: string
  titleId?: string
}

function memberSince(createdAt: string | null): string | null {
  if (!createdAt) return null
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export function PublicProfileContent({ userId, titleId }: PublicProfileContentProps) {
  const [profile, setProfile] = useState<PublicProfile | null>(null)
  const [state, setState] = useState<LoadState>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false

    getPublicProfile(userId)
      .then((data) => {
        if (cancelled) return
        setProfile(data)
        setState('ready')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setState(error instanceof PublicProfileNotFoundError ? 'not-found' : 'error')
      })

    return () => {
      cancelled = true
    }
  }, [userId, attempt])

  if (state === 'loading') {
    return (
      <>
        <h2 className="profile-title" id={titleId}>Profile</h2>
        <p className="profile-modal-status">Loading profile…</p>
      </>
    )
  }

  if (state === 'not-found') {
    return (
      <>
        <h2 className="profile-title" id={titleId}>Profile not found</h2>
        <p className="profile-modal-status">This rider may not have a profile yet.</p>
      </>
    )
  }

  if (state === 'error' || !profile) {
    return (
      <>
        <h2 className="profile-title" id={titleId}>Could not load this profile</h2>
        <p className="profile-modal-status">Check your connection and try again.</p>
        <button
          type="button"
          className="save-btn profile-retry-btn"
          onClick={() => {
            setState('loading')
            setProfile(null)
            setAttempt((current) => current + 1)
          }}
        >
          Retry
        </button>
      </>
    )
  }

  const name = profile.display_name || 'Commuter'
  const joined = memberSince(profile.created_at)

  return (
    <>
      <div className="profile-header">
        <div className="profile-avatar-wrapper">
          <div className="profile-avatar">
            {profile.avatar_url ? (
              <img src={profile.avatar_url} alt={`${name}'s avatar`} />
            ) : (
              <span>{name.charAt(0).toUpperCase()}</span>
            )}
          </div>
        </div>

        <div className="profile-info-block">
          <h2 className="profile-title" id={titleId}>{name}</h2>
          {joined && <p className="public-profile-meta">Member since {joined}</p>}
        </div>
      </div>

      <TrustSection userId={profile.id} />
    </>
  )
}
