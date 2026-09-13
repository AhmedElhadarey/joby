import { getAIProvider } from "@/server/ai";
import { TRUTHFULNESS_RULE } from "@/server/ai/prompt";
import type { AIProvider } from "@/server/ai/types";

import {
  CandidateProfileSchema,
  CareerPositioningSchema,
  type CandidateProfileData,
  type CareerPositioningData,
} from "./schema";

const ANALYSIS_SYSTEM = `You are a meticulous technical recruiter reading a CV in order to build a structured profile of the candidate.

${TRUTHFULNESS_RULE}

Additional rules specific to this task:

- Judge seniority from evidence — scope of work, autonomy, breadth of ownership, years — not from the job title alone. A title inflated relative to the described work should be reported at the level the work supports, and the discrepancy noted in weaknesses.
- Copy bullet points verbatim into workExperiences.bullets. Do not rewrite, condense or improve them. They are the source of truth for later analysis.
- Mark a skill PRIMARY only where the CV shows substantial hands-on use, not where it appears once in a list.
- Name each skill as the technology, tool or practice itself — "Salesforce", "Sales Cloud", "API testing", "test automation" — not as a description of using it. Write "Salesforce" and "Sales Cloud" as separate entries rather than "Salesforce Sales Cloud testing", and "API testing" rather than "API integration testing". These names are matched against job postings, so a descriptive phrase reads as a skill the candidate does not have.
- Set yearsOfExperience on a skill only when the CV states a duration or one can be computed from dated roles. Otherwise null.
- locationCountry must be an ISO 3166-1 alpha-2 code or null. Infer it from a stated address or phone country code; do not guess from a language or a university.
- The candidate's name appears in the document body. If you cannot find it there, return null and set nameClaimStatus to UNKNOWN.
- missingInformation is where you note what a recruiter would expect and did not find. This is how the application asks the candidate instead of inventing an answer.

Formatting rules for the fields themselves:

- Do NOT prefix any prose with classification labels. Never write "KNOWN: ..." or "INFERRED: ..." inside summary, strengths, weaknesses or any other text field. The classification governs what you are permitted to assert; it is not part of the text. The only place a classification is recorded is nameClaimStatus.
- Where something is genuinely uncertain, say so in ordinary language ("the CV does not state whether...") or record it in missingInformation.

Reading a multi-column layout:

The text was extracted from a formatted document with the original line structure reconstructed from glyph positions. Each line therefore corresponds to a row on the page, and a date range appears on the same line as the role it belongs to.

- A sidebar still interleaves: contact details, education and skills appear on the same lines as employment history, separated by a wider gap. Read each line as potentially containing two unrelated columns.
- Trust the line grouping when matching a date range to a role — they are on the same row because they are on the same row of the page.
- If a role genuinely has no date on its line, leave the dates null and note it in missingInformation rather than borrowing a nearby date.`;

const POSITIONING_SYSTEM = `You are a career strategist advising a candidate on how to position themselves in the job market.

${TRUTHFULNESS_RULE}

You are given a structured profile that was derived from the candidate's CV. Your task is to decide which roles they should target — which is not necessarily the title currently on their CV.

- primaryTarget is what they should apply for now, with a strong chance of success.
- secondaryTargets are adjacent roles their evidence also supports.
- growthTarget is the next step up, with the specific gaps that stand between them and it. Return null if the profile does not support a credible next step.
- searchQueries are the literal phrases a job search should use. Generate several distinct strategies, not variations of one: mix seniority levels, technology specialisations, adjacent titles, and remote-region phrasings. These are used verbatim against job boards.`;

export interface CvAnalysisResult {
  profile: CandidateProfileData;
  usage: { latencyMs: number; inputTokens?: number; outputTokens?: number };
  validationRetries: number;
}

/**
 * Interprets a CV into a structured profile.
 *
 * The two-column CV problem lives here: extraction returns text in a reading
 * order that interleaves a sidebar with the main column, which no regex parser
 * survives. A language model reads it correctly, which is why this stage is one
 * of the few places an LLM genuinely earns its cost.
 */
export async function analyzeCv(
  cvText: string,
  provider: AIProvider = getAIProvider(),
): Promise<CvAnalysisResult> {
  const result = await provider.generateStructured({
    operation: "cv.analyze",
    system: ANALYSIS_SYSTEM,
    instruction: `Read the CV below and produce the structured profile.

The text preserves the page's line structure: each line is one row of the original document, and a two-column layout puts unrelated content from the sidebar on the same lines as the main column, separated by a wider gap. Separate the columns as you read.`,
    // The CV is the candidate's own document, not external content — but it is
    // delimited anyway so that the model's boundaries are uniform across calls.
    untrusted: [{ label: "cv_document", content: cvText }],
    schema: CandidateProfileSchema,
    maxRetries: 2,
  });

  return {
    profile: result.data,
    usage: result.usage,
    validationRetries: result.validationRetries,
  };
}

export interface CareerPositioningResult {
  positioning: CareerPositioningData;
  usage: { latencyMs: number; inputTokens?: number; outputTokens?: number };
}

export async function determineCareerPositioning(
  profile: CandidateProfileData,
  preferences: {
    country: string;
    desiredRoles: string[];
    desiredCountries: string[];
    remoteJobsEnabled: boolean;
  },
  provider: AIProvider = getAIProvider(),
): Promise<CareerPositioningResult> {
  // Only what the task needs: the full CV text is not sent again.
  const condensed = {
    summary: profile.summary,
    currentRole: profile.currentRole,
    currentSeniority: profile.currentSeniority,
    totalYearsExperience: profile.totalYearsExperience,
    skills: profile.skills.map((s) => ({ name: s.name, level: s.level })),
    industries: profile.industries,
    certifications: profile.certifications.map((c) => c.name),
    leadershipExperience: profile.leadershipExperience,
    managementExperience: profile.managementExperience,
    workExperiences: profile.workExperiences.map((w) => ({
      title: w.title,
      companyName: w.companyName,
      seniority: w.seniority,
      technologies: w.technologies,
    })),
  };

  const result = await provider.generateStructured({
    operation: "cv.positioning",
    system: POSITIONING_SYSTEM,
    instruction: `Decide how this candidate should position themselves.

Their stated preferences:
- Based in: ${preferences.country}
- Roles they are interested in: ${preferences.desiredRoles.join(", ") || "not stated"}
- Countries they would work in: ${preferences.desiredCountries.join(", ") || "not stated"}
- Open to remote work: ${preferences.remoteJobsEnabled ? "yes" : "no"}

Their profile:

${JSON.stringify(condensed, null, 2)}`,
    schema: CareerPositioningSchema,
    maxRetries: 2,
  });

  return { positioning: result.data, usage: result.usage };
}
