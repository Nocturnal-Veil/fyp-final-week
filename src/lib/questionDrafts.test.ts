import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emptyQuestion, fromStoredQuestion, parseCsv, parseQuestionFile, toQuestionPayload } from './questionDrafts'

const header = 'difficulty,prompt,referenceAnswer,concepts\n'

describe('parseCsv()', () => {
  it('splits simple rows and columns', () => expect(parseCsv('a,b\nc,d')).toEqual([['a', 'b'], ['c', 'd']]))
  it('keeps commas, newlines and "" escapes inside quoted fields', () => {
    expect(parseCsv('"x, y","line1\nline2","say ""hi"""')).toEqual([['x, y', 'line1\nline2', 'say "hi"']])
  })
  it('handles Windows CRLF line endings and skips blank lines', () => expect(parseCsv('a,b\r\n\r\nc,d\r\n')).toEqual([['a', 'b'], ['c', 'd']]))
})

describe('parseQuestionFile()', () => {
  it('imports every question from computer_networks_question_bank.csv', () => {
    const content = readFileSync('testing-requirements/computer_networks_question_bank.csv', 'utf8')
    const drafts = parseQuestionFile('computer_networks_question_bank.csv', content)
    expect(drafts.length).toBeGreaterThan(0)
    expect(drafts[0]).toMatchObject({
      difficulty: 'beginner',
      prompt: 'What is a computer network?',
      referenceAnswer: 'A computer network is a group of interconnected devices that share data and resources.',
      maxCounterquestions: 1,
      concepts: [{ name: 'interconnected devices', keywords: '' }, { name: 'share data', keywords: '' }, { name: 'resources', keywords: '' }],
    })
  })
  it('imports a CSV exported from a built-in bank table', () => {
    const csv = 'category,competency,prompt,reference_answer,difficulty,evaluation_criteria,counterquestion_text,followup_expected_concepts,max_counterquestions,concepts\n'
      + 'Git,version_control,What is git rebase?,Replays commits for a linear history.,Beginner,Checks history,Why not on shared branches?,rewrites history; collaborators,1,"[{""name"":""linear history"",""weight"":1,""keywords"":[""linear commit history""]}]"\n'
    expect(parseQuestionFile('bank.csv', csv)[0]).toEqual({
      category: 'Git', competency: 'version_control', difficulty: 'beginner', prompt: 'What is git rebase?', referenceAnswer: 'Replays commits for a linear history.',
      evaluationCriteria: 'Checks history', counterquestionText: 'Why not on shared branches?', followupExpectedConcepts: 'rewrites history; collaborators', maxCounterquestions: 1,
      concepts: [{ name: 'linear history', keywords: 'linear commit history' }],
    })
  })
  it('reads "name: keyword, keyword | name" CSV concepts', () => {
    expect(parseQuestionFile('bank.csv', `${header}easy,Q?,A,"replays commits: replay, rebase onto | linear"`)[0]).toMatchObject({
      difficulty: 'beginner',
      concepts: [{ name: 'replays commits', keywords: 'replay, rebase onto' }, { name: 'linear', keywords: '' }],
    })
  })
  it('imports a JSON array with string and object concepts', () => {
    const json = JSON.stringify([{ difficulty: 'advanced', question: 'What is BGP?', reference_answer: 'Border Gateway Protocol', concepts: ['Border Gateway', { name: 'routing', keywords: ['path vector'] }] }])
    expect(parseQuestionFile('bank.json', json)[0]).toMatchObject({ difficulty: 'advanced', prompt: 'What is BGP?', concepts: [{ name: 'Border Gateway', keywords: '' }, { name: 'routing', keywords: 'path vector' }] })
  })
  it('accepts JSON shaped { "questions": [...] }', () => {
    const json = JSON.stringify({ questions: [{ prompt: 'Q?', referenceAnswer: 'A', concepts: ['A'] }] })
    expect(parseQuestionFile('bank.json', json)[0].difficulty).toBe('intermediate')
  })
  it('rejects CSV without a header row', () => expect(() => parseQuestionFile('bank.csv', 'beginner,Q?,A,a')).toThrow('CSV needs a header row'))
  it('rejects an invalid difficulty', () => expect(() => parseQuestionFile('bank.csv', `${header}expert,Q?,A,a`)).toThrow('Question 1: difficulty must be beginner, intermediate or advanced.'))
  it('rejects a question with no correct words', () => expect(() => parseQuestionFile('bank.csv', `${header}beginner,Q?,A,`)).toThrow('Question 1: add at least one concept.'))
  it('rejects malformed JSON', () => expect(() => parseQuestionFile('bank.json', '{oops')).toThrow('The JSON file could not be read.'))
  it('rejects a file with no questions', () => expect(() => parseQuestionFile('bank.csv', header)).toThrow('The file has no questions.'))
})

describe('toQuestionPayload() / fromStoredQuestion()', () => {
  it('trims text, splits keywords and drops blank concepts', () => {
    const draft = { ...emptyQuestion(), difficulty: 'beginner', prompt: ' What is DNS? ', referenceAnswer: ' Domain Name System ', followupExpectedConcepts: 'a; b', concepts: [{ name: ' name lookup ', keywords: 'resolves names, ip lookup, ' }, { name: ' ', keywords: '' }] }
    expect(toQuestionPayload(draft)).toMatchObject({
      prompt: 'What is DNS?',
      referenceAnswer: 'Domain Name System',
      followupExpectedConcepts: ['a', 'b'],
      maxCounterquestions: 1,
      concepts: [{ name: 'name lookup', keywords: ['resolves names', 'ip lookup'] }],
    })
  })
  it('maps a stored question row back to an editable draft', () => {
    expect(fromStoredQuestion({ difficulty: 'advanced', prompt: 'P', reference_answer: 'R', category: 'Git', followup_expected_concepts: ['a', 'b'], max_counterquestions: 0, concepts: [{ name: 'x', keywords: ['y', 'z'] }] })).toEqual({
      ...emptyQuestion(), difficulty: 'advanced', prompt: 'P', referenceAnswer: 'R', category: 'Git', followupExpectedConcepts: 'a; b', maxCounterquestions: 0, concepts: [{ name: 'x', keywords: 'y, z' }],
    })
  })
})
