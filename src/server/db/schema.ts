import { relations, sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  numeric,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* -------------------------------------------------------------------------- */
/* Enums                                                                      */
/* -------------------------------------------------------------------------- */

export const remoteTypeEnum = pgEnum("remote_type", [
  "ONSITE",
  "HYBRID",
  "REMOTE",
]);

/**
 * "Remote" alone says nothing about who may hold the role. This is the part
 * that actually decides eligibility.
 */
export const remoteScopeEnum = pgEnum("remote_scope", [
  "REMOTE_GLOBAL",
  "REMOTE_EMEA",
  "REMOTE_EU_ONLY",
  "REMOTE_US_ONLY",
  "REMOTE_SPECIFIC_COUNTRIES",
  "REMOTE_UNKNOWN",
]);

export const employmentTypeEnum = pgEnum("employment_type", [
  "FULL_TIME",
  "PART_TIME",
  "CONTRACT",
  "FREELANCE",
  "INTERNSHIP",
  "UNKNOWN",
]);

export const seniorityEnum = pgEnum("seniority", [
  "INTERN",
  "JUNIOR",
  "MID",
  "SENIOR",
  "STAFF",
  "PRINCIPAL",
  "LEAD",
  "MANAGER",
  "DIRECTOR",
  "UNKNOWN",
]);

export const recommendationEnum = pgEnum("recommendation", [
  "EXCEPTIONAL_MATCH",
  "STRONG_MATCH",
  "WORTH_APPLYING",
  "STRETCH",
  "SKIP",
]);

/** Qualitative on purpose. There is no data to justify a percentage. */
export const interviewProbabilityEnum = pgEnum("interview_probability", [
  "VERY_HIGH",
  "HIGH",
  "MEDIUM",
  "LOW",
]);

export const eligibilityEnum = pgEnum("eligibility", [
  "ELIGIBLE",
  "UNCLEAR",
  "INELIGIBLE",
]);

export const interactionTypeEnum = pgEnum("interaction_type", [
  "VIEWED",
  "SAVED",
  "REJECTED",
  "APPLIED",
]);

export const rejectionReasonEnum = pgEnum("rejection_reason", [
  "SALARY",
  "INDUSTRY",
  "LOCATION",
  "COMPANY",
  "TECHNOLOGY",
  "SENIORITY",
  "NOT_INTERESTED",
  "OTHER",
]);

export const opportunityStatusEnum = pgEnum("opportunity_status", [
  "OPEN",
  "EXPIRED",
  "FILLED",
  "UNKNOWN",
]);

/**
 * Whether a statement about the candidate came from the CV, was deduced, or is
 * absent. Only KNOWN may ever be presented as fact. See CONTEXT.md.
 */
export const claimStatusEnum = pgEnum("claim_status", [
  "KNOWN",
  "INFERRED",
  "UNKNOWN",
]);

export const skillRequirementEnum = pgEnum("skill_requirement", [
  "REQUIRED",
  "PREFERRED",
]);

export const skillLevelEnum = pgEnum("skill_level", ["PRIMARY", "SECONDARY"]);

/** What kind of condition a hard requirement expresses. */
export const hardRequirementKindEnum = pgEnum("hard_requirement_kind", [
  "CITIZENSHIP",
  "SECURITY_CLEARANCE",
  "LOCATION",
  "WORK_AUTHORIZATION",
  "LANGUAGE",
  "YEARS_OF_EXPERIENCE",
  "DEGREE",
  "OTHER",
]);

/* -------------------------------------------------------------------------- */
/* Candidate                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * One row, seeded at migration time. There is no auth (ADR-0002), but userId is
 * carried on every table that holds candidate data so that adding auth later is
 * wiring rather than a migration.
 */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  displayName: text("display_name"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** The uploaded document. The original file is never overwritten. */
export const cvs = pgTable(
  "cvs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Path on disk, under UPLOAD_DIR. Never served directly. */
    storagePath: text("storage_path").notNull(),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    /** Extracted text. Never logged. */
    extractedText: text("extracted_text").notNull(),
    /** Digest of extractedText — lets us skip re-analysing an identical CV. */
    contentHash: text("content_hash").notNull(),
    isOriginal: boolean("is_original").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("cvs_user_idx").on(t.userId)],
);

/**
 * The structured interpretation of a CV. Derived, never hand-edited to flatter
 * the candidate. Fields we aggregate across live in their own tables; fields we
 * only ever read whole live in JSONB.
 */
export const candidateProfiles = pgTable(
  "candidate_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cvId: uuid("cv_id")
      .notNull()
      .references(() => cvs.id, { onDelete: "cascade" }),

    fullName: text("full_name"),
    /** Never taken from the filename. Extracted from the document body. */
    nameClaimStatus: claimStatusEnum("name_claim_status")
      .notNull()
      .default("UNKNOWN"),

    summary: text("summary").notNull(),
    totalYearsExperience: real("total_years_experience"),
    currentSeniority: seniorityEnum("current_seniority")
      .notNull()
      .default("UNKNOWN"),
    currentRole: text("current_role"),

    locationCity: text("location_city"),
    locationCountry: text("location_country"),

    leadershipExperience: boolean("leadership_experience")
      .notNull()
      .default(false),
    managementExperience: boolean("management_experience")
      .notNull()
      .default(false),

    /** Read as a whole, never aggregated across. */
    suggestedRoles: jsonb("suggested_roles")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    languages: jsonb("languages")
      .$type<Array<{ language: string; proficiency: string }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    industries: jsonb("industries")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    projects: jsonb("projects")
      .$type<Array<{ name: string; description: string; skills: string[] }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    achievements: jsonb("achievements")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    strengths: jsonb("strengths")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    weaknesses: jsonb("weaknesses")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    atsKeywords: jsonb("ats_keywords")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** What the CV does not say, so the UI can ask rather than the AI invent. */
    missingInformation: jsonb("missing_information")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("candidate_profiles_user_idx").on(t.userId),
    uniqueIndex("candidate_profiles_cv_idx").on(t.cvId),
  ],
);

/**
 * What the candidate wants, held apart from what they have done. Feedback
 * updates preferences; it never rewrites the profile (see CONTEXT.md).
 */
export const candidatePreferences = pgTable(
  "candidate_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    country: text("country").notNull().default("EG"),
    city: text("city"),
    timezone: text("timezone"),

    desiredRoles: jsonb("desired_roles")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    desiredCountries: jsonb("desired_countries")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    localJobsEnabled: boolean("local_jobs_enabled").notNull().default(true),
    remoteJobsEnabled: boolean("remote_jobs_enabled").notNull().default(true),
    hybridJobsEnabled: boolean("hybrid_jobs_enabled").notNull().default(true),
    willingToRelocate: boolean("willing_to_relocate").notNull().default(false),
    requiresVisaSponsorship: boolean("requires_visa_sponsorship")
      .notNull()
      .default(false),

    employmentTypes: jsonb("employment_types")
      .$type<string[]>()
      .notNull()
      .default(sql`'["FULL_TIME"]'::jsonb`),

    minSalary: integer("min_salary"),
    preferredSalary: integer("preferred_salary"),
    salaryCurrency: text("salary_currency").notNull().default("USD"),
    noticePeriodDays: integer("notice_period_days"),

    industriesOfInterest: jsonb("industries_of_interest")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    industriesToAvoid: jsonb("industries_to_avoid")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Companies the candidate rejected, accumulated from feedback. */
    companiesToAvoid: jsonb("companies_to_avoid")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    displayThreshold: integer("display_threshold").notNull().default(60),
    notifyThreshold: integer("notify_threshold").notNull().default(85),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("candidate_preferences_user_idx").on(t.userId)],
);

/* -------------------------------------------------------------------------- */
/* Skills — normalized, because market-gap analysis aggregates across them     */
/* -------------------------------------------------------------------------- */

export const skills = pgTable(
  "skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Lowercased canonical form; the join key. */
    normalized: text("normalized").notNull(),
    /** How it is shown: "Kubernetes", not "kubernetes". */
    displayName: text("display_name").notNull(),
  },
  (t) => [uniqueIndex("skills_normalized_idx").on(t.normalized)],
);

export const candidateSkills = pgTable(
  "candidate_skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    level: skillLevelEnum("level").notNull().default("SECONDARY"),
    /** Years of use, when the CV states or clearly implies it. */
    yearsOfExperience: real("years_of_experience"),
  },
  (t) => [
    uniqueIndex("candidate_skills_unique").on(t.profileId, t.skillId),
    index("candidate_skills_skill_idx").on(t.skillId),
  ],
);

export const workExperiences = pgTable(
  "work_experiences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    companyName: text("company_name").notNull(),
    title: text("title").notNull(),
    seniority: seniorityEnum("seniority").notNull().default("UNKNOWN"),
    startDate: text("start_date"),
    endDate: text("end_date"),
    isCurrent: boolean("is_current").notNull().default(false),
    location: text("location"),
    /** Verbatim from the CV. Never rewritten in place. */
    bullets: jsonb("bullets")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    technologies: jsonb("technologies")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("work_experiences_profile_idx").on(t.profileId)],
);

export const education = pgTable(
  "education",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    institution: text("institution").notNull(),
    degree: text("degree"),
    fieldOfStudy: text("field_of_study"),
    startYear: integer("start_year"),
    endYear: integer("end_year"),
  },
  (t) => [index("education_profile_idx").on(t.profileId)],
);

export const certifications = pgTable(
  "certifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    issuer: text("issuer"),
    year: integer("year"),
  },
  (t) => [index("certifications_profile_idx").on(t.profileId)],
);

/* -------------------------------------------------------------------------- */
/* Discovery                                                                  */
/* -------------------------------------------------------------------------- */

/** Registry of where Postings come from. Adding a source adds a row. */
export const jobSources = pgTable(
  "job_sources",
  {
    id: text("id").primaryKey(),
    displayName: text("display_name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** Rendered on the job card where the source's terms require it. */
    attributionText: text("attribution_text"),
    attributionUrl: text("attribution_url"),
    /** Precedence when choosing an Opportunity's canonical URL; higher wins. */
    canonicalPriority: integer("canonical_priority").notNull().default(0),
    /**
     * True when the source serves invented postings. Their companies and URLs
     * do not exist, so the UI must never offer them as something to apply to.
     */
    isSample: boolean("is_sample").notNull().default(false),
  },
);

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    normalizedName: text("normalized_name").notNull(),
    displayName: text("display_name").notNull(),
    website: text("website"),
    /** ATS board token, when the company is on the watchlist. */
    atsBoardToken: text("ats_board_token"),
    atsProvider: text("ats_provider"),
    onWatchlist: boolean("on_watchlist").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("companies_normalized_idx").on(t.normalizedName)],
);

/**
 * The real open role. Matching, scoring and the feed operate here — never on a
 * Posting. See ADR-0001.
 */
export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),

    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    description: text("description").notNull(),

    locationRaw: text("location_raw"),
    city: text("city"),
    country: text("country"),

    remoteType: remoteTypeEnum("remote_type").notNull().default("ONSITE"),
    remoteScope: remoteScopeEnum("remote_scope")
      .notNull()
      .default("REMOTE_UNKNOWN"),
    /** Explicit country allowlist when scope is REMOTE_SPECIFIC_COUNTRIES. */
    remoteCountries: jsonb("remote_countries")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    employmentType: employmentTypeEnum("employment_type")
      .notNull()
      .default("UNKNOWN"),
    seniority: seniorityEnum("seniority").notNull().default("UNKNOWN"),
    minimumYearsExperience: real("minimum_years_experience"),

    // Not integer: an hourly rate is 23.52, and Postgres rejects that for an
    // integer column — which failed the entire insert, and with it the run.
    salaryMin: numeric("salary_min", { precision: 12, scale: 2, mode: "number" }),
    salaryMax: numeric("salary_max", { precision: 12, scale: 2, mode: "number" }),
    salaryCurrency: text("salary_currency"),
    /** Salary normalized to an annual figure, for comparison across sources. */
    salaryPeriod: text("salary_period"),

    visaSponsorship: boolean("visa_sponsorship"),

    responsibilities: jsonb("responsibilities")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    benefits: jsonb("benefits")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    /** Chosen by source precedence: a company's ATS beats an aggregator. */
    canonicalUrl: text("canonical_url").notNull(),

    status: opportunityStatusEnum("status").notNull().default("OPEN"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    discoveredAt: timestamp("discovered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [
    index("opportunities_company_idx").on(t.companyId),
    index("opportunities_status_idx").on(t.status),
    /**
     * The deterministic dedup key. Two Postings that agree on all three are the
     * same role until proven otherwise.
     */
    index("opportunities_dedup_idx").on(t.companyId, t.normalizedTitle, t.country),
  ],
);

/** One advertisement, from one source. Many per Opportunity. */
export const postings = pgTable(
  "postings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => jobSources.id),

    /** The source's own identifier — the strongest dedup signal we get. */
    externalId: text("external_id").notNull(),
    sourceUrl: text("source_url").notNull(),
    rawTitle: text("raw_title").notNull(),
    rawDescription: text("raw_description").notNull(),
    /** Digest of the normalized description; keys the analysis cache. */
    contentHash: text("content_hash").notNull(),

    postedAt: timestamp("posted_at", { withTimezone: true }),
    discoveredAt: timestamp("discovered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    /** The same ad from the same source is one Posting, however often seen. */
    uniqueIndex("postings_source_external_idx").on(t.sourceId, t.externalId),
    index("postings_opportunity_idx").on(t.opportunityId),
    index("postings_content_hash_idx").on(t.contentHash),
  ],
);

export const opportunitySkills = pgTable(
  "opportunity_skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    requirement: skillRequirementEnum("requirement")
      .notNull()
      .default("REQUIRED"),
  },
  (t) => [
    uniqueIndex("opportunity_skills_unique").on(t.opportunityId, t.skillId),
    index("opportunity_skills_skill_idx").on(t.skillId),
  ],
);

/**
 * Conditions a candidate either meets or does not. Evaluated before scoring;
 * failing one can exclude an Opportunity outright rather than merely lower it.
 */
export const opportunityRequirements = pgTable(
  "opportunity_requirements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    /** Verbatim from the posting, so the UI can quote rather than paraphrase. */
    text: text("text").notNull(),
    kind: hardRequirementKindEnum("kind").notNull().default("OTHER"),
    isHard: boolean("is_hard").notNull().default(false),
    /** Structured payload: {"country":"US"} or {"years":10,"skill":"kotlin"}. */
    parameters: jsonb("parameters")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => [index("opportunity_requirements_opportunity_idx").on(t.opportunityId)],
);

/* -------------------------------------------------------------------------- */
/* Judgement                                                                  */
/* -------------------------------------------------------------------------- */

export const matches = pgTable(
  "matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),

    overallScore: real("overall_score").notNull(),

    skillsScore: real("skills_score").notNull(),
    experienceScore: real("experience_score").notNull(),
    seniorityScore: real("seniority_score").notNull(),
    domainScore: real("domain_score").notNull(),
    leadershipScore: real("leadership_score").notNull(),
    locationScore: real("location_score").notNull(),
    careerGrowthScore: real("career_growth_score").notNull(),

    recommendation: recommendationEnum("recommendation").notNull(),
    interviewProbability: interviewProbabilityEnum("interview_probability")
      .notNull()
      .default("MEDIUM"),
    interviewProbabilityReason: text("interview_probability_reason"),

    eligibility: eligibilityEnum("eligibility").notNull().default("UNCLEAR"),
    eligibilityReason: text("eligibility_reason"),
    /** True when a hard requirement excluded it regardless of fit. */
    excludedByHardRequirement: boolean("excluded_by_hard_requirement")
      .notNull()
      .default(false),
    requiresRelocation: boolean("requires_relocation").notNull().default(false),

    strongMatches: jsonb("strong_matches")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    partialMatches: jsonb("partial_matches")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    missingRequirements: jsonb("missing_requirements")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    criticalMissingRequirements: jsonb("critical_missing_requirements")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    concerns: jsonb("concerns")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    strengths: jsonb("strengths")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    explanation: text("explanation").notNull(),

    /** Which Posting's content the analysis was run against. */
    analyzedContentHash: text("analyzed_content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("matches_profile_opportunity_idx").on(
      t.profileId,
      t.opportunityId,
    ),
    index("matches_user_score_idx").on(t.userId, t.overallScore),
  ],
);

export const interactions = pgTable(
  "interactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    type: interactionTypeEnum("type").notNull(),
    /** Optional: the user is never forced to justify a rejection. */
    rejectionReason: rejectionReasonEnum("rejection_reason"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("interactions_user_idx").on(t.userId),
    uniqueIndex("interactions_user_opportunity_type_idx").on(
      t.userId,
      t.opportunityId,
      t.type,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Observability                                                              */
/* -------------------------------------------------------------------------- */

/** One execution of the discovery pipeline. */
export const searchRuns = pgTable(
  "search_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),

    postingsDiscovered: integer("postings_discovered").notNull().default(0),
    opportunitiesCreated: integer("opportunities_created").notNull().default(0),
    duplicatesMerged: integer("duplicates_merged").notNull().default(0),
    filteredDeterministic: integer("filtered_deterministic").notNull().default(0),
    filteredRelevance: integer("filtered_relevance").notNull().default(0),
    deeplyAnalyzed: integer("deeply_analyzed").notNull().default(0),
    /** Survivors served from a previous run's explanation instead of the model. */
    explanationsReused: integer("explanations_reused").notNull().default(0),

    /** Per-source outcome, so one failing source is visible but not fatal. */
    sourceResults: jsonb("source_results")
      .$type<
        Array<{
          sourceId: string;
          ok: boolean;
          count: number;
          durationMs: number;
          error?: string;
        }>
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    error: text("error"),
  },
  (t) => [index("search_runs_user_idx").on(t.userId)],
);

/** One LLM call. Enough to answer "why is this slow / expensive / wrong". */
export const aiRuns = pgTable(
  "ai_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    searchRunId: uuid("search_run_id").references(() => searchRuns.id, {
      onDelete: "set null",
    }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    operation: text("operation").notNull(),
    /** Keys the cache; identical content is never analysed twice. */
    contentHash: text("content_hash"),
    cacheHit: boolean("cache_hit").notNull().default(false),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    latencyMs: integer("latency_ms"),
    /** Retries caused by schema-invalid output, which is worth knowing about. */
    validationRetries: integer("validation_retries").notNull().default(0),
    ok: boolean("ok").notNull().default(true),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ai_runs_operation_idx").on(t.operation),
    index("ai_runs_content_hash_idx").on(t.contentHash),
  ],
);

/* -------------------------------------------------------------------------- */
/* Relations                                                                  */
/* -------------------------------------------------------------------------- */

export const usersRelations = relations(users, ({ many, one }) => ({
  cvs: many(cvs),
  profiles: many(candidateProfiles),
  preferences: one(candidatePreferences),
  matches: many(matches),
  interactions: many(interactions),
}));

export const cvsRelations = relations(cvs, ({ one, many }) => ({
  user: one(users, { fields: [cvs.userId], references: [users.id] }),
  profiles: many(candidateProfiles),
}));

export const candidateProfilesRelations = relations(
  candidateProfiles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [candidateProfiles.userId],
      references: [users.id],
    }),
    cv: one(cvs, { fields: [candidateProfiles.cvId], references: [cvs.id] }),
    skills: many(candidateSkills),
    workExperiences: many(workExperiences),
    education: many(education),
    certifications: many(certifications),
    matches: many(matches),
  }),
);

export const candidateSkillsRelations = relations(
  candidateSkills,
  ({ one }) => ({
    profile: one(candidateProfiles, {
      fields: [candidateSkills.profileId],
      references: [candidateProfiles.id],
    }),
    skill: one(skills, {
      fields: [candidateSkills.skillId],
      references: [skills.id],
    }),
  }),
);

export const workExperiencesRelations = relations(
  workExperiences,
  ({ one }) => ({
    profile: one(candidateProfiles, {
      fields: [workExperiences.profileId],
      references: [candidateProfiles.id],
    }),
  }),
);

export const educationRelations = relations(education, ({ one }) => ({
  profile: one(candidateProfiles, {
    fields: [education.profileId],
    references: [candidateProfiles.id],
  }),
}));

export const certificationsRelations = relations(certifications, ({ one }) => ({
  profile: one(candidateProfiles, {
    fields: [certifications.profileId],
    references: [candidateProfiles.id],
  }),
}));

export const companiesRelations = relations(companies, ({ many }) => ({
  opportunities: many(opportunities),
}));

export const opportunitiesRelations = relations(
  opportunities,
  ({ one, many }) => ({
    company: one(companies, {
      fields: [opportunities.companyId],
      references: [companies.id],
    }),
    postings: many(postings),
    skills: many(opportunitySkills),
    requirements: many(opportunityRequirements),
    matches: many(matches),
    interactions: many(interactions),
  }),
);

export const postingsRelations = relations(postings, ({ one }) => ({
  opportunity: one(opportunities, {
    fields: [postings.opportunityId],
    references: [opportunities.id],
  }),
  source: one(jobSources, {
    fields: [postings.sourceId],
    references: [jobSources.id],
  }),
}));

export const opportunitySkillsRelations = relations(
  opportunitySkills,
  ({ one }) => ({
    opportunity: one(opportunities, {
      fields: [opportunitySkills.opportunityId],
      references: [opportunities.id],
    }),
    skill: one(skills, {
      fields: [opportunitySkills.skillId],
      references: [skills.id],
    }),
  }),
);

export const opportunityRequirementsRelations = relations(
  opportunityRequirements,
  ({ one }) => ({
    opportunity: one(opportunities, {
      fields: [opportunityRequirements.opportunityId],
      references: [opportunities.id],
    }),
  }),
);

export const matchesRelations = relations(matches, ({ one }) => ({
  user: one(users, { fields: [matches.userId], references: [users.id] }),
  profile: one(candidateProfiles, {
    fields: [matches.profileId],
    references: [candidateProfiles.id],
  }),
  opportunity: one(opportunities, {
    fields: [matches.opportunityId],
    references: [opportunities.id],
  }),
}));

export const interactionsRelations = relations(interactions, ({ one }) => ({
  user: one(users, { fields: [interactions.userId], references: [users.id] }),
  opportunity: one(opportunities, {
    fields: [interactions.opportunityId],
    references: [opportunities.id],
  }),
}));
