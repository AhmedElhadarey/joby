import { and, desc, eq, inArray, sql } from "drizzle-orm";

import type {
  CandidateView,
  OpportunityView,
  PreferencesView,
  RequirementView,
} from "@/server/domain/types";
import {
  hashContent,
  normalizeCompanyName,
  type NormalizedPosting,
} from "@/server/job-sources/normalize";
import { canonicalizeIndustries, classifyIndustries } from "@/config/industries";
import type { WatchlistBoard } from "@/server/job-sources";
import type { OpportunityGroup } from "@/server/pipeline/dedupe";
import { displaySkill } from "@/server/matching/skills";

import { db, schema } from "./client";

/**
 * The only place Drizzle rows become domain views.
 *
 * Keeping the mapping here is what lets the matching engine be pure functions
 * over plain data — nothing in `src/server/matching` knows the database exists.
 */

/* -------------------------------------------------------------------------- */
/* Skills                                                                     */
/* -------------------------------------------------------------------------- */

/** Upserts skills by canonical name and returns normalized → id. */
export async function ensureSkills(
  normalized: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(normalized.filter(Boolean))];
  if (unique.length === 0) return new Map();

  await db
    .insert(schema.skills)
    .values(
      unique.map((n) => ({ normalized: n, displayName: displaySkill(n) })),
    )
    .onConflictDoNothing({ target: schema.skills.normalized });

  const rows = await db
    .select()
    .from(schema.skills)
    .where(inArray(schema.skills.normalized, unique));

  return new Map(rows.map((r) => [r.normalized, r.id]));
}

/* -------------------------------------------------------------------------- */
/* Candidate                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * The profile matches are scored against: the one derived from the most
 * recently uploaded CV.
 *
 * Older profiles and their matches are kept — a CV is never overwritten — so
 * every query that reads matches must scope to this, or a re-upload makes each
 * opportunity appear once per profile that ever existed.
 */
export async function getCurrentProfileId(
  userId: string,
): Promise<string | null> {
  const row = await db.query.candidateProfiles.findFirst({
    where: eq(schema.candidateProfiles.userId, userId),
    orderBy: desc(schema.candidateProfiles.createdAt),
    columns: { id: true },
  });
  return row?.id ?? null;
}

export async function loadCandidateView(
  userId: string,
): Promise<{ profileId: string; candidate: CandidateView } | null> {
  const profile = await db.query.candidateProfiles.findFirst({
    where: eq(schema.candidateProfiles.userId, userId),
    orderBy: desc(schema.candidateProfiles.createdAt),
    with: {
      skills: { with: { skill: true } },
      workExperiences: true,
    },
  });
  if (!profile) return null;

  return {
    profileId: profile.id,
    candidate: {
      country: profile.locationCountry ?? "",
      city: profile.locationCity,
      seniority: profile.currentSeniority,
      totalYearsExperience: profile.totalYearsExperience,
      currentRole: profile.currentRole,
      pastTitles: profile.workExperiences.map((w) => w.title),
      skills: profile.skills.map((cs) => ({
        normalized: cs.skill.normalized,
        display: cs.skill.displayName,
        level: cs.level,
        yearsOfExperience: cs.yearsOfExperience,
      })),
      industries: canonicalizeIndustries(profile.industries),
      languages: profile.languages,
      leadershipExperience: profile.leadershipExperience,
      managementExperience: profile.managementExperience,
      summary: profile.summary,
    },
  };
}

export async function loadPreferences(
  userId: string,
): Promise<PreferencesView> {
  const row = await db.query.candidatePreferences.findFirst({
    where: eq(schema.candidatePreferences.userId, userId),
  });

  if (!row) {
    throw new Error(
      "No preferences row for this user. The seed creates one; run pnpm db:seed.",
    );
  }

  return {
    country: row.country,
    willingToRelocate: row.willingToRelocate,
    desiredCountries: row.desiredCountries,
    desiredRoles: row.desiredRoles,
    localJobsEnabled: row.localJobsEnabled,
    remoteJobsEnabled: row.remoteJobsEnabled,
    hybridJobsEnabled: row.hybridJobsEnabled,
    requiresVisaSponsorship: row.requiresVisaSponsorship,
    employmentTypes: row.employmentTypes as PreferencesView["employmentTypes"],
    minSalary: row.minSalary,
    salaryCurrency: row.salaryCurrency,
    industriesOfInterest: canonicalizeIndustries(row.industriesOfInterest),
    industriesToAvoid: canonicalizeIndustries(row.industriesToAvoid),
    companiesToAvoid: row.companiesToAvoid,
    displayThreshold: row.displayThreshold,
  };
}

/* -------------------------------------------------------------------------- */
/* Opportunities                                                              */
/* -------------------------------------------------------------------------- */

async function ensureCompany(posting: NormalizedPosting): Promise<string> {
  const [row] = await db
    .insert(schema.companies)
    .values({
      normalizedName: posting.normalizedCompanyName,
      displayName: posting.companyName,
      website: posting.raw.companyWebsite ?? null,
      atsProvider: posting.raw.atsIdentity?.provider ?? null,
      atsBoardToken: posting.raw.atsIdentity?.boardToken ?? null,
    })
    .onConflictDoUpdate({
      target: schema.companies.normalizedName,
      // Keep the best display name and ATS identity we have seen.
      set: {
        displayName: sql`excluded.display_name`,
        atsProvider: sql`coalesce(${schema.companies.atsProvider}, excluded.ats_provider)`,
        atsBoardToken: sql`coalesce(${schema.companies.atsBoardToken}, excluded.ats_board_token)`,
      },
    })
    .returning({ id: schema.companies.id });

  return row.id;
}

export interface PersistedOpportunity {
  opportunityId: string;
  created: boolean;
  postingsAdded: number;
}

/**
 * Writes one deduplicated group as a single Opportunity with its Postings.
 *
 * Runs in a transaction: a half-written Opportunity with no Postings would be
 * invisible to the feed and impossible to re-discover, since the posting
 * unique index would then reject the retry.
 */
export async function persistOpportunityGroup(
  group: OpportunityGroup,
): Promise<PersistedOpportunity> {
  const primary = group.primary;

  return db.transaction(async (tx) => {
    const companyId = await ensureCompany(primary);

    // An Opportunity already exists if any of this group's postings is known.
    const existing = await tx
      .select({ opportunityId: schema.postings.opportunityId })
      .from(schema.postings)
      .where(
        inArray(
          sql`(${schema.postings.sourceId} || ':' || ${schema.postings.externalId})`,
          group.postings.map((p) => `${p.raw.sourceId}:${p.raw.externalId}`),
        ),
      )
      .limit(1);

    let opportunityId: string;
    let created = false;

    const values = {
      companyId,
      title: primary.title,
      normalizedTitle: primary.normalizedTitle,
      description: primary.description,
      locationRaw: primary.raw.locationRaw ?? null,
      city: primary.city,
      country: primary.country,
      remoteType: primary.remoteType,
      remoteScope: primary.remoteScope,
      remoteCountries: primary.remoteCountries,
      employmentType: primary.employmentType,
      seniority: primary.seniority,
      minimumYearsExperience: primary.minimumYearsExperience,
      salaryMin: primary.salaryMin,
      salaryMax: primary.salaryMax,
      salaryCurrency: primary.salaryCurrency,
      salaryPeriod: primary.salaryPeriod,
      visaSponsorship: primary.visaSponsorship,
      responsibilities: primary.responsibilities,
      benefits: [] as string[],
      canonicalUrl: group.canonicalUrl,
      lastVerifiedAt: new Date(),
      postedAt: primary.raw.postedAt ?? null,
    };

    if (existing.length > 0) {
      opportunityId = existing[0].opportunityId;
      await tx
        .update(schema.opportunities)
        .set(values)
        .where(eq(schema.opportunities.id, opportunityId));
    } else {
      const [row] = await tx
        .insert(schema.opportunities)
        .values(values)
        .returning({ id: schema.opportunities.id });
      opportunityId = row.id;
      created = true;
    }

    let postingsAdded = 0;
    for (const posting of group.postings) {
      const result = await tx
        .insert(schema.postings)
        .values({
          opportunityId,
          sourceId: posting.raw.sourceId,
          externalId: posting.raw.externalId,
          sourceUrl: posting.canonicalUrl,
          rawTitle: posting.raw.title,
          rawDescription: posting.description,
          contentHash: posting.contentHash,
          postedAt: posting.raw.postedAt ?? null,
          lastSeenAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [schema.postings.sourceId, schema.postings.externalId],
          set: { lastSeenAt: new Date(), opportunityId },
        })
        .returning({ id: schema.postings.id });
      if (result.length > 0) postingsAdded++;
    }

    // Requirements and skills are derived, so replace rather than merge.
    await tx
      .delete(schema.opportunityRequirements)
      .where(eq(schema.opportunityRequirements.opportunityId, opportunityId));

    if (primary.requirements.length > 0) {
      await tx.insert(schema.opportunityRequirements).values(
        primary.requirements.map((r) => ({
          opportunityId,
          text: r.text,
          kind: r.kind,
          isHard: r.isHard,
          parameters: r.parameters,
        })),
      );
    }

    const allSkills = [...primary.requiredSkills, ...primary.preferredSkills];
    if (allSkills.length > 0) {
      const skillIds = await ensureSkillsIn(tx, allSkills);
      await tx
        .delete(schema.opportunitySkills)
        .where(eq(schema.opportunitySkills.opportunityId, opportunityId));

      const rows = [
        ...primary.requiredSkills.map((s) => ({
          skillId: skillIds.get(s),
          requirement: "REQUIRED" as const,
        })),
        ...primary.preferredSkills.map((s) => ({
          skillId: skillIds.get(s),
          requirement: "PREFERRED" as const,
        })),
      ].filter((r): r is { skillId: string; requirement: "REQUIRED" | "PREFERRED" } =>
        Boolean(r.skillId),
      );

      if (rows.length > 0) {
        await tx
          .insert(schema.opportunitySkills)
          .values(rows.map((r) => ({ opportunityId, ...r })))
          .onConflictDoNothing();
      }
    }

    return { opportunityId, created, postingsAdded };
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function ensureSkillsIn(
  tx: Tx,
  normalized: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(normalized.filter(Boolean))];
  if (unique.length === 0) return new Map();

  await tx
    .insert(schema.skills)
    .values(unique.map((n) => ({ normalized: n, displayName: displaySkill(n) })))
    .onConflictDoNothing({ target: schema.skills.normalized });

  const rows = await tx
    .select()
    .from(schema.skills)
    .where(inArray(schema.skills.normalized, unique));

  return new Map(rows.map((r) => [r.normalized, r.id]));
}

/** Loads Opportunities as the matching engine's input shape. */
export async function loadOpportunityViews(
  opportunityIds?: string[],
): Promise<OpportunityView[]> {
  const rows = await db.query.opportunities.findMany({
    where: opportunityIds
      ? inArray(schema.opportunities.id, opportunityIds)
      : eq(schema.opportunities.status, "OPEN"),
    with: {
      company: true,
      skills: { with: { skill: true } },
      requirements: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    contentHash: hashContent(row.title, row.description),
    companyName: row.company.displayName,
    title: row.title,
    normalizedTitle: row.normalizedTitle,
    description: row.description,
    country: row.country,
    city: row.city,
    remoteType: row.remoteType,
    remoteScope: row.remoteScope,
    remoteCountries: row.remoteCountries,
    employmentType: row.employmentType,
    seniority: row.seniority,
    minimumYearsExperience: row.minimumYearsExperience,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    salaryCurrency: row.salaryCurrency,
    salaryPeriod: row.salaryPeriod as OpportunityView["salaryPeriod"],
    visaSponsorship: row.visaSponsorship,
    requiredSkills: row.skills
      .filter((s) => s.requirement === "REQUIRED")
      .map((s) => s.skill.normalized),
    preferredSkills: row.skills
      .filter((s) => s.requirement === "PREFERRED")
      .map((s) => s.skill.normalized),
    requirements: row.requirements.map(
      (r): RequirementView => ({
        text: r.text,
        kind: r.kind,
        isHard: r.isHard,
        parameters: r.parameters,
      }),
    ),
    // Derived rather than stored: classification is cheap, deterministic, and
    // changing the keyword list should take effect without a backfill.
    industries: classifyIndustries(`${row.title}\n${row.description}`),
  }));
}

/** Opportunities the user has explicitly rejected, excluded from the feed. */
export async function loadRejectedOpportunityIds(
  userId: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ opportunityId: schema.interactions.opportunityId })
    .from(schema.interactions)
    .where(
      and(
        eq(schema.interactions.userId, userId),
        eq(schema.interactions.type, "REJECTED"),
      ),
    );
  return new Set(rows.map((r) => r.opportunityId));
}

/** A model-written explanation kept from an earlier run, keyed by posting content. */
export interface CachedExplanation {
  contentHash: string;
  explanation: string;
  strengths: string[];
  concerns: string[];
}

/**
 * Explanations already paid for, by opportunity.
 *
 * A search re-runs over a corpus that is mostly unchanged, so without this every
 * run re-buys an explanation for text the model has already read. Only rows
 * carrying a content hash are returned: an empty hash marks a fallback
 * explanation, which must not be cached or it would never be upgraded.
 */
export async function loadCachedExplanations(
  profileId: string,
): Promise<Map<string, CachedExplanation>> {
  const rows = await db
    .select({
      opportunityId: schema.matches.opportunityId,
      contentHash: schema.matches.analyzedContentHash,
      explanation: schema.matches.explanation,
      strengths: schema.matches.strengths,
      concerns: schema.matches.concerns,
    })
    .from(schema.matches)
    .where(eq(schema.matches.profileId, profileId));

  const cached = new Map<string, CachedExplanation>();
  for (const row of rows) {
    if (row.contentHash.length === 0) continue;
    cached.set(row.opportunityId, {
      contentHash: row.contentHash,
      explanation: row.explanation ?? "",
      strengths: row.strengths ?? [],
      concerns: row.concerns ?? [],
    });
  }
  return cached;
}

/**
 * Makes sure every source about to run has a registry row.
 *
 * Postings carry a foreign key to `job_sources`, so a source that has never
 * been seeded would fail on insert at the end of a search rather than at the
 * start. Attribution and priority are refreshed here too, so changing them in
 * code does not need a migration or a reseed.
 */
export async function ensureSources(sources: JobSourceRegistration[]): Promise<void> {
  if (sources.length === 0) return;
  await db
    .insert(schema.jobSources)
    .values(
      sources.map((s) => ({
        id: s.id,
        displayName: s.displayName,
        enabled: true,
        attributionText: s.attribution?.text ?? null,
        attributionUrl: s.attribution?.url ?? null,
        canonicalPriority: s.canonicalPriority,
        isSample: s.isSample,
      })),
    )
    .onConflictDoUpdate({
      target: schema.jobSources.id,
      set: {
        displayName: sql`excluded.display_name`,
        attributionText: sql`excluded.attribution_text`,
        attributionUrl: sql`excluded.attribution_url`,
        canonicalPriority: sql`excluded.canonical_priority`,
        isSample: sql`excluded.is_sample`,
      },
    });
}

interface JobSourceRegistration {
  id: string;
  displayName: string;
  canonicalPriority: number;
  isSample: boolean;
  attribution?: { text: string; url: string };
}

/**
 * Company boards to poll, from the watchlist.
 *
 * Greenhouse, Lever and Ashby have no cross-company search — every lookup is
 * keyed on a board token you must already know — so this list is the whole of
 * what those three sources can see.
 */
export async function loadWatchlist(): Promise<WatchlistBoard[]> {
  const rows = await db
    .select({
      provider: schema.companies.atsProvider,
      boardToken: schema.companies.atsBoardToken,
      companyName: schema.companies.displayName,
    })
    .from(schema.companies)
    .where(eq(schema.companies.onWatchlist, true));

  return rows.flatMap((row) =>
    row.provider && row.boardToken
      ? [
          {
            provider: row.provider,
            boardToken: row.boardToken,
            companyName: row.companyName,
          },
        ]
      : [],
  );
}

/** Replaces the watchlist with exactly the boards given. */
export async function saveWatchlist(boards: WatchlistBoard[]): Promise<void> {
  // Clearing first means removing a company from the list actually removes it,
  // rather than leaving a row that keeps being polled.
  await db
    .update(schema.companies)
    .set({ onWatchlist: false, atsProvider: null, atsBoardToken: null })
    .where(eq(schema.companies.onWatchlist, true));

  for (const board of boards) {
    const normalized = normalizeCompanyName(board.companyName);
    await db
      .insert(schema.companies)
      .values({
        normalizedName: normalized,
        displayName: board.companyName,
        atsProvider: board.provider,
        atsBoardToken: board.boardToken,
        onWatchlist: true,
      })
      .onConflictDoUpdate({
        target: schema.companies.normalizedName,
        set: {
          atsProvider: board.provider,
          atsBoardToken: board.boardToken,
          onWatchlist: true,
        },
      });
  }
}
