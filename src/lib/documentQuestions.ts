// Shared by the study-materials page and the question-generation API.

export const DOCUMENT_QUESTION_CAP = 15

/** About 3 questions per page, at least 3, at most 15; unknown page count allows 8. */
export function maxQuestionsForPages(pageCount: number | null | undefined) {
  if (!pageCount || pageCount < 1) return 8
  return Math.min(DOCUMENT_QUESTION_CAP, Math.max(3, pageCount * 3))
}

/** Up to half of a new interview reuses earlier questions from the same PDF. */
export function reuseCount(requested: number, available: number) {
  return Math.max(0, Math.min(available, Math.floor(requested / 2)))
}

const plain = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** True when a generated question's source quote really appears in the excerpts (case and punctuation ignored). */
export function quoteInExcerpts(quote: string, excerptText: string) {
  const needle = plain(quote)
  return needle.length >= 20 && ` ${plain(excerptText)} `.includes(` ${needle} `)
}

/** k indexes spread evenly over 0..total-1, so sampled text sections cover the whole document. */
export function evenlySpacedIndexes(total: number, k: number) {
  const count = Math.min(total, Math.max(0, k))
  if (!count) return []
  return [...new Set(Array.from({ length: count }, (_, i) => Math.floor((i * total) / count)))]
}
