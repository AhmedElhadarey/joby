import type {
  CandidateView,
  OpportunityView,
  PreferencesView,
} from "@/server/domain/types";
import { normalizeSkill } from "@/server/matching/skills";

/**
 * Builders for the matching engine's inputs.
 *
 * Each takes an override object so a test states only what it is actually
 * about. A test asserting remote eligibility should not have to invent a
 * salary.
 */

export function aCandidate(
  overrides: Partial<CandidateView> = {},
): CandidateView {
  return {
    country: "EG",
    city: "Cairo",
    seniority: "SENIOR",
    totalYearsExperience: 7,
    currentRole: "Senior Quality Assurance Engineer",
    pastTitles: ["Quality Control Engineer", "Test Engineer"],
    skills: [
      skill("Playwright", "PRIMARY", 3),
      skill("Selenium", "PRIMARY", 5),
      skill("Salesforce", "PRIMARY", 3),
      skill("API Testing", "PRIMARY"),
      skill("Postman", "PRIMARY"),
      skill("Jira", "PRIMARY"),
      skill("TypeScript", "SECONDARY"),
      skill("JavaScript", "SECONDARY"),
      skill("Java", "SECONDARY"),
      skill("SQL", "SECONDARY"),
      skill("Cypress", "SECONDARY"),
      skill("JMeter", "SECONDARY"),
    ],
    industries: ["software", "saas"],
    languages: [
      { language: "english", proficiency: "fluent" },
      { language: "arabic", proficiency: "native" },
    ],
    leadershipExperience: true,
    managementExperience: false,
    summary: "Senior QA engineer with test automation and Salesforce experience.",
    ...overrides,
  };
}

export function skill(
  display: string,
  level: "PRIMARY" | "SECONDARY" = "SECONDARY",
  years?: number,
): CandidateView["skills"][number] {
  return {
    normalized: normalizeSkill(display),
    display,
    level,
    yearsOfExperience: years ?? null,
  };
}

export function preferences(
  overrides: Partial<PreferencesView> = {},
): PreferencesView {
  return {
    country: "EG",
    willingToRelocate: true,
    desiredCountries: ["AE", "SA", "QA"],
    desiredRoles: ["Senior QA Engineer", "SDET"],
    localJobsEnabled: true,
    remoteJobsEnabled: true,
    hybridJobsEnabled: true,
    requiresVisaSponsorship: true,
    employmentTypes: ["FULL_TIME"],
    minSalary: null,
    salaryCurrency: "USD",
    industriesOfInterest: [],
    industriesToAvoid: [],
    companiesToAvoid: [],
    displayThreshold: 60,
    ...overrides,
  };
}

export function anOpportunity(
  overrides: Partial<OpportunityView> = {},
): OpportunityView {
  return {
    id: "opp-1",
    contentHash: "test-content-hash",
    companyName: "Northwind Software",
    title: "Senior QA Automation Engineer",
    normalizedTitle: "qa automation",
    description: "A QA role.",
    country: null,
    city: null,
    remoteType: "REMOTE",
    remoteScope: "REMOTE_GLOBAL",
    remoteCountries: [],
    employmentType: "FULL_TIME",
    seniority: "SENIOR",
    minimumYearsExperience: 5,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    visaSponsorship: null,
    requiredSkills: ["playwright", "api testing", "jira"],
    preferredSkills: ["ci/cd"],
    requirements: [],
    industries: [],
    ...overrides,
  };
}
