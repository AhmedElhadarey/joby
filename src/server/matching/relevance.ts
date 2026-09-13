/**
 * BM25 relevance ranking — the cheap middle rung of the cost-control pipeline.
 *
 * This replaces vector similarity (ADR-0003). It runs over our own index, so
 * it is unaffected by upstream search-API rate limits, and it is deterministic,
 * so a test can assert exactly which Opportunities survive the filter.
 */

const K1 = 1.5;
const B = 0.75;

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "in", "is", "it", "its", "of", "on", "or", "that", "the",
  "to", "was", "were", "will", "with", "you", "your", "we", "our", "us",
  "this", "these", "those", "they", "their", "who", "what", "which", "not",
  "job", "role", "position", "work", "team", "company", "candidate",
  "experience", "years", "skills", "ability", "strong", "good", "excellent",
]);

export interface IndexedDocument {
  id: string;
  /** Raw text. Higher-signal fields should simply be repeated by the caller. */
  text: string;
}

export interface RankedDocument {
  id: string;
  score: number;
}

/**
 * Tokenizer. Keeps the punctuation that carries meaning in technology names:
 * "node.js", "c++", "ci/cd" and ".net" must survive as single tokens.
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#./\s-]/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^[-.]+|[-.]+$/g, ""))
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

export class Bm25Index {
  private readonly docLengths = new Map<string, number>();
  private readonly termFrequencies = new Map<string, Map<string, number>>();
  private readonly documentFrequencies = new Map<string, number>();
  private averageDocLength = 0;

  constructor(documents: IndexedDocument[]) {
    let totalLength = 0;

    for (const doc of documents) {
      const tokens = tokenize(doc.text);
      this.docLengths.set(doc.id, tokens.length);
      totalLength += tokens.length;

      const frequencies = new Map<string, number>();
      for (const token of tokens) {
        frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
      }
      this.termFrequencies.set(doc.id, frequencies);

      for (const term of frequencies.keys()) {
        this.documentFrequencies.set(
          term,
          (this.documentFrequencies.get(term) ?? 0) + 1,
        );
      }
    }

    this.averageDocLength =
      documents.length > 0 ? totalLength / documents.length : 0;
  }

  get size(): number {
    return this.docLengths.size;
  }

  /** Ranked descending. Documents scoring zero are omitted. */
  search(query: string | string[], limit?: number): RankedDocument[] {
    const terms = Array.isArray(query) ? query : tokenize(query);
    if (terms.length === 0 || this.size === 0) return [];

    const results: RankedDocument[] = [];

    for (const [docId, frequencies] of this.termFrequencies) {
      const docLength = this.docLengths.get(docId) ?? 0;
      let score = 0;

      for (const term of terms) {
        const termFrequency = frequencies.get(term);
        if (!termFrequency) continue;

        const df = this.documentFrequencies.get(term) ?? 0;
        // Adding 1 keeps IDF positive for terms present in every document —
        // otherwise a universally-required skill would score negatively.
        const idf = Math.log(1 + (this.size - df + 0.5) / (df + 0.5));

        const denominator =
          termFrequency +
          K1 *
            (1 -
              B +
              (B * docLength) /
                (this.averageDocLength || 1));

        score += idf * ((termFrequency * (K1 + 1)) / denominator);
      }

      if (score > 0) results.push({ id: docId, score });
    }

    results.sort((a, b) => b.score - a.score);
    return limit === undefined ? results : results.slice(0, limit);
  }
}

/**
 * Builds the query for a candidate. Skills and titles are repeated so they
 * outweigh prose from the summary — the crude equivalent of field boosting.
 */
export function buildCandidateQuery(input: {
  skills: string[];
  primarySkills: string[];
  titles: string[];
  desiredRoles: string[];
}): string[] {
  const parts: string[] = [];
  for (const skill of input.primarySkills) parts.push(skill, skill, skill);
  for (const skill of input.skills) parts.push(skill);
  for (const title of input.titles) parts.push(title, title);
  for (const role of input.desiredRoles) parts.push(role, role, role);
  return tokenize(parts.join(" "));
}
