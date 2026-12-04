export type Concept = {
  name: string
  keywords?: string[]
  aliases?: string[]
  weight?: number
}

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value * 100) / 100))

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

export function parseConcepts(value: unknown): Concept[] {
  if (!Array.isArray(value)) return []

  return value
    .filter((concept): concept is Record<string, unknown> => Boolean(concept) && typeof concept === 'object')
    .map((concept) => {
      const strings = (...values: unknown[]) => values.flatMap((value) => Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map((item) => item.trim())
        : typeof value === 'string' && value.trim() ? [value.trim()] : [])
      const aliases = [...new Set(strings(concept.keywords, concept.aliases, concept.alias))]
      return {
        name: typeof concept.name === 'string' ? concept.name.trim() : '',
        keywords: aliases,
        weight: typeof concept.weight === 'number' && concept.weight > 0 ? concept.weight : 1,
      }
    })
    .filter((concept) => Boolean(concept.name))
}

// Drops rubric points whose names are equal after normalization, so one fact is never scored twice.
export function uniqueConcepts(concepts: Concept[]): Concept[] {
  const seen = new Set<string>()
  return concepts.filter((concept) => {
    const key = normalize(concept.name)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// True when the answer contains one of the concept's name/keywords. Terms that already appear in the
// question are skipped: echoing the question must not earn credit, so the AI has to judge those with evidence.
function keywordMatch(concept: Concept, answerWithBoundaries: string, prompt?: string | null) {
  const promptWithBoundaries = ` ${normalize(prompt ?? '')} `
  return [concept.name, ...(concept.keywords ?? [])].map(normalize)
    .filter((term) => term && !promptWithBoundaries.includes(` ${term} `))
    .some((term) => answerWithBoundaries.includes(` ${term} `))
}

export function scoreCorrectness(answer: string, rawConcepts: unknown, referenceAnswer?: string | null, prompt?: string | null) {
  const concepts = parseConcepts(rawConcepts)
  const normalizedAnswer = normalize(answer)
  const normalizedReferenceAnswer = normalize(referenceAnswer ?? '')
  if (normalizedReferenceAnswer && normalizedAnswer === normalizedReferenceAnswer) {
    return { score: 100, matched: concepts.map((concept) => concept.name), missing: [] }
  }

  const normalizedAnswerWithBoundaries = ` ${normalizedAnswer} `
  const matched: string[] = []
  const missing: string[] = []
  let matchedWeight = 0
  let totalWeight = 0

  for (const concept of concepts) {
    const weight = concept.weight ?? 1
    totalWeight += weight
    if (keywordMatch(concept, normalizedAnswerWithBoundaries, prompt)) {
      matched.push(concept.name)
      matchedWeight += weight
    } else {
      missing.push(concept.name)
    }
  }

  return {
    score: totalWeight ? clamp((matchedWeight / totalWeight) * 100) : 0,
    matched,
    missing,
  }
}

export type PointVerdict = { name: string; status: 'covered' | 'partial' | 'missing'; evidence: string }

const credit = { covered: 1, partial: 0.5, missing: 0 }

// The LLM only judges each rubric point; the score is computed here so it is reproducible and explainable.
export function scoreFromPoints(rawConcepts: unknown, points: PointVerdict[], answer: string, referenceAnswer?: string | null, prompt?: string | null) {
  const concepts = parseConcepts(rawConcepts)
  const normalizedAnswer = normalize(answer)
  const normalizedReferenceAnswer = normalize(referenceAnswer ?? '')
  if (normalizedReferenceAnswer && normalizedAnswer === normalizedReferenceAnswer) {
    return { score: 100, matched: concepts.map((concept) => concept.name), missing: [] }
  }

  const normalizedAnswerWithBoundaries = ` ${normalizedAnswer} `
  const matched: string[] = []
  const missing: string[] = []
  let earned = 0
  let total = 0

  for (const concept of concepts) {
    const weight = concept.weight ?? 1
    total += weight
    const point = points.find((item) => normalize(item.name) === normalize(concept.name))
    const keywordMatched = keywordMatch(concept, normalizedAnswerWithBoundaries, prompt)
    const evidence = normalize(point?.evidence ?? '')
    // A verdict whose quote is not actually in the answer is treated as hallucinated.
    const value = keywordMatched
      ? 1
      : point && evidence && normalizedAnswer.includes(evidence) ? credit[point.status] ?? 0 : 0
    earned += weight * value
    if (value) matched.push(concept.name)
    else missing.push(concept.name)
  }

  return { score: total ? clamp((earned / total) * 100) : 0, matched, missing }
}

export { clamp }
