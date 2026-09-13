/**
 * Scoring weights and bands. Deliberately data, not logic: the scorer reads
 * these, so tuning the model never means editing the algorithm.
 */

export const SCORING_WEIGHTS = {
  skills: 25,
  experience: 20,
  seniority: 15,
  domain: 10,
  leadership: 10,
  location: 10,
  careerGrowth: 10,
} as const;

export type ScoreComponent = keyof typeof SCORING_WEIGHTS;

export const SCORE_COMPONENTS = Object.keys(
  SCORING_WEIGHTS,
) as readonly ScoreComponent[];

/** Weights must total 100, or an "overall score" means nothing. */
export const TOTAL_WEIGHT = Object.values(SCORING_WEIGHTS).reduce(
  (sum, w) => sum + w,
  0,
);

export const RECOMMENDATION_BANDS = [
  { min: 90, recommendation: "EXCEPTIONAL_MATCH" },
  { min: 80, recommendation: "STRONG_MATCH" },
  { min: 70, recommendation: "WORTH_APPLYING" },
  { min: 60, recommendation: "STRETCH" },
  { min: 0, recommendation: "SKIP" },
] as const;

export type Recommendation =
  (typeof RECOMMENDATION_BANDS)[number]["recommendation"];

/** Below this, an Opportunity is not shown in the feed by default. */
export const DEFAULT_DISPLAY_THRESHOLD = 60;

/** Notify only at or above this score, once notifications exist. */
export const DEFAULT_NOTIFY_THRESHOLD = 85;

/**
 * How many Opportunities survive each pre-filter stage before the expensive
 * LLM analysis runs. Deterministic filters are free; deep analysis is not.
 */
export const PIPELINE_LIMITS = {
  /** Kept after eligibility + hard-requirement rules. */
  afterDeterministicFilter: 200,
  /** Kept after BM25 relevance ranking. */
  afterRelevanceFilter: 50,
  /**
   * Pages to walk on a paginated source in one run. Arbeitnow serves 250 a
   * page newest-first, so this is a ceiling on a cold start, not a target —
   * the walk normally stops at the freshness cutoff first.
   */
  maxPagesPerSource: 4,
  /**
   * Model calls bought in one run.
   *
   * Each is roughly twenty seconds and a search runs inside a request, so a
   * live feed putting fifty roles above the threshold would be a twenty-minute
   * click. Explanations already paid for are reused free and do not count
   * against this, so each run reaches further down the feed than the last;
   * roles not yet reached carry the deterministic summary.
   */
  maxExplanationsPerRun: 12,
} as const;

export function recommendationFor(score: number): Recommendation {
  const band = RECOMMENDATION_BANDS.find((b) => score >= b.min);
  // The 0-floor band makes this total, but be explicit rather than assert.
  return band ? band.recommendation : "SKIP";
}
