import { describe, expect, it } from 'vitest'
import { parseQuestionInput } from './adminData'

const valid = {
  difficulty: 'beginner',
  prompt: 'What is TCP?',
  referenceAnswer: 'Transmission Control Protocol, a reliable connection-oriented protocol.',
  concepts: [{ name: 'reliable delivery', keywords: ['reliable', 'retransmits'], weight: 2 }, { name: 'connection oriented' }],
}

describe('parseQuestionInput()', () => {
  it('keeps keywords and weights every point equally, ignoring client weights', () => {
    expect(parseQuestionInput(valid).question?.concepts).toEqual([
      { name: 'reliable delivery', keywords: ['reliable', 'retransmits'], weight: 1 },
      { name: 'connection oriented', keywords: [], weight: 1 },
    ])
  })
  it('maps the bank columns and defaults the optional ones', () => {
    const full = parseQuestionInput({ ...valid, category: ' Networking ', evaluationCriteria: 'Mentions reliability', counterquestionText: 'How?', followupExpectedConcepts: 'acks; retransmission', maxCounterquestions: 2 }).question
    expect(full).toMatchObject({ category: 'Networking', competency: null, evaluation_criteria: 'Mentions reliability', counterquestion_text: 'How?', followup_expected_concepts: ['acks', 'retransmission'], max_counterquestions: 2 })
    expect(parseQuestionInput(valid).question).toMatchObject({ category: null, counterquestion_text: null, followup_expected_concepts: [], max_counterquestions: 1 })
  })
  it('rejects a missing prompt', () => {
    expect(parseQuestionInput({ ...valid, prompt: '  ' }).error).toBe('Every question needs a difficulty, question text, and reference answer.')
  })
  it('rejects an unknown difficulty', () => expect(parseQuestionInput({ ...valid, difficulty: 'expert' }).error).toBeDefined())
  it('rejects a question with no concepts', () => {
    expect(parseQuestionInput({ ...valid, concepts: [] }).error).toBe('Every question needs at least one concept.')
  })
  it('accepts a concept that repeats words from the question', () => {
    expect(parseQuestionInput({ ...valid, concepts: [{ name: 'TCP', keywords: ['protocol'] }] }).question?.concepts).toHaveLength(1)
  })
  it('rejects max follow-ups outside 0-3', () => expect(parseQuestionInput({ ...valid, maxCounterquestions: 5 }).error).toBeDefined())
  it('rejects a non-object body', () => expect(parseQuestionInput(null).error).toBeDefined())
})
