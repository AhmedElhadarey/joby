import { sql } from "drizzle-orm";

import type { CandidateProfileData } from "@/server/cv/schema";
import { createFixtureSources } from "@/server/job-sources/fixtures";
import { persistProfile } from "@/server/services/cv";
import { runSearch } from "@/server/services/search";

import { db, schema } from "./client";

/**
 * Development seed.
 *
 * Produces a fully populated application in one command: the single user, their
 * preferences, the source registry, a candidate profile, and a scored feed
 * built by running the real pipeline over the fixture corpus.
 *
 * The profile below is development fixture data, not a real person's record.
 * A real CV enters the system only through the upload flow.
 */

const SEED_EMAIL = "you@localhost";

/**
 * A senior QA / test-automation profile. Chosen to match the shape of the
 * fixture corpus so the seeded feed shows a realistic spread of scores rather
 * than everything clustering at one end.
 */
const SEED_PROFILE: CandidateProfileData = {
  fullName: "Example Candidate",
  nameClaimStatus: "KNOWN",
  summary:
    "Senior quality assurance engineer with around seven years across manual and automated testing. Strongest in test automation with Playwright and Selenium, API testing, and Salesforce Sales Cloud quality. Has mentored junior QA staff and owned test strategy for a product surface.",
  totalYearsExperience: 7,
  currentSeniority: "SENIOR",
  currentRole: "Senior Quality Assurance Engineer",
  suggestedRoles: [
    "Senior QA Automation Engineer",
    "Software Development Engineer in Test",
    "QA Lead",
    "Salesforce QA Engineer",
  ],
  locationCity: "Cairo",
  locationCountry: "EG",
  skills: [
    { name: "Playwright", level: "PRIMARY", yearsOfExperience: 3 },
    { name: "Selenium", level: "PRIMARY", yearsOfExperience: 5 },
    { name: "Test Automation", level: "PRIMARY", yearsOfExperience: 6 },
    { name: "API Testing", level: "PRIMARY", yearsOfExperience: 5 },
    { name: "Salesforce", level: "PRIMARY", yearsOfExperience: 3 },
    { name: "Sales Cloud", level: "PRIMARY", yearsOfExperience: 3 },
    { name: "Postman", level: "PRIMARY", yearsOfExperience: 5 },
    { name: "Jira", level: "PRIMARY", yearsOfExperience: 6 },
    { name: "Manual Testing", level: "PRIMARY", yearsOfExperience: 7 },
    { name: "JavaScript", level: "SECONDARY", yearsOfExperience: 3 },
    { name: "TypeScript", level: "SECONDARY", yearsOfExperience: 2 },
    { name: "Java", level: "SECONDARY", yearsOfExperience: 3 },
    { name: "Python", level: "SECONDARY", yearsOfExperience: null },
    { name: "SQL", level: "SECONDARY", yearsOfExperience: 4 },
    { name: "MySQL", level: "SECONDARY", yearsOfExperience: 4 },
    { name: "Cypress", level: "SECONDARY", yearsOfExperience: null },
    { name: "JMeter", level: "SECONDARY", yearsOfExperience: null },
    { name: "Azure DevOps", level: "SECONDARY", yearsOfExperience: 2 },
    { name: "Zephyr", level: "SECONDARY", yearsOfExperience: 2 },
    { name: "QMetry", level: "SECONDARY", yearsOfExperience: 2 },
  ],
  languages: [
    { language: "english", proficiency: "fluent" },
    { language: "arabic", proficiency: "native" },
  ],
  industries: ["software", "saas", "fintech"],
  workExperiences: [
    {
      companyName: "FlairsTech",
      title: "Senior Quality Assurance Engineer",
      seniority: "SENIOR",
      startDate: "2021-05",
      endDate: null,
      isCurrent: true,
      location: "Cairo, Egypt",
      bullets: [
        "Reviewed requirements, specifications and technical design documents.",
        "Designed, wrote and executed automated tests and test automation frameworks.",
        "Performed Salesforce QA testing across Sales Cloud and end-to-end business processes.",
        "Performed API integration testing to validate data flow between Salesforce and external systems.",
        "Validated reports and dashboards including data accuracy, filters and business rules.",
      ],
      technologies: ["Playwright", "Selenium", "Salesforce", "Postman", "Jira"],
    },
    {
      companyName: "IPMagiX",
      title: "Quality Control Engineer",
      seniority: "MID",
      startDate: "2020-03",
      endDate: "2021-04",
      isCurrent: false,
      location: "Cairo, Egypt",
      bullets: [
        "Trained and supervised new QC staff in testing methods and standards.",
        "Acted as the single point of contact between development and testers.",
        "Estimated time, resources and budget required to test a project.",
      ],
      technologies: ["Selenium", "Jira"],
    },
    {
      companyName: "CloudInn",
      title: "Test Engineer",
      seniority: "JUNIOR",
      startDate: "2018-09",
      endDate: "2019-10",
      isCurrent: false,
      location: "Cairo, Egypt",
      bullets: [
        "Developed and documented test cases for product features.",
        "Developed automated test cases for product features.",
      ],
      technologies: ["Selenium"],
    },
  ],
  education: [
    {
      institution: "British University in Egypt",
      degree: "BSc Informatics and Computer Science",
      fieldOfStudy: "Software Engineering",
      startYear: 2014,
      endYear: 2018,
    },
  ],
  certifications: [
    { name: "ISTQB CTFL", issuer: "ISTQB", year: null },
    { name: "ISTQB MAT", issuer: "ISTQB", year: null },
    { name: "ISTQB AT", issuer: "ISTQB", year: null },
  ],
  projects: [],
  leadershipExperience: true,
  managementExperience: false,
  achievements: [
    "Mentored and supervised new QC staff in testing methods and standards.",
  ],
  strengths: [
    "Rare combination of Salesforce domain testing and modern browser automation.",
    "Three ISTQB certifications evidencing formal testing discipline.",
    "Progression from Test Engineer to Senior QA over seven years at increasing scope.",
  ],
  weaknesses: [
    "No CI/CD tooling named, which most senior automation roles now expect.",
    "No containerisation or cloud platform experience stated.",
    "Achievements are described without measurable outcomes.",
  ],
  possibleATSKeywords: [
    "QA Automation",
    "SDET",
    "Playwright",
    "Selenium",
    "API Testing",
    "Salesforce QA",
    "ISTQB",
    "Regression Testing",
  ],
  missingInformation: [
    "Whether any CI/CD pipeline experience exists (GitHub Actions, Jenkins, Azure Pipelines).",
    "Team sizes for the mentoring and supervision work described.",
    "Measurable outcomes: defect escape rate, suite runtime, coverage change.",
  ],
};

async function seed(): Promise<void> {
  console.log("Seeding JobHunter…");

  /* The single user. There is no auth; this row is the whole user table. */
  const [user] = await db
    .insert(schema.users)
    .values({ email: SEED_EMAIL, displayName: "You" })
    .onConflictDoNothing()
    .returning({ id: schema.users.id });

  const userId =
    user?.id ??
    (
      await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .limit(1)
    )[0].id;

  console.log(`  user: ${userId}`);

  await db
    .insert(schema.candidatePreferences)
    .values({
      userId,
      country: "EG",
      city: "Cairo",
      timezone: "Africa/Cairo",
      desiredRoles: [
        "Senior QA Automation Engineer",
        "SDET",
        "QA Lead",
        "Salesforce QA Engineer",
      ],
      desiredCountries: ["EG", "AE", "SA", "QA", "KW"],
      localJobsEnabled: true,
      remoteJobsEnabled: true,
      hybridJobsEnabled: true,
      willingToRelocate: true,
      requiresVisaSponsorship: true,
      employmentTypes: ["FULL_TIME"],
      salaryCurrency: "USD",
      industriesOfInterest: ["software", "saas", "fintech"],
      industriesToAvoid: [],
      companiesToAvoid: [],
    })
    .onConflictDoNothing();

  /* Source registry. Adding a source adds a row here. */
  const sources = createFixtureSources();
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
        isSample: sql`excluded.is_sample`,
      },
    });
  console.log(`  sources: ${sources.map((s) => s.id).join(", ")}`);

  /* A CV record standing in for an upload, plus its analysed profile. */
  const [cv] = await db
    .insert(schema.cvs)
    .values({
      userId,
      storagePath: "(seed — no file on disk)",
      originalFilename: "seed-profile.pdf",
      mimeType: "application/pdf",
      byteSize: 0,
      extractedText:
        "Seeded development profile. Upload a real CV to replace this.",
      contentHash: "seed",
      isOriginal: true,
    })
    .returning({ id: schema.cvs.id });

  const profileId = await persistProfile(userId, cv.id, SEED_PROFILE);
  console.log(`  profile: ${profileId}`);

  /* Run the real pipeline over the fixture corpus. */
  const summary = await runSearch(userId, {
    trigger: "seed",
    // Always the corpus: seeding must give the same feed every time, with no
    // network call and regardless of what JOB_SOURCES is set to.
    sources: createFixtureSources(),
  });
  console.log(
    `  discovered ${summary.postingsDiscovered} postings → ${summary.opportunitiesCreated} opportunities (${summary.duplicatesMerged} duplicate merged)`,
  );
  console.log(
    `  filtered ${summary.filteredDeterministic} on rules, ${summary.filteredRelevance} on relevance; ${summary.deeplyAnalyzed} explained by the model, ${summary.explanationsReused} reused from cache`,
  );

  const matches = await db
    .select({
      score: schema.matches.overallScore,
      recommendation: schema.matches.recommendation,
      title: schema.opportunities.title,
      company: schema.companies.displayName,
      eligibility: schema.matches.eligibility,
    })
    .from(schema.matches)
    .innerJoin(
      schema.opportunities,
      sql`${schema.matches.opportunityId} = ${schema.opportunities.id}`,
    )
    .innerJoin(
      schema.companies,
      sql`${schema.opportunities.companyId} = ${schema.companies.id}`,
    )
    .orderBy(sql`${schema.matches.overallScore} desc`);

  console.log("\n  Scored feed:");
  for (const m of matches) {
    const flag =
      m.eligibility === "ELIGIBLE" ? "✅" : m.eligibility === "UNCLEAR" ? "⚠️ " : "❌";
    console.log(
      `    ${String(Math.round(m.score)).padStart(3)}  ${flag} ${m.recommendation.padEnd(18)} ${m.title} — ${m.company}`,
    );
  }

  console.log("\nDone. Run `pnpm dev` and open http://localhost:3100");
}

seed()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error("\nSeed failed:", error);
    process.exit(1);
  });
