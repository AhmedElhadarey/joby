import { eq } from "drizzle-orm";

import { PIPELINE_LIMITS } from "@/config/scoring";
import { getAIProvider } from "@/server/ai";
import { db, schema } from "@/server/db/client";
import {
  ensureSources,
  loadWatchlist,
  loadCachedExplanations,
  loadCandidateView,
  loadOpportunityViews,
  loadPreferences,
  persistOpportunityGroup,
} from "@/server/db/repository";
import type { CandidateView, OpportunityView, PreferencesView } from "@/server/domain/types";
import { createSources, type WatchlistBoard } from "@/server/job-sources";
import { normalizePosting } from "@/server/job-sources/normalize";
import { discoverFromSources, type JobSource } from "@/server/job-sources/types";
import { explainMatch, fallbackExplanation } from "@/server/matching/explain";
import { Bm25Index, buildCandidateQuery } from "@/server/matching/relevance";
import { scoreOpportunity, type MatchScore } from "@/server/matching/scorer";

export interface SearchRunSummary {
  searchRunId: string;
  postingsDiscovered: number;
  opportunitiesCreated: number;
  duplicatesMerged: number;
  filteredDeterministic: number;
  /** Eligible, but below the per-run cap on how many are ranked. */
  notReached: number;
  filteredRelevance: number;
  deeplyAnalyzed: number;
  explanationsReused: number;
  sourceResults: Array<{
    sourceId: string;
    ok: boolean;
    count: number;
    durationMs: number;
    error?: string;
  }>;
}

/**
 * One end-to-end search run: discover → normalize → dedupe → persist → filter
 * → score → explain → store.
 *
 * The filters run in cost order. Everything before the LLM step is free and
 * deterministic, so only a small, already-plausible set ever reaches a model.
 */
export async function runSearch(
  userId: string,
  options: {
    trigger?: string;
    sources?: JobSource[];
    watchlist?: WatchlistBoard[];
  } = {},
): Promise<SearchRunSummary> {
  const sources =
    options.sources ?? createSources(options.watchlist ?? (await loadWatchlist()));
  // Postings reference job_sources by foreign key, so the registry has to know
  // about a source before its first posting is stored, not after.
  await ensureSources(sources);

  const [runRow] = await db
    .insert(schema.searchRuns)
    .values({ userId, trigger: options.trigger ?? "manual" })
    .returning({ id: schema.searchRuns.id });
  const searchRunId = runRow.id;

  try {
    const loaded = await loadCandidateView(userId);
    if (!loaded) {
      throw new Error(
        "No candidate profile yet. Upload a CV before running a search.",
      );
    }
    const { profileId, candidate } = loaded;
    const preferences = await loadPreferences(userId);

    /* 1 — Discover. Source failures are isolated, never fatal. */
    const { postings: raw, outcomes } = await discoverFromSources(sources, {
      queries: [...preferences.desiredRoles, candidate.currentRole ?? ""].filter(
        Boolean,
      ),
      countries: [preferences.country, ...preferences.desiredCountries],
      includeRemote: preferences.remoteJobsEnabled,
      includeOnsite: preferences.localJobsEnabled || preferences.hybridJobsEnabled,
      employmentTypes: preferences.employmentTypes,
    });

    /* 2 — Normalize. Deterministic; no model involved. */
    const normalized = raw.map(normalizePosting);

    /* 3 — Deduplicate into Opportunities. */
    const sourcePriority = Object.fromEntries(
      sources.map((s) => [s.id, s.canonicalPriority]),
    );
    const { groupPostings } = await import("@/server/pipeline/dedupe");
    const groups = groupPostings(normalized, { sourcePriority });
    const duplicatesMerged = normalized.length - groups.length;

    /* 4 — Persist. */
    let opportunitiesCreated = 0;
    const opportunityIds: string[] = [];
    for (const group of groups) {
      const result = await persistOpportunityGroup(group);
      if (result.created) opportunitiesCreated++;
      opportunityIds.push(result.opportunityId);
    }

    /* 5 — Score. */
    const views = await loadOpportunityViews(opportunityIds);
    const scored = await scoreAndExplain(
      views,
      candidate,
      preferences,
      userId,
      profileId,
      searchRunId,
    );

    const summary: SearchRunSummary = {
      searchRunId,
      postingsDiscovered: raw.length,
      opportunitiesCreated,
      duplicatesMerged,
      filteredDeterministic: scored.filteredDeterministic,
      notReached: scored.notReached,
      filteredRelevance: scored.filteredRelevance,
      deeplyAnalyzed: scored.deeplyAnalyzed,
      explanationsReused: scored.reusedFromCache,
      sourceResults: outcomes,
    };

    await db
      .update(schema.searchRuns)
      .set({
        finishedAt: new Date(),
        postingsDiscovered: summary.postingsDiscovered,
        opportunitiesCreated: summary.opportunitiesCreated,
        duplicatesMerged: summary.duplicatesMerged,
        filteredDeterministic: summary.filteredDeterministic,
        filteredRelevance: summary.filteredRelevance,
        deeplyAnalyzed: summary.deeplyAnalyzed,
        explanationsReused: summary.explanationsReused,
        sourceResults: outcomes,
      })
      .where(eq(schema.searchRuns.id, searchRunId));

    return summary;
  } catch (error) {
    await db
      .update(schema.searchRuns)
      .set({
        finishedAt: new Date(),
        error: error instanceof Error ? error.message : String(error),
      })
      .where(eq(schema.searchRuns.id, searchRunId));
    throw error;
  }
}

interface ScoringOutcome {
  filteredDeterministic: number;
  notReached: number;
  filteredRelevance: number;
  deeplyAnalyzed: number;
  reusedFromCache: number;
}

async function scoreAndExplain(
  views: OpportunityView[],
  candidate: CandidateView,
  preferences: PreferencesView,
  userId: string,
  profileId: string,
  searchRunId: string,
): Promise<ScoringOutcome> {
  /* Stage 1 — deterministic scoring. Free, so it runs on everything. */
  const allScores = new Map<string, MatchScore>();
  for (const view of views) {
    allScores.set(view.id, scoreOpportunity(view, candidate, preferences));
  }

  const eligible = views
    .filter((view) => {
      const score = allScores.get(view.id)!;
      // Ineligible or hard-excluded roles are stored with their score so the
      // user can see why, but they never justify an LLM call.
      return !score.excludedByHardRequirement && score.eligibility !== "INELIGIBLE";
    })
    // Best first before the cap. Slicing in whatever order the database
    // returned kept an arbitrary 200 of 1,700 — on the first live run that
    // threw away nearly every good match and left two roles worth explaining.
    .sort(
      (a, b) =>
        allScores.get(b.id)!.overallScore - allScores.get(a.id)!.overallScore,
    );

  const survivors = eligible.slice(0, PIPELINE_LIMITS.afterDeterministicFilter);

  /* Stage 2 — BM25 relevance over our own index. Still free. */
  const index = new Bm25Index(
    survivors.map((v) => ({
      id: v.id,
      // Title and skills repeated so they outweigh body prose.
      text: `${v.title} ${v.title} ${v.requiredSkills.join(" ")} ${v.requiredSkills.join(" ")} ${v.preferredSkills.join(" ")} ${v.description}`,
    })),
  );

  const query = buildCandidateQuery({
    skills: candidate.skills.map((s) => s.normalized),
    primarySkills: candidate.skills
      .filter((s) => s.level === "PRIMARY")
      .map((s) => s.normalized),
    titles: [candidate.currentRole, ...candidate.pastTitles].filter(
      (t): t is string => Boolean(t),
    ),
    desiredRoles: preferences.desiredRoles,
  });

  const ranked = index.search(query, PIPELINE_LIMITS.afterRelevanceFilter);
  const relevantIds = new Set(ranked.map((r) => r.id));
  // A corpus too small to rank meaningfully should not be filtered to nothing.
  const forAnalysis =
    relevantIds.size > 0
      ? survivors.filter((v) => relevantIds.has(v.id))
      : survivors;

  /* Stage 3 — the only paid stage. Explanations for what survived.
   *
   * A run is mostly the same corpus as the last one, so an explanation is
   * bought once per (profile, posting text) and reused until the posting is
   * edited upstream. The hash is over the posting's own content, so a rewritten
   * description invalidates it and a re-listing of identical text does not. */
  const provider = getAIProvider();
  const cached = await loadCachedExplanations(profileId);
  let deeplyAnalyzed = 0;
  let reusedFromCache = 0;

  // Highest first, so the budget below is spent on what the user reads first.
  const ordered = [...views].sort(
    (a, b) => allScores.get(b.id)!.overallScore - allScores.get(a.id)!.overallScore,
  );
  const worthExplaining = new Set(
    ordered
      .filter(
        (view) =>
          forAnalysis.some((v) => v.id === view.id) &&
          allScores.get(view.id)!.overallScore >= preferences.displayThreshold,
      )
      .map((view) => view.id),
  );
  // The budget counts model calls, not places in the queue. Counting cache
  // hits against it would let the same twelve roles hold every slot forever,
  // and the thirteenth would never be explained by any run.
  let budgetRemaining = PIPELINE_LIMITS.maxExplanationsPerRun;

  for (const view of ordered) {
    const score = allScores.get(view.id)!;
    const shouldExplain = worthExplaining.has(view.id);

    let explanation = fallbackExplanation(view, score);
    // Empty unless the text below was actually written by the model — a
    // fallback must never be cached, or it would be served forever.
    let analyzedContentHash = "";

    const hit = cached.get(view.id);
    // Reuse a paid explanation whenever the text still matches, even if this
    // run would not have bought one: a role that drifts below the budget must
    // not have its explanation overwritten with a fallback and then re-bought
    // when it drifts back.
    if (hit?.contentHash === view.contentHash) {
      explanation = {
        explanation: hit.explanation,
        strengths: hit.strengths,
        concerns: hit.concerns,
      };
      analyzedContentHash = hit.contentHash;
      if (shouldExplain) reusedFromCache++;
    } else if (shouldExplain && budgetRemaining > 0) {
      budgetRemaining--;
      const started = Date.now();
      try {
        const result = await explainMatch(view, candidate, score, provider);
        explanation = result.explanation;
        analyzedContentHash = view.contentHash;
        deeplyAnalyzed++;
        await recordAiRun(searchRunId, provider.name, provider.model, true, {
          latencyMs: result.latencyMs,
        });
      } catch (error) {
        // A failed explanation degrades prose, never the score or the feed.
        await recordAiRun(searchRunId, provider.name, provider.model, false, {
          latencyMs: Date.now() - started,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    await upsertMatch(
      userId,
      profileId,
      view,
      score,
      explanation,
      analyzedContentHash,
    );
  }

  return {
    // Only the rules. The cap that follows them is counted separately, or a
    // run log reads as though eligibility rejected 1,400 roles it never saw.
    filteredDeterministic: views.length - eligible.length,
    notReached: eligible.length - survivors.length,
    filteredRelevance: survivors.length - forAnalysis.length,
    deeplyAnalyzed,
    reusedFromCache,
  };
}

async function upsertMatch(
  userId: string,
  profileId: string,
  view: OpportunityView,
  score: MatchScore,
  explanation: { explanation: string; strengths: string[]; concerns: string[] },
  analyzedContentHash: string,
): Promise<void> {
  const values = {
    userId,
    profileId,
    opportunityId: view.id,
    overallScore: score.overallScore,
    skillsScore: score.components.skills,
    experienceScore: score.components.experience,
    seniorityScore: score.components.seniority,
    domainScore: score.components.domain,
    leadershipScore: score.components.leadership,
    locationScore: score.components.location,
    careerGrowthScore: score.components.careerGrowth,
    recommendation: score.recommendation,
    interviewProbability: score.interviewProbability,
    interviewProbabilityReason: score.interviewProbabilityReason,
    eligibility: score.eligibility,
    eligibilityReason: score.eligibilityReason,
    excludedByHardRequirement: score.excludedByHardRequirement,
    requiresRelocation: score.requiresRelocation,
    strongMatches: score.strongMatches,
    partialMatches: score.partialMatches,
    missingRequirements: score.missingRequirements,
    criticalMissingRequirements: score.criticalMissingRequirements,
    concerns: [...new Set([...score.concerns, ...explanation.concerns])],
    strengths: [...new Set([...explanation.strengths, ...score.strongMatches])],
    explanation: explanation.explanation,
    analyzedContentHash,
  };

  await db
    .insert(schema.matches)
    .values(values)
    .onConflictDoUpdate({
      target: [schema.matches.profileId, schema.matches.opportunityId],
      set: values,
    });
}

async function recordAiRun(
  searchRunId: string,
  provider: string,
  model: string,
  ok: boolean,
  extra: { latencyMs: number; error?: string },
): Promise<void> {
  await db.insert(schema.aiRuns).values({
    searchRunId,
    provider,
    model,
    operation: "match.explain",
    ok,
    latencyMs: extra.latencyMs,
    error: extra.error,
  });
}
