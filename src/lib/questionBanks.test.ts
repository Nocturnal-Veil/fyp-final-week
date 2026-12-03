import { describe, expect, it } from 'vitest'
import { normalizeBankQuestion } from './questionBanks'

describe('normalizeBankQuestion', () => {
  it('normalizes bigint bank IDs, alternate answer fields, and CSV rubric values', () => {
    expect(normalizeBankQuestion({
      id: 42,
      prompt: 'What does horizontal scaling mean?',
      reference_answer: 'Adding more service instances.',
      difficulty: 'hard',
      concepts: JSON.stringify([{ name: 'add instances', keywords: ['scale out'] }]),
      followup_expected_concepts: 'add instances; larger machine',
      max_counterquestions: 2,
    })).toEqual({
      sourceQuestionId: '42',
      prompt: 'What does horizontal scaling mean?',
      referenceAnswer: 'Adding more service instances.',
      difficulty: 'advanced',
      category: null,
      concepts: [{ name: 'add instances', keywords: ['scale out'], weight: 1 }],
      evaluationCriteria: null,
      counterquestionText: null,
      followupExpectedConcepts: ['add instances', 'larger machine'],
      maxCounterquestions: 2,
      isActive: true,
    })
  })

  it('accepts UUID bank IDs and alternate counterquestion column names', () => {
    const question = normalizeBankQuestion({
      id: '18a5a96f-c216-4b54-a6de-a4e8416dd01f',
      prompt: 'What does a router do?',
      referenceAnswer: 'Forwards packets between networks.',
      difficulty: 'beginner',
      concepts: ['forwards packets', 'between networks'],
      counterquestion_prompt: 'What is a routing table?',
      is_active: false,
    })

    expect(question).toMatchObject({
      sourceQuestionId: '18a5a96f-c216-4b54-a6de-a4e8416dd01f',
      difficulty: 'beginner',
      concepts: [
        { name: 'forwards packets', weight: 1 },
        { name: 'between networks', weight: 1 },
      ],
      counterquestionText: 'What is a routing table?',
      isActive: false,
    })
  })

  it('rejects rows without usable prompt, answer, difficulty, and ID values', () => {
    expect(normalizeBankQuestion({ id: 1, prompt: 'Question only', difficulty: 'beginner' })).toBeNull()
  })
})
