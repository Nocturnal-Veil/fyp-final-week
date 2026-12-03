import { describe, expect, it } from 'vitest'
import { categoryCoverageStatus } from './categoryCoverage'

describe('categoryCoverageStatus', () => {
  it('does not mark a category covered when one question is weak', () => {
    expect(categoryCoverageStatus([100, 20])).toBe('partial')
  })

  it('marks a category covered only when every question is complete', () => {
    expect(categoryCoverageStatus([80, 100])).toBe('covered')
  })

  it('marks wholly weak or unanswered categories as needing work', () => {
    expect(categoryCoverageStatus([0, null])).toBe('needs-work')
  })

  it('marks partially scored categories as partial', () => {
    expect(categoryCoverageStatus([65, 40])).toBe('partial')
  })
})
