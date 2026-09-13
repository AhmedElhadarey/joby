/**
 * The shapes the matching engine operates on.
 *
 * Deliberately decoupled from Drizzle row types: the scorer, the eligibility
 * engine and the hard-requirement evaluator are pure functions over these, so
 * every rule can be tested without a database, a network call or a fixture
 * file. The repository layer maps rows onto these.
 */

export type Seniority =
  | "INTERN"
  | "JUNIOR"
  | "MID"
  | "SENIOR"
  | "STAFF"
  | "PRINCIPAL"
  | "LEAD"
  | "MANAGER"
  | "DIRECTOR"
  | "UNKNOWN";

export type RemoteType = "ONSITE" | "HYBRID" | "REMOTE";

export type RemoteScope =
  | "REMOTE_GLOBAL"
  | "REMOTE_EMEA"
  | "REMOTE_EU_ONLY"
  | "REMOTE_US_ONLY"
  | "REMOTE_SPECIFIC_COUNTRIES"
  | "REMOTE_UNKNOWN";

export type EmploymentType =
  | "FULL_TIME"
  | "PART_TIME"
  | "CONTRACT"
  | "FREELANCE"
  | "INTERNSHIP"
  | "UNKNOWN";

export type Eligibility = "ELIGIBLE" | "UNCLEAR" | "INELIGIBLE";

export type InterviewProbability = "VERY_HIGH" | "HIGH" | "MEDIUM" | "LOW";

export type HardRequirementKind =
  | "CITIZENSHIP"
  | "SECURITY_CLEARANCE"
  | "LOCATION"
  | "WORK_AUTHORIZATION"
  | "LANGUAGE"
  | "YEARS_OF_EXPERIENCE"
  | "DEGREE"
  | "OTHER";

export interface CandidateSkillView {
  /** Lowercased canonical form. The join key against opportunity skills. */
  normalized: string;
  display: string;
  level: "PRIMARY" | "SECONDARY";
  yearsOfExperience?: number | null;
}

export interface CandidateView {
  country: string;
  city?: string | null;
  seniority: Seniority;
  totalYearsExperience: number | null;
  currentRole: string | null;
  /** Every title the candidate has held, for title-similarity scoring. */
  pastTitles: string[];
  skills: CandidateSkillView[];
  industries: string[];
  languages: Array<{ language: string; proficiency: string }>;
  leadershipExperience: boolean;
  managementExperience: boolean;
  summary: string;
}

export interface PreferencesView {
  country: string;
  willingToRelocate: boolean;
  desiredCountries: string[];
  desiredRoles: string[];
  localJobsEnabled: boolean;
  remoteJobsEnabled: boolean;
  hybridJobsEnabled: boolean;
  requiresVisaSponsorship: boolean;
  employmentTypes: EmploymentType[];
  minSalary: number | null;
  salaryCurrency: string;
  industriesOfInterest: string[];
  industriesToAvoid: string[];
  companiesToAvoid: string[];
  displayThreshold: number;
}

export interface RequirementView {
  /** Verbatim from the posting, so the UI quotes rather than paraphrases. */
  text: string;
  kind: HardRequirementKind;
  isHard: boolean;
  parameters: Record<string, unknown>;
}

export interface OpportunityView {
  id: string;
  /** Digest of the normalized posting. Keys the analysis cache. */
  contentHash: string;
  companyName: string;
  title: string;
  normalizedTitle: string;
  description: string;

  country: string | null;
  city: string | null;

  remoteType: RemoteType;
  remoteScope: RemoteScope;
  remoteCountries: string[];

  employmentType: EmploymentType;
  seniority: Seniority;
  minimumYearsExperience: number | null;

  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  /** Pay is quoted per this. Null when the source did not say. */
  salaryPeriod: "YEAR" | "MONTH" | "WEEK" | "DAY" | "HOUR" | null;

  visaSponsorship: boolean | null;

  requiredSkills: string[];
  preferredSkills: string[];
  requirements: RequirementView[];
  industries: string[];
}

/** Ordinal rank used for seniority distance. UNKNOWN has no rank. */
export const SENIORITY_RANK: Record<Exclude<Seniority, "UNKNOWN">, number> = {
  INTERN: 0,
  JUNIOR: 1,
  MID: 2,
  SENIOR: 3,
  LEAD: 4,
  STAFF: 4,
  MANAGER: 5,
  PRINCIPAL: 5,
  DIRECTOR: 6,
};

export function seniorityRank(seniority: Seniority): number | null {
  if (seniority === "UNKNOWN") return null;
  return SENIORITY_RANK[seniority];
}
