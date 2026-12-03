import { describe, expect, it } from 'vitest'
import { selectFollowUp } from './followUps'

describe('selectFollowUp', () => {
  const question = {
    counterquestion_text: 'Why should a unit test avoid a real network service?',
    followup_expected_concepts: ['isolation'],
    concepts: [{ name: 'isolation', keywords: ['isolated unit'], weight: 100 }],
  }
  const generated = {
    prompt: 'Generated follow-up',
    referenceAnswer: 'Answer',
    concepts: [{ name: 'isolation', keywords: ['isolated unit'], weight: 100 }],
  }

  it('suppresses mapped and generated follow-ups when final grading is full marks', () => {
    expect(selectFollowUp(question, [], 100, generated)).toBeNull()
  })

  it('selects a saved counterquestion only for concepts still missing after final grading', () => {
    expect(selectFollowUp(question, ['isolation'], 75)).toEqual({
      prompt: question.counterquestion_text,
      referenceAnswer: 'A strong answer should cover: isolation.',
      concepts: [{ name: 'isolation', keywords: ['isolated unit'], weight: 100 }],
    })
    expect(selectFollowUp(question, [], 75)).toBeNull()
  })

  it('uses an AI-generated follow-up only for a weak final score', () => {
    expect(selectFollowUp({}, ['unmapped concept'], 40, generated)).toBe(generated)
    expect(selectFollowUp({}, ['unmapped concept'], 75, generated)).toBeNull()
  })
})
