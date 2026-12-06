import type {
  Badge,
  BadgeId,
  TrustBreakdown,
  TrustSummary,
  TrustTier,
  TrustTierId,
  UserStats
} from '../types/trust'

// Community Trust Rating: 0–100 score 

// 3 Categories: Trip Ratings, Reporting, Account Age (sum to 100)
// Keep in sync with the server-side copy of this formula.
export const MAX_POINTS = {
  tripRatings: 45,
  reporting: 35,
  accountAge: 20
} as const

const TRIP_RATINGS_FOR_FULL_CONFIDENCE = 10
const TRIP_RATING_PRIOR_WEIGHT = 4

// Values are sized for a class-scale demo (a handful of accounts), not production.
const POINTS_PER_REPORT = 3
const POINTS_PER_UPVOTE = 1

const DAYS_FOR_FULL_ACCOUNT_AGE = 60

// Badge thresholds
const RELIABLE_REPORTER_MIN_REPORTS = 5
const HELPFUL_VOICE_MIN_UPVOTES = 10
const SAFE_COMPANION_MIN_RATINGS = 3
const SAFE_COMPANION_MIN_POSITIVE_RATIO = 1
const VETERAN_MIN_DAYS = 90

// Ordered by min ascending; 
export const TIERS: readonly TrustTier[] = [
  { id: 'new', label: 'New', min: 0, color: '#9CA3AF' },
  { id: 'regular', label: 'Regular', min: 25, color: '#0039A6' },
  { id: 'trusted', label: 'Trusted', min: 50, color: '#00933C' },
  { id: 'pillar', label: 'Community Pillar', min: 75, color: '#FCCC0A' }
]

export const BADGES: Record<BadgeId, Badge> = {
  'first-report': {
    id: 'first-report',
    label: 'First Report',
    description: 'Submitted a first station incident report',
    icon: '📝'
  },
  'reliable-reporter': {
    id: 'reliable-reporter',
    label: 'Reliable Reporter',
    description: `Submitted ${RELIABLE_REPORTER_MIN_REPORTS}+ station incident reports`,
    icon: '📡'
  },
  'helpful-voice': {
    id: 'helpful-voice',
    label: 'Helpful Voice',
    description: `Reports received ${HELPFUL_VOICE_MIN_UPVOTES}+ upvotes from riders`,
    icon: '👍'
  },
  'safe-companion': {
    id: 'safe-companion',
    label: 'Safe Companion',
    description: `${SAFE_COMPANION_MIN_RATINGS}+ shared trips rated, all positive`,
    icon: '🤝'
  },
  veteran: {
    id: 'veteran',
    label: 'Veteran Rider',
    description: `Member for ${VETERAN_MIN_DAYS}+ days`,
    icon: '🚇'
  }
}

export const EMPTY_STATS: UserStats = {
  accountAgeDays: 0,
  reportsSubmitted: 0,
  upVotesReceived: 0,
  tripRatingsPositive: 0,
  tripRatingsNegative: 0
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

// Guards against negative/NaN counts from a bad API response.
const count = (value: number) => (Number.isFinite(value) ? Math.max(0, value) : 0)

export function accountAgeDaysFrom(createdAt: string, now: Date = new Date()): number {
  const created = new Date(createdAt).getTime()
  if (Number.isNaN(created)) return 0
  return Math.max(0, Math.floor((now.getTime() - created) / 86_400_000))
}

export function getTrustBreakdown(stats: UserStats): TrustBreakdown {
  const positive = count(stats.tripRatingsPositive)
  const totalRatings = positive + count(stats.tripRatingsNegative)
  const smoothedRatio =
    (positive + TRIP_RATING_PRIOR_WEIGHT * 0.5) / (totalRatings + TRIP_RATING_PRIOR_WEIGHT)
  const confidence = Math.min(1, totalRatings / TRIP_RATINGS_FOR_FULL_CONFIDENCE)
  const tripRatings = MAX_POINTS.tripRatings * smoothedRatio * confidence

  const reporting = clamp(
    count(stats.reportsSubmitted) * POINTS_PER_REPORT +
      count(stats.upVotesReceived) * POINTS_PER_UPVOTE,
    0,
    MAX_POINTS.reporting
  )

  const accountAge =
    MAX_POINTS.accountAge * Math.min(1, count(stats.accountAgeDays) / DAYS_FOR_FULL_ACCOUNT_AGE)

  return { tripRatings, reporting, accountAge }
}

export function computeTrustScore(stats: UserStats): number {
  const b = getTrustBreakdown(stats)
  const raw = b.tripRatings + b.reporting + b.accountAge
  return Math.round(clamp(raw, 0, 100))
}

export function getTrustTier(score: number): TrustTier {
  let tier = TIERS[0]
  for (const t of TIERS) {
    if (score >= t.min) tier = t
  }
  return tier
}

export function getNextTier(score: number): TrustTier | null {
  return TIERS.find((t) => t.min > score) ?? null
}

export function getTierById(id: TrustTierId): TrustTier {
  return TIERS.find((t) => t.id === id) ?? TIERS[0]
}

// For UI gating, e.g. hiding "verified users only" trips from low-trust viewers.
export function meetsTrustTier(score: number, requiredTier: TrustTierId): boolean {
  return score >= getTierById(requiredTier).min
}

// 0–1 progress through the current tier, for a progress bar.
export function getTierProgress(score: number): number {
  const tier = getTrustTier(score)
  const next = getNextTier(score)
  if (!next) return 1
  return (score - tier.min) / (next.min - tier.min)
}

export function getBadges(stats: UserStats): Badge[] {
  const earned: BadgeId[] = []

  const reports = count(stats.reportsSubmitted)
  if (reports >= 1) earned.push('first-report')
  if (reports >= RELIABLE_REPORTER_MIN_REPORTS) earned.push('reliable-reporter')
  if (count(stats.upVotesReceived) >= HELPFUL_VOICE_MIN_UPVOTES) earned.push('helpful-voice')

  const positive = count(stats.tripRatingsPositive)
  const totalRatings = positive + count(stats.tripRatingsNegative)
  if (
    totalRatings >= SAFE_COMPANION_MIN_RATINGS &&
    positive / totalRatings >= SAFE_COMPANION_MIN_POSITIVE_RATIO
  ) {
    earned.push('safe-companion')
  }

  if (count(stats.accountAgeDays) >= VETERAN_MIN_DAYS) earned.push('veteran')

  return earned.map((id) => BADGES[id])
}

export function getTrustSummary(stats: UserStats): TrustSummary {
  const score = computeTrustScore(stats)
  const nextTier = getNextTier(score)
  return {
    score,
    tier: getTrustTier(score),
    nextTier,
    pointsToNextTier: nextTier ? nextTier.min - score : 0,
    breakdown: getTrustBreakdown(stats),
    badges: getBadges(stats)
  }
}
