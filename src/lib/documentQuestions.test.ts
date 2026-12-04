import { describe, expect, it } from 'vitest'
import { evenlySpacedIndexes, maxQuestionsForPages, quoteInExcerpts, reuseCount } from './documentQuestions'

describe('quoteInExcerpts', () => {
  const excerpts = 'Page 3. The Lahore Resolution was passed on 23 March 1940,\nat Minto Park. It demanded independent states.'
  it('accepts an exact quote, ignoring case, punctuation and line breaks', () => {
    expect(quoteInExcerpts('The Lahore Resolution was passed on 23 March 1940', excerpts)).toBe(true)
    expect(quoteInExcerpts('passed on 23 march 1940 at Minto Park.', excerpts)).toBe(true)
  })
  it('rejects paraphrases, partial words and very short quotes', () => {
    expect(quoteInExcerpts('The Lahore Resolution was adopted in March 1940', excerpts)).toBe(false)
    expect(quoteInExcerpts('ahore Resolution was passed on 23', excerpts)).toBe(false)
    expect(quoteInExcerpts('Minto Park', excerpts)).toBe(false)
  })
})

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
