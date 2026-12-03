import { describe, expect, it } from 'vitest'
import { parseConcepts, scoreCorrectness, scoreFromPoints, toCorrectWords } from './scoring'

describe('parseConcepts()', () => {
  it('returns [] for a non-array value', () => expect(parseConcepts('TCP')).toEqual([]))
  it('drops entries without a name and blank keywords', () => {
    expect(parseConcepts([{ name: ' TCP ', keywords: ['protocol', ' ', 5] }, { keywords: ['x'] }, null])).toEqual([
      { name: 'TCP', keywords: ['protocol'], weight: 1 },
    ])
  })
  it('defaults a missing or negative weight to 1', () => {
    expect(parseConcepts([{ name: 'A', weight: -5 }, { name: 'B', weight: 40 }]).map((c) => c.weight)).toEqual([1, 40])
  })
})

describe('toCorrectWords()', () => {
  it('gives each of 4 distinct words 25 points', () => {
    expect(toCorrectWords([{ name: 'router' }, { name: 'switch' }, { name: 'hub' }, { name: 'bridge' }]).map((c) => c.weight)).toEqual([25, 25, 25, 25])
  })
  it('removes duplicates that differ only in case/punctuation', () => {
    expect(toCorrectWords([{ name: 'IP-Address' }, { name: 'ip address' }, { name: 'subnet' }]).map((c) => c.name)).toEqual(['IP-Address', 'subnet'])
  })
  it('returns [] when every name is blank', () => expect(toCorrectWords([{ name: '  ' }])).toEqual([]))
})

describe('scoreCorrectness()', () => {
  const rubric = [
    { name: 'Quaid-e-Azam', keywords: ['Muhammad Ali Jinnah'], weight: 50 },
    { name: '1947', weight: 50 },
  ]
  it('scores 100 when every factor is present', () => {
    expect(scoreCorrectness('Quaid e Azam founded Pakistan in 1947.', rubric)).toEqual({ score: 100, matched: ['Quaid-e-Azam', '1947'], missing: [] })
  })
  it('scores 50 when one of two factors is present', () => {
    expect(scoreCorrectness('It was Muhammad Ali Jinnah.', rubric)).toMatchObject({ score: 50, missing: ['1947'] })
  })
  it('scores 0 when no factor is present', () => expect(scoreCorrectness('I am not sure.', rubric).score).toBe(0))
  it('matches whole terms only ("war" is not found in "software")', () => {
    expect(scoreCorrectness('I build software.', [{ name: 'war' }]).score).toBe(0)
  })
  it('scores 0 for an empty rubric', () => expect(scoreCorrectness('anything', []).score).toBe(0))
  it('awards full credit for a normalized exact reference answer', () => {
    expect(scoreCorrectness(
      '  Transmission Control Protocol. ',
      [{ name: 'reliable delivery', weight: 100 }],
      'Transmission Control Protocol',
    )).toEqual({ score: 100, matched: ['reliable delivery'], missing: [] })
  })
  it('awards full credit for an exact reference answer even when a question has no rubric concepts', () => {
    expect(scoreCorrectness('A unit test checks one isolated unit.', [], 'A unit test checks one isolated unit.'))
      .toEqual({ score: 100, matched: [], missing: [] })
  })
})

describe('scoreFromPoints()', () => {
  const concepts = [{ name: 'Routing', weight: 50 }, { name: 'Logical addressing', weight: 50 }]
  const answer = 'The network layer decides the best path for packets.'
  it('credits a synonym/paraphrase when the evidence quote is in the answer', () => {
    const result = scoreFromPoints(concepts, [
      { name: 'Routing', status: 'covered', evidence: 'decides the best path' },
      { name: 'Logical addressing', status: 'missing', evidence: '' },
    ], answer)
    expect(result).toEqual({ score: 50, matched: ['Routing'], missing: ['Logical addressing'] })
  })
  it('gives 100 when every point is covered', () => {
    expect(scoreFromPoints(concepts, [
      { name: 'routing', status: 'covered', evidence: 'best path' },
      { name: 'Logical addressing', status: 'covered', evidence: 'network layer' },
    ], answer).score).toBe(100)
  })
  it('gives half weight for partial', () => {
    expect(scoreFromPoints(concepts, [{ name: 'Routing', status: 'partial', evidence: 'packets' }], answer).score).toBe(25)
  })
  it('treats a quote that is not in the answer as missing', () => {
    expect(scoreFromPoints(concepts, [{ name: 'Routing', status: 'covered', evidence: 'uses IP addresses' }], answer).score).toBe(0)
  })
  it('awards full credit for a matched saved keyword even when the evaluator marks it missing', () => {
    expect(scoreFromPoints(
      [{ name: 'Unit testing', keywords: ['isolated unit'], weight: 100 }],
      [{ name: 'Unit testing', status: 'missing', evidence: '' }],
      'A test checks one isolated unit.',
    )).toEqual({ score: 100, matched: ['Unit testing'], missing: [] })
  })
  it('matches saved keyword phrases as whole terms', () => {
    expect(scoreFromPoints(
      [{ name: 'war', weight: 100 }],
      [],
      'The software is reliable.',
    ).score).toBe(0)
  })
  it('awards full credit for the normalized exact reference answer despite missing AI verdicts', () => {
    expect(scoreFromPoints(
      [{ name: 'Reliable delivery', weight: 100 }],
      [],
      'Transmission Control Protocol.',
      'Transmission Control Protocol',
    )).toEqual({ score: 100, matched: ['Reliable delivery'], missing: [] })
  })
})
