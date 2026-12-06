export interface UserStats {
  accountAgeDays: number
  // Incident feed activity
  reportsSubmitted: number
  upVotesReceived: number
  // SafeCommute post-trip feedback
  tripRatingsPositive: number
  tripRatingsNegative: number
}

export const TRUST_TIER_IDS = ['new', 'regular', 'trusted', 'pillar'] as const

export type TrustTierId = (typeof TRUST_TIER_IDS)[number]

export interface TrustTier {
  id: TrustTierId
  label: string
  min: number
  color: string
}

export const BADGE_IDS = [
  'first-report',
  'reliable-reporter',
  'helpful-voice',
  'safe-companion',
  'veteran',
] as const

export type BadgeId = (typeof BADGE_IDS)[number]

export interface Badge {
  id: BadgeId
  label: string
  description: string
  icon: string
}

export interface TrustBreakdown {
  tripRatings: number
  reporting: number
  accountAge: number
}

export interface TrustSummary {
  score: number
  tier: TrustTier
  nextTier: TrustTier | null
  pointsToNextTier: number
  breakdown: TrustBreakdown
  badges: Badge[]
}
