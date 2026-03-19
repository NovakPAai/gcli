export type BM25Doc = {
  id: string
  tokens: string[]
}

export type BM25Score = {
  id: string
  score: number
}

type BM25Index = {
  docs: BM25Doc[]
  avgDocLength: number
  docFreq: Map<string, number>
  termFreqByDoc: Map<string, Map<string, number>>
}

const DEFAULT_K1 = 1.2
const DEFAULT_B = 0.75

export function tokenize(text: string): string[] {
  const normalized = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()

  const matches = normalized.match(/[a-z0-9]+/g)
  return matches ?? []
}

function buildIndex(docs: BM25Doc[]): BM25Index {
  const docFreq = new Map<string, number>()
  const termFreqByDoc = new Map<string, Map<string, number>>()

  let totalLength = 0
  for (const doc of docs) {
    totalLength += doc.tokens.length
    const tf = new Map<string, number>()
    for (const t of doc.tokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1)
    }
    termFreqByDoc.set(doc.id, tf)
    for (const t of new Set(doc.tokens)) {
      docFreq.set(t, (docFreq.get(t) ?? 0) + 1)
    }
  }

  return {
    docs,
    avgDocLength: docs.length ? totalLength / docs.length : 0,
    docFreq,
    termFreqByDoc,
  }
}

function idf(nDocs: number, df: number): number {
  return Math.log(1 + (nDocs - df + 0.5) / (df + 0.5))
}

export function rankBM25(params: {
  docs: BM25Doc[]
  queryText: string
  k1?: number
  b?: number
}): BM25Score[] {
  const { docs, queryText, k1 = DEFAULT_K1, b = DEFAULT_B } = params
  if (!queryText.trim()) return docs.map((d) => ({ id: d.id, score: 0 }))

  const index = buildIndex(docs)
  const queryTokens = tokenize(queryText)
  if (!queryTokens.length) return docs.map((d) => ({ id: d.id, score: 0 }))

  const uniqueQueryTokens = Array.from(new Set(queryTokens))
  const nDocs = index.docs.length
  const avgLen = index.avgDocLength || 1

  const scores: BM25Score[] = []
  for (const doc of index.docs) {
    const tf = index.termFreqByDoc.get(doc.id) ?? new Map<string, number>()
    const dl = doc.tokens.length
    let score = 0

    for (const token of uniqueQueryTokens) {
      const freq = tf.get(token) ?? 0
      if (freq === 0) continue
      const df = index.docFreq.get(token) ?? 0
      if (df === 0) continue

      const tokenIdf = idf(nDocs, df)
      const numerator = freq * (k1 + 1)
      const denominator = freq + k1 * (1 - b + b * (dl / avgLen))
      score += tokenIdf * (numerator / denominator)
    }

    scores.push({ id: doc.id, score })
  }

  return scores.sort((a, bScore) => bScore.score - a.score)
}
