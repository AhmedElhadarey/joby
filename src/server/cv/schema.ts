import { z } from "zod";

/**
 * The contract the CV-analysis model must satisfy. Anything it returns that
 * does not fit this is rejected and retried — never coerced, because a
 * half-parsed profile silently corrupts every score downstream.
 */

export const SeniorityEnum = z.enum([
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

export const ClaimStatusEnum = z.enum(["KNOWN", "INFERRED", "UNKNOWN"]);

export const CvSkillSchema = z.object({
  name: z.string().min(1).max(80),
  level: z
    .enum(["PRIMARY", "SECONDARY"])
    .describe("PRIMARY when the CV shows substantial hands-on use"),
  yearsOfExperience: z
    .number()
    .min(0)
    .max(60)
    .nullable()
    .describe("Only when the CV states or clearly implies a duration"),
});

export const CvWorkExperienceSchema = z.object({
  companyName: z.string().min(1).max(200),
  title: z.string().min(1).max(200),
  seniority: SeniorityEnum,
  startDate: z.string().max(40).nullable(),
  endDate: z.string().max(40).nullable(),
  isCurrent: z.boolean(),
  location: z.string().max(200).nullable(),
  bullets: z
    .array(z.string().max(1000))
    .max(40)
    .describe("Verbatim from the CV. Do not rewrite, improve or invent."),
  technologies: z.array(z.string().max(80)).max(60),
});

export const CvEducationSchema = z.object({
  institution: z.string().min(1).max(200),
  degree: z.string().max(200).nullable(),
  fieldOfStudy: z.string().max(200).nullable(),
  startYear: z.number().int().min(1900).max(2100).nullable(),
  endYear: z.number().int().min(1900).max(2100).nullable(),
});

export const CvCertificationSchema = z.object({
  name: z.string().min(1).max(200),
  issuer: z.string().max(200).nullable(),
  year: z.number().int().min(1900).max(2100).nullable(),
});

export const CandidateProfileSchema = z.object({
  fullName: z
    .string()
    .max(200)
    .nullable()
    .describe(
      "The candidate's name as written in the document body. Never derive it from a filename.",
    ),
  nameClaimStatus: ClaimStatusEnum,

  summary: z
    .string()
    .min(20)
    .max(2000)
    .describe("A factual precis of what the CV shows. No promotional language."),

  totalYearsExperience: z.number().min(0).max(60).nullable(),
  currentSeniority: SeniorityEnum,
  currentRole: z.string().max(200).nullable(),

  suggestedRoles: z
    .array(z.string().max(120))
    .max(8)
    .describe(
      "Titles this candidate could credibly apply for now, based on evidence in the CV",
    ),

  locationCity: z.string().max(120).nullable(),
  locationCountry: z
    .string()
    .max(2)
    .nullable()
    .describe("ISO 3166-1 alpha-2, uppercase, or null if not stated"),

  skills: z.array(CvSkillSchema).max(120),
  languages: z
    .array(
      z.object({
        language: z.string().max(60),
        proficiency: z.string().max(60),
      }),
    )
    .max(12),
  industries: z.array(z.string().max(80)).max(25),

  workExperiences: z.array(CvWorkExperienceSchema).max(25),
  education: z.array(CvEducationSchema).max(15),
  certifications: z.array(CvCertificationSchema).max(30),

  projects: z
    .array(
      z.object({
        name: z.string().max(200),
        description: z.string().max(1000),
        skills: z.array(z.string().max(80)).max(30),
      }),
    )
    .max(20),

  leadershipExperience: z.boolean(),
  managementExperience: z.boolean(),

  achievements: z
    .array(z.string().max(500))
    .max(40)
    .describe("Only achievements stated in the CV. Never invent metrics."),

  strengths: z.array(z.string().max(300)).max(12),
  weaknesses: z
    .array(z.string().max(300))
    .max(12)
    .describe(
      "Gaps relative to the candidate's apparent target roles. Observations about the CV, not judgements about the person.",
    ),

  possibleATSKeywords: z
    .array(z.string().max(80))
    .max(150)
    .describe("Terms an ATS might screen for that this CV can honestly support"),

  missingInformation: z
    .array(z.string().max(300))
    .max(20)
    .describe(
      "Things a recruiter would expect that the CV does not say, so the app can ask the candidate rather than guess.",
    ),
});

export type CandidateProfileData = z.infer<typeof CandidateProfileSchema>;

/**
 * Career positioning. Kept separate from the profile because it is advice, not
 * fact — conflating the two is how an inference becomes a claim.
 */
export const CareerPositioningSchema = z.object({
  primaryTarget: z.object({
    title: z.string().max(120),
    rationale: z.string().max(800),
  }),
  secondaryTargets: z
    .array(
      z.object({
        title: z.string().max(120),
        rationale: z.string().max(800),
      }),
    )
    .max(4),
  growthTarget: z
    .object({
      title: z.string().max(120),
      rationale: z.string().max(800),
      gapsToClose: z.array(z.string().max(300)).max(10),
    })
    .nullable(),
  /** Search phrasings derived from the profile, used by the query generator. */
  searchQueries: z.array(z.string().max(160)).min(3).max(15),
  marketablePositioning: z.string().max(1000),
});

export type CareerPositioningData = z.infer<typeof CareerPositioningSchema>;
