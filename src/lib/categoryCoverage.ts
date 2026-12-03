export type CategoryCoverageStatus = 'covered' | 'partial' | 'needs-work'

export function categoryCoverageStatus(scores: Array<number | null>) {
  const statuses = scores.map((score): CategoryCoverageStatus => {
    if (score === null) return 'needs-work'
    if (score >= 80) return 'covered'
    if (score >= 50) return 'partial'
    return 'needs-work'
  })

  if (statuses.length && statuses.every((status) => status === 'covered')) return 'covered'
  if (statuses.every((status) => status === 'needs-work')) return 'needs-work'
  return 'partial'
}
