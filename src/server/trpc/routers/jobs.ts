import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { schema } from "@/server/db/client";
import { getCurrentProfileId } from "@/server/db/repository";
import { normalizeTitleText } from "@/server/matching/skills";
import { runSearch } from "@/server/services/search";

import { router, userProcedure } from "../init";

const RecommendationEnum = z.enum([
  "EXCEPTIONAL_MATCH",
  "STRONG_MATCH",
  "WORTH_APPLYING",
  "STRETCH",
  "SKIP",
]);

export const jobsRouter = router({
  /**
   * The feed. Ranked by score, and by default hiding anything the user has
   * rejected or that falls below their threshold — quality over quantity is a
   * default, not a filter the user has to discover.
   */
  feed: userProcedure
    .input(
      z
        .object({
          minScore: z.number().min(0).max(100).optional(),
          recommendations: z.array(RecommendationEnum).optional(),
          includeRejected: z.boolean().default(false),
          savedOnly: z.boolean().default(false),
          eligibleOnly: z.boolean().default(false),
          search: z.string().max(200).optional(),
          limit: z.number().min(1).max(200).default(50),
        })
        .default({ includeRejected: false, savedOnly: false, eligibleOnly: false, limit: 50 }),
    )
    .query(async ({ ctx, input }) => {
      const preferences = await ctx.db.query.candidatePreferences.findFirst({
        where: eq(schema.candidatePreferences.userId, ctx.userId),
      });
      const threshold = input.minScore ?? preferences?.displayThreshold ?? 60;

      const interactions = await ctx.db
        .select({
          opportunityId: schema.interactions.opportunityId,
          type: schema.interactions.type,
        })
        .from(schema.interactions)
        .where(eq(schema.interactions.userId, ctx.userId));

      const rejected = new Set(
        interactions.filter((i) => i.type === "REJECTED").map((i) => i.opportunityId),
      );
      const saved = new Set(
        interactions.filter((i) => i.type === "SAVED").map((i) => i.opportunityId),
      );
      const applied = new Set(
        interactions.filter((i) => i.type === "APPLIED").map((i) => i.opportunityId),
      );

      // Scoped to the current profile: a re-uploaded CV creates a new one, and
      // its predecessor's matches must not reappear alongside.
      const profileId = await getCurrentProfileId(ctx.userId);
      if (!profileId) return { items: [], threshold, totalBeforeFilters: 0 };

      const rows = await ctx.db.query.matches.findMany({
        where: and(
          eq(schema.matches.userId, ctx.userId),
          eq(schema.matches.profileId, profileId),
          gte(schema.matches.overallScore, threshold),
          input.recommendations?.length
            ? inArray(schema.matches.recommendation, input.recommendations)
            : undefined,
        ),
        orderBy: desc(schema.matches.overallScore),
        limit: 200,
        with: {
          opportunity: {
            with: {
              company: true,
              postings: { with: { source: true } },
              skills: { with: { skill: true } },
            },
          },
        },
      });

      // "fullstack", "full stack" and "full-stack" are the same search. The
      // raw substring check matched only the spelling the user happened to
      // type, which made a healthy feed look like it had one job.
      const needle = input.search ? normalizeTitleText(input.search.trim()) : "";

      const items = rows
        .filter((row) => input.includeRejected || !rejected.has(row.opportunityId))
        .filter((row) => !input.savedOnly || saved.has(row.opportunityId))
        .filter((row) => !input.eligibleOnly || row.eligibility === "ELIGIBLE")
        .filter((row) => {
          if (!needle) return true;
          // Location is part of the search too. "Egypt", "Cairo" and "EMEA"
          // are the questions this feed is asked most, and the old haystack
          // was title plus company only.
          const haystack = normalizeTitleText(
            [
              row.opportunity.title,
              row.opportunity.company.displayName,
              row.opportunity.city,
              row.opportunity.country,
              row.opportunity.locationRaw,
              row.opportunity.remoteType,
              row.opportunity.remoteScope,
            ]
              .filter(Boolean)
              .join(" "),
          );
          return haystack.includes(needle);
        })
        .slice(0, input.limit)
        .map((row) => ({
          matchId: row.id,
          opportunityId: row.opportunityId,
          title: row.opportunity.title,
          company: row.opportunity.company.displayName,
          city: row.opportunity.city,
          country: row.opportunity.country,
          remoteType: row.opportunity.remoteType,
          remoteScope: row.opportunity.remoteScope,
          salaryMin: row.opportunity.salaryMin,
          salaryMax: row.opportunity.salaryMax,
          salaryCurrency: row.opportunity.salaryCurrency,
          salaryPeriod: row.opportunity.salaryPeriod,
          postedAt: row.opportunity.postedAt,
          canonicalUrl: row.opportunity.canonicalUrl,
          overallScore: row.overallScore,
          recommendation: row.recommendation,
          eligibility: row.eligibility,
          requiresRelocation: row.requiresRelocation,
          strongMatches: row.strongMatches,
          missingRequirements: row.missingRequirements,
          sourceCount: row.opportunity.postings.length,
          sources: [
            ...new Set(row.opportunity.postings.map((p) => p.source.displayName)),
          ],
          // Every posting invented means there is nothing real to apply to.
          isSample: row.opportunity.postings.every((p) => p.source.isSample),
          isSaved: saved.has(row.opportunityId),
          isRejected: rejected.has(row.opportunityId),
          isApplied: applied.has(row.opportunityId),
        }));

      return { items, threshold, totalBeforeFilters: rows.length };
    }),

  /** Everything the detail page shows for one Opportunity. */
  byId: userProcedure
    .input(z.object({ opportunityId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const profileId = await getCurrentProfileId(ctx.userId);
      if (!profileId) return null;

      const match = await ctx.db.query.matches.findFirst({
        where: and(
          eq(schema.matches.userId, ctx.userId),
          eq(schema.matches.profileId, profileId),
          eq(schema.matches.opportunityId, input.opportunityId),
        ),
        with: {
          opportunity: {
            with: {
              company: true,
              postings: { with: { source: true } },
              skills: { with: { skill: true } },
              requirements: true,
            },
          },
        },
      });

      if (!match) return null;

      const interactions = await ctx.db
        .select()
        .from(schema.interactions)
        .where(
          and(
            eq(schema.interactions.userId, ctx.userId),
            eq(schema.interactions.opportunityId, input.opportunityId),
          ),
        );

      return {
        match: {
          overallScore: match.overallScore,
          components: {
            skills: match.skillsScore,
            experience: match.experienceScore,
            seniority: match.seniorityScore,
            domain: match.domainScore,
            leadership: match.leadershipScore,
            location: match.locationScore,
            careerGrowth: match.careerGrowthScore,
          },
          recommendation: match.recommendation,
          eligibility: match.eligibility,
          eligibilityReason: match.eligibilityReason,
          requiresRelocation: match.requiresRelocation,
          excludedByHardRequirement: match.excludedByHardRequirement,
          interviewProbability: match.interviewProbability,
          interviewProbabilityReason: match.interviewProbabilityReason,
          explanation: match.explanation,
          strengths: match.strengths,
          strongMatches: match.strongMatches,
          partialMatches: match.partialMatches,
          missingRequirements: match.missingRequirements,
          criticalMissingRequirements: match.criticalMissingRequirements,
          concerns: match.concerns,
        },
        opportunity: {
          id: match.opportunity.id,
          title: match.opportunity.title,
          company: match.opportunity.company.displayName,
          companyWebsite: match.opportunity.company.website,
          description: match.opportunity.description,
          city: match.opportunity.city,
          country: match.opportunity.country,
          remoteType: match.opportunity.remoteType,
          remoteScope: match.opportunity.remoteScope,
          remoteCountries: match.opportunity.remoteCountries,
          employmentType: match.opportunity.employmentType,
          seniority: match.opportunity.seniority,
          minimumYearsExperience: match.opportunity.minimumYearsExperience,
          salaryMin: match.opportunity.salaryMin,
          salaryMax: match.opportunity.salaryMax,
          salaryCurrency: match.opportunity.salaryCurrency,
          salaryPeriod: match.opportunity.salaryPeriod,
          visaSponsorship: match.opportunity.visaSponsorship,
          responsibilities: match.opportunity.responsibilities,
          canonicalUrl: match.opportunity.canonicalUrl,
          postedAt: match.opportunity.postedAt,
          requiredSkills: match.opportunity.skills
            .filter((s) => s.requirement === "REQUIRED")
            .map((s) => s.skill.displayName),
          preferredSkills: match.opportunity.skills
            .filter((s) => s.requirement === "PREFERRED")
            .map((s) => s.skill.displayName),
          hardRequirements: match.opportunity.requirements
            .filter((r) => r.isHard)
            .map((r) => ({ text: r.text, kind: r.kind })),
          // Every posting invented means there is nothing real to apply to.
          isSample: match.opportunity.postings.every((p) => p.source.isSample),
          // Every place this role was found, with attribution where required.
          postings: match.opportunity.postings.map((p) => ({
            sourceName: p.source.displayName,
            attributionText: p.source.attributionText,
            attributionUrl: p.source.attributionUrl,
            url: p.sourceUrl,
          })),
        },
        interactions: interactions.map((i) => ({
          type: i.type,
          rejectionReason: i.rejectionReason,
          createdAt: i.createdAt,
        })),
      };
    }),

  save: userProcedure
    .input(z.object({ opportunityId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .insert(schema.interactions)
        .values({
          userId: ctx.userId,
          opportunityId: input.opportunityId,
          type: "SAVED",
        })
        .onConflictDoNothing();

      // Saving something previously rejected is a change of mind, not both.
      await ctx.db
        .delete(schema.interactions)
        .where(
          and(
            eq(schema.interactions.userId, ctx.userId),
            eq(schema.interactions.opportunityId, input.opportunityId),
            eq(schema.interactions.type, "REJECTED"),
          ),
        );
      return { ok: true };
    }),

  unsave: userProcedure
    .input(z.object({ opportunityId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .delete(schema.interactions)
        .where(
          and(
            eq(schema.interactions.userId, ctx.userId),
            eq(schema.interactions.opportunityId, input.opportunityId),
            eq(schema.interactions.type, "SAVED"),
          ),
        );
      return { ok: true };
    }),

  /**
   * Rejecting records a reason when the user offers one, and feeds it into
   * preferences — never into the candidate profile. Wanting to avoid an
   * industry is not a fact about someone's experience.
   */
  reject: userProcedure
    .input(
      z.object({
        opportunityId: z.string().uuid(),
        reason: z
          .enum([
            "SALARY",
            "INDUSTRY",
            "LOCATION",
            "COMPANY",
            "TECHNOLOGY",
            "SENIORITY",
            "NOT_INTERESTED",
            "OTHER",
          ])
          .optional(),
        note: z.string().max(500).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .insert(schema.interactions)
        .values({
          userId: ctx.userId,
          opportunityId: input.opportunityId,
          type: "REJECTED",
          rejectionReason: input.reason,
          note: input.note,
        })
        .onConflictDoUpdate({
          target: [
            schema.interactions.userId,
            schema.interactions.opportunityId,
            schema.interactions.type,
          ],
          set: { rejectionReason: input.reason, note: input.note },
        });

      await ctx.db
        .delete(schema.interactions)
        .where(
          and(
            eq(schema.interactions.userId, ctx.userId),
            eq(schema.interactions.opportunityId, input.opportunityId),
            eq(schema.interactions.type, "SAVED"),
          ),
        );

      // "Never this company again" is an explicit, reversible preference.
      if (input.reason === "COMPANY") {
        const opportunity = await ctx.db.query.opportunities.findFirst({
          where: eq(schema.opportunities.id, input.opportunityId),
          with: { company: true },
        });
        const preferences = await ctx.db.query.candidatePreferences.findFirst({
          where: eq(schema.candidatePreferences.userId, ctx.userId),
        });
        if (opportunity && preferences) {
          const next = [
            ...new Set([
              ...preferences.companiesToAvoid,
              opportunity.company.displayName,
            ]),
          ];
          await ctx.db
            .update(schema.candidatePreferences)
            .set({ companiesToAvoid: next, updatedAt: new Date() })
            .where(eq(schema.candidatePreferences.userId, ctx.userId));
        }
      }

      return { ok: true };
    }),

  markApplied: userProcedure
    .input(z.object({ opportunityId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .insert(schema.interactions)
        .values({
          userId: ctx.userId,
          opportunityId: input.opportunityId,
          type: "APPLIED",
        })
        .onConflictDoNothing();
      return { ok: true };
    }),

  runSearch: userProcedure.mutation(async ({ ctx }) => {
    return runSearch(ctx.userId, { trigger: "manual" });
  }),

  /** The dashboard's headline numbers, computed from stored matches only. */
  dashboard: userProcedure.query(async ({ ctx }) => {
    const profileId = await getCurrentProfileId(ctx.userId);
    const scopedToProfile = profileId
      ? and(
          eq(schema.matches.userId, ctx.userId),
          eq(schema.matches.profileId, profileId),
        )
      : eq(schema.matches.userId, ctx.userId);

    const [counts] = await ctx.db
      .select({
        total: sql<number>`count(*)::int`,
        exceptional: sql<number>`count(*) filter (where ${schema.matches.recommendation} = 'EXCEPTIONAL_MATCH')::int`,
        strong: sql<number>`count(*) filter (where ${schema.matches.recommendation} = 'STRONG_MATCH')::int`,
        worthApplying: sql<number>`count(*) filter (where ${schema.matches.recommendation} = 'WORTH_APPLYING')::int`,
        eligible: sql<number>`count(*) filter (where ${schema.matches.eligibility} = 'ELIGIBLE')::int`,
        averageScore: sql<number>`coalesce(round(avg(${schema.matches.overallScore})::numeric, 1), 0)::float8`,
      })
      .from(schema.matches)
      .where(scopedToProfile);

    const [interactionCounts] = await ctx.db
      .select({
        saved: sql<number>`count(*) filter (where ${schema.interactions.type} = 'SAVED')::int`,
        applied: sql<number>`count(*) filter (where ${schema.interactions.type} = 'APPLIED')::int`,
        rejected: sql<number>`count(*) filter (where ${schema.interactions.type} = 'REJECTED')::int`,
      })
      .from(schema.interactions)
      .where(eq(schema.interactions.userId, ctx.userId));

    /**
     * The most common requirement absent from the CV, across matches the
     * candidate is actually eligible for. Grounded entirely in collected
     * postings — no general advice, no invented statistics.
     */
    const gapRows = await ctx.db
      .select({ missing: schema.matches.missingRequirements })
      .from(schema.matches)
      .where(and(scopedToProfile, eq(schema.matches.eligibility, "ELIGIBLE")));

    const gapCounts = new Map<string, number>();
    for (const row of gapRows) {
      for (const gap of row.missing) {
        // Skill names are short; full requirement sentences are not aggregable.
        if (gap.length > 40) continue;
        gapCounts.set(gap, (gapCounts.get(gap) ?? 0) + 1);
      }
    }
    const topGaps = [...gapCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([skill, count]) => ({
        skill,
        count,
        percentage: Math.round((count / Math.max(gapRows.length, 1)) * 100),
      }));

    const lastRun = await ctx.db.query.searchRuns.findFirst({
      where: eq(schema.searchRuns.userId, ctx.userId),
      orderBy: desc(schema.searchRuns.startedAt),
    });

    return {
      ...counts,
      ...interactionCounts,
      topGaps,
      analyzedOpportunities: gapRows.length,
      lastRun: lastRun
        ? {
            startedAt: lastRun.startedAt,
            finishedAt: lastRun.finishedAt,
            postingsDiscovered: lastRun.postingsDiscovered,
            duplicatesMerged: lastRun.duplicatesMerged,
            deeplyAnalyzed: lastRun.deeplyAnalyzed,
            sourceResults: lastRun.sourceResults,
            error: lastRun.error,
          }
        : null,
    };
  }),
});
