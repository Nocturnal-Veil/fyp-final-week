import { describe, expect, it } from 'vitest'
import { evenlySpacedIndexes, maxQuestionsForPages, reuseCount } from './documentQuestions'

describe('maxQuestionsForPages', () => {
  it('allows about 3 per page, between 3 and 15', () => {
    expect(maxQuestionsForPages(1)).toBe(3)
    expect(maxQuestionsForPages(2)).toBe(6)
    expect(maxQuestionsForPages(5)).toBe(15)
    expect(maxQuestionsForPages(40)).toBe(15)
  })
  it('falls back to 8 when the page count is unknown', () => {
    expect(maxQuestionsForPages(null)).toBe(8)
    expect(maxQuestionsForPages(0)).toBe(8)
  })
})

describe('reuseCount', () => {
  it('reuses up to half, rounded down, limited by what is available', () => {
    expect(reuseCount(10, 3)).toBe(3)
    expect(reuseCount(10, 8)).toBe(5)
    expect(reuseCount(7, 8)).toBe(3)
    expect(reuseCount(1, 8)).toBe(0)
    expect(reuseCount(10, 0)).toBe(0)
  })
})

describe('evenlySpacedIndexes', () => {
  it('spreads picks over the whole range', () => {
    expect(evenlySpacedIndexes(10, 5)).toEqual([0, 2, 4, 6, 8])
    expect(evenlySpacedIndexes(3, 10)).toEqual([0, 1, 2])
    expect(evenlySpacedIndexes(0, 4)).toEqual([])
  })
})
