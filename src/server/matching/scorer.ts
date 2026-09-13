import {
  DEFAULT_DISPLAY_THRESHOLD,
  recommendationFor,
  SCORING_WEIGHTS,
  type Recommendation,
  type ScoreComponent,
} from "@/config/scoring";
import {
  seniorityRank,
  type CandidateView,
  type Eligibility,
  type InterviewProbability,
  type OpportunityView,
  type PreferencesView,
} from "@/server/domain/types";

import { evaluateEligibility, type EligibilityResult } from "./eligibility";
import {
  evaluateHardRequirements,
  type HardRequirementResult,
} from "./hard-requirements";
import { displaySkill, expandTitle, meaningfulTitleTokens } from "./skills";

export type ComponentScores = Record<ScoreComponent, number>;

export interface MatchScore {
  overallScore: number;
  components: ComponentScores;
  recommendation: Recommendation;
  eligibility: Eligibility;
  eligibilityReason: string;
  requiresRelocation: boolean;
  excludedByHardRequirement: boolean;
  interviewProbability: InterviewProbability;
  interviewProbabilityReason: string;

  /** Facts, derived deterministically. The LLM explains them; it does not find them. */
  strongMatches: string[];
  partialMatches: string[];
  missingRequirements: string[];
  criticalMissingRequirements: string[];
  concerns: string[];

  hardRequirements: HardRequirementResult;
  eligibilityDetail: EligibilityResult;
}

/**
 * The deterministic core of matching.
 *
 * Every number here is reproducible and testable. The LLM's job is to explain
 * this result in prose and to make the semantic judgements code cannot — not to
 * produce the score itself, which would make ranking unauditable and unstable
 * between runs.
 */
export function scoreOpportunity(
  opportunity: OpportunityView,
  candidate: CandidateView,
  preferences: PreferencesView,
): MatchScore {
  const eligibility = evaluateEligibility(opportunity, candidate, preferences);
  const hard = evaluateHardRequirements(opportunity, candidate, preferences);

  const skills = scoreSkills(opportunity, candidate);
  const experience = scoreExperience(opportunity, candidate);
  const seniority = scoreSeniority(opportunity, candidate);
  const domain = scoreDomain(opportunity, candidate, preferences);
  const leadership = scoreLeadership(opportunity, candidate);
  const careerGrowth = scoreCareerGrowth(opportunity, candidate);

  const components: ComponentScores = {
    skills: skills.score,
    experience: experience.score,
    seniority: seniority.score,
    domain: domain.score,
    leadership: leadership.score,
    location: eligibility.score,
    careerGrowth: careerGrowth.score,
  };

  const weighted = (Object.keys(SCORING_WEIGHTS) as ScoreComponent[]).reduce(
    (total, key) => total + (components[key] * SCORING_WEIGHTS[key]) / 100,
    0,
  );

  const afterPenalty = Math.max(0, weighted - hard.penalty);

  /**
   * A role the candidate cannot legally hold is not a high score with a caveat.
   * The spec is explicit that ranking must combine hard rules with judgement:
   * this is the hard rule winning.
   */
  /**
   * A posting with nothing in common with the candidate is a different job,
   * not a stretch.
   *
   * Every component has a generous value for *absence* of evidence — unknown
   * skills score 50, an unknown industry 50, a senior-sounding title 80 — and
   * seven of those sum to about 65, which reads as "stretch". On the fixture
   * corpus, where every posting was a QA role, that never showed. On a real
   * feed, where most postings are about someone else entirely, it put a Chief
   * Steward and a Driver in front of a QA engineer. So relevance is a gate
   * rather than another component: with no skill overlap and no meaningful
   * title overlap, there is no evidence of fit to weigh.
   */
  const relevance = relevanceStrength(opportunity, candidate, preferences, skills);
  const relevant = relevance > 0;

  /**
   * Relevance scales the whole score rather than only gating it.
   *
   * Six of the seven components answer "is this a good job for someone like
   * you?" — a senior title, room to grow, leadership on offer — and answer it
   * generously for a job that has nothing to do with you. On a real feed that
   * put Stripe account executives at 68 against a QA engineer. Weighing that
   * evidence by how much the posting looks like the candidate's work is what
   * separates "a worse fit" from "not your field".
   */
  const overallScore =
    hard.excluded || eligibility.eligibility === "INELIGIBLE"
      ? Math.min(afterPenalty, 25)
      : relevant
        ? round(afterPenalty * relevance)
        : Math.min(round(afterPenalty), IRRELEVANT_SCORE_CAP);

  const concerns: string[] = [];
  if (eligibility.eligibility !== "ELIGIBLE") {
    concerns.push(eligibility.reason);
  }
  if (eligibility.requiresRelocation) {
    concerns.push(
      `This role would require relocating to ${opportunity.country ?? "another country"}.`,
    );
  }
  if (!relevant) {
    concerns.push(
      "This role has no overlap with your skills or job titles — it is a different kind of job, not a stretch.",
    );
  }
  concerns.push(...seniority.concerns, ...experience.concerns);
  if (belowSalaryFloor(opportunity, preferences)) {
    concerns.push(
      `The advertised range tops out below your stated minimum of ${preferences.minSalary?.toLocaleString()} ${preferences.salaryCurrency}.`,
    );
  }

  const missingRequirements = [...hard.missing, ...skills.missing];

  return {
    overallScore: round(overallScore),
    components,
    recommendation: recommendationFor(overallScore),
    eligibility: eligibility.eligibility,
    eligibilityReason: eligibility.reason,
    requiresRelocation: eligibility.requiresRelocation,
    excludedByHardRequirement: hard.excluded,
    ...(relevant
      ? estimateInterviewProbability(overallScore, eligibility, hard, skills)
      : {
          interviewProbability: "LOW" as const,
          interviewProbabilityReason:
            "Nothing in this posting matches your experience.",
        }),
    strongMatches: skills.strong,
    partialMatches: skills.partial,
    missingRequirements,
    criticalMissingRequirements: hard.criticalMissing,
    concerns,
    hardRequirements: hard,
    eligibilityDetail: eligibility,
  };
}

/**
 * Far enough below the SKIP band that raising the display threshold, or
 * lowering it, cannot let an unrelated job back onto the feed.
 */
const IRRELEVANT_SCORE_CAP = 40;

/**
 * Is there any evidence this posting is about the candidate's kind of work?
 *
 * Deliberately generous — one shared skill, or one meaningful word shared with
 * a role they have held or want, is enough. It only has to separate "worse
 * fit" from "not the same profession".
 */
function relevanceStrength(
  opportunity: OpportunityView,
  candidate: CandidateView,
  preferences: PreferencesView,
  skills: SkillsScore,
): number {
  const posting = meaningfulTitleTokens(opportunity.title);

  const candidateTitles = [
    candidate.currentRole,
    ...candidate.pastTitles,
    ...preferences.desiredRoles,
  ].filter((t): t is string => Boolean(t));

  const titleOverlap = candidateTitles.some((title) =>
    [...meaningfulTitleTokens(title)].some((token) => posting.has(token)),
  );

  // A skill the candidate holds, named in the title — "Salesforce Consultant"
  // for someone whose CV is Salesforce work. As strong a signal as a role name.
  const skillInTitle = candidate.skills.some((skill) =>
    skill.normalized.split(/\s+/).every((word) => posting.has(word)),
  );

  // The title says this is the candidate's kind of work. Nothing to discount:
  // a thin description is uninformative, not irrelevant.
  if (titleOverlap || skillInTitle) return 1;

  const matched = skills.strong.length + skills.partial.length;
  if (matched === 0) return 0;

  // Shared skills but a title from another profession. One overlapping tool is
  // thin evidence; several suggest the work really does transfer.
  return Math.min(1, 0.45 + matched * 0.11);
}

/* -------------------------------------------------------------------------- */
/* Components                                                                 */
/* -------------------------------------------------------------------------- */

interface SkillsScore {
  score: number;
  strong: string[];
  partial: string[];
  missing: string[];
  requiredCoverage: number;
}

function scoreSkills(
  opportunity: OpportunityView,
  candidate: CandidateView,
): SkillsScore {
  const held = new Map(candidate.skills.map((s) => [s.normalized, s]));

  const required = opportunity.requiredSkills;
  const preferred = opportunity.preferredSkills;

  const strong: string[] = [];
  const partial: string[] = [];
  const missing: string[] = [];

  let requiredHits = 0;
  for (const skill of required) {
    const match = held.get(skill);
    if (!match) {
      missing.push(displaySkill(skill));
      continue;
    }
    requiredHits++;
    if (match.level === "PRIMARY") strong.push(match.display);
    else partial.push(match.display);
  }

  let preferredHits = 0;
  for (const skill of preferred) {
    const match = held.get(skill);
    if (match) {
      preferredHits++;
      partial.push(match.display);
    }
  }

  // A posting that lists no skills tells us nothing; treat it as neutral rather
  // than as a perfect or a failing match.
  if (required.length === 0 && preferred.length === 0) {
    return { score: 50, strong, partial, missing, requiredCoverage: 0 };
  }

  const requiredCoverage =
    required.length > 0 ? requiredHits / required.length : 1;
  const preferredCoverage =
    preferred.length > 0 ? preferredHits / preferred.length : 0;

  // Required skills dominate; preferred ones can only top the score up.
  const rawScore =
    required.length > 0
      ? requiredCoverage * 85 + preferredCoverage * 15
      : preferredCoverage * 100;

  /**
   * Coverage alone rewards vague postings: matching 2 of 2 stated requirements
   * would beat matching 7 of 11, even though the second is far better evidence.
   * Scale toward the full score as the number of *matched* requirements grows,
   * so a detailed posting the candidate largely meets outranks a thin one.
   */
  const matched = requiredHits + preferredHits;
  // A live feed made the old curve's floor visible: one incidental hit — "SQL"
  // in a fraud-investigator posting — reached 0.625 and scored the same as a
  // QA role with six matched skills. One match is weak evidence and the curve
  // now says so, reaching full confidence at eight.
  const confidence = Math.min(1, 0.25 + matched * 0.095);
  const score = rawScore * confidence;

  return {
    score: round(score),
    strong: unique(strong),
    partial: unique(partial),
    missing: unique(missing),
    requiredCoverage,
  };
}

function scoreExperience(
  opportunity: OpportunityView,
  candidate: CandidateView,
): { score: number; concerns: string[] } {
  const concerns: string[] = [];
  const required = opportunity.minimumYearsExperience;
  const held = candidate.totalYearsExperience;

  if (required == null || held == null) {
    const titleScore = titleSimilarity(opportunity, candidate);
    return { score: round(50 + titleScore * 50), concerns };
  }

  let score: number;
  if (held >= required) {
    // Comfortably over is good; wildly over suggests the role is a step down,
    // which careerGrowth penalises rather than this component.
    score = Math.min(100, 80 + (held - required) * 4);
  } else {
    const shortfall = required - held;
    score = Math.max(0, 80 - shortfall * 20);
    concerns.push(
      `The posting asks for ${required} years; your CV evidences about ${held}.`,
    );
  }

  const titleScore = titleSimilarity(opportunity, candidate);
  return { score: round(score * 0.7 + titleScore * 100 * 0.3), concerns };
}

function scoreSeniority(
  opportunity: OpportunityView,
  candidate: CandidateView,
): { score: number; concerns: string[] } {
  const concerns: string[] = [];
  const jobRank = seniorityRank(opportunity.seniority);
  const candidateRank = seniorityRank(candidate.seniority);

  if (jobRank == null || candidateRank == null) {
    return { score: 60, concerns };
  }

  const distance = jobRank - candidateRank;

  if (distance === 0) return { score: 100, concerns };
  if (distance === 1) return { score: 80, concerns };
  if (distance >= 2) {
    concerns.push(
      "This role sits well above your current level; expect a demanding bar.",
    );
    return { score: 45, concerns };
  }
  if (distance === -1) {
    concerns.push("This role is a step below your current level.");
    return { score: 55, concerns };
  }
  concerns.push(
    "This role is significantly more junior than your current level.",
  );
  return { score: 20, concerns };
}

function scoreDomain(
  opportunity: OpportunityView,
  candidate: CandidateView,
  preferences: PreferencesView,
): { score: number } {
  // Rejecting a role "because of the company" records it here; without this
  // check that feedback was collected and then ignored.
  if (
    preferences.companiesToAvoid
      .map(lower)
      .includes(lower(opportunity.companyName))
  ) {
    return { score: 0 };
  }

  const avoid = preferences.industriesToAvoid.map(lower);
  const jobIndustries = opportunity.industries.map(lower);

  if (jobIndustries.some((i) => avoid.includes(i))) {
    return { score: 0 };
  }
  if (jobIndustries.length === 0) return { score: 50 };

  const candidateIndustries = candidate.industries.map(lower);
  const interests = preferences.industriesOfInterest.map(lower);

  const overlap = jobIndustries.filter(
    (i) => candidateIndustries.includes(i) || interests.includes(i),
  ).length;

  if (overlap === 0) return { score: 35 };
  return { score: round(Math.min(100, 60 + overlap * 20)) };
}

function scoreLeadership(
  opportunity: OpportunityView,
  candidate: CandidateView,
): { score: number } {
  const wantsLeadership = /\b(lead|leading|mentor|manage|managing|head of|principal|staff)\b/i.test(
    `${opportunity.title} ${opportunity.description}`,
  );

  if (!wantsLeadership) {
    // Not asked for. Neither a strength nor a gap.
    return { score: candidate.leadershipExperience ? 70 : 60 };
  }
  if (candidate.managementExperience) return { score: 100 };
  if (candidate.leadershipExperience) return { score: 80 };
  return { score: 30 };
}

function scoreCareerGrowth(
  opportunity: OpportunityView,
  candidate: CandidateView,
): { score: number } {
  const jobRank = seniorityRank(opportunity.seniority);
  const candidateRank = seniorityRank(candidate.seniority);

  if (jobRank == null || candidateRank == null) return { score: 55 };

  const distance = jobRank - candidateRank;
  // A modest step up is the best outcome for the candidate, which is not the
  // same as the best technical fit — this is why it is a separate component.
  if (distance === 1) return { score: 100 };
  if (distance === 0) return { score: 70 };
  if (distance === 2) return { score: 65 };
  if (distance > 2) return { score: 40 };
  return { score: 20 };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function titleSimilarity(
  opportunity: OpportunityView,
  candidate: CandidateView,
): number {
  const jobTokens = new Set(tokenizeTitle(expandTitle(opportunity.title)));
  if (jobTokens.size === 0) return 0;

  let best = 0;
  const titles = [candidate.currentRole, ...candidate.pastTitles].filter(
    (t): t is string => Boolean(t),
  );

  for (const title of titles) {
    const tokens = tokenizeTitle(expandTitle(title));
    if (tokens.length === 0) continue;
    const hits = tokens.filter((t) => jobTokens.has(t)).length;
    // Symmetric: a two-word job title fully covered by a longer candidate title
    // is a strong signal, and so is the reverse.
    best = Math.max(best, hits / Math.min(jobTokens.size, tokens.length));
  }
  return Math.min(1, best);
}

const TITLE_NOISE = new Set([
  "senior", "sr", "junior", "jr", "lead", "staff", "principal", "i", "ii",
  "iii", "the", "of", "and", "a", "an", "engineer", "developer", "specialist",
]);

function tokenizeTitle(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9+#./\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !TITLE_NOISE.has(t));
}

function belowSalaryFloor(
  opportunity: OpportunityView,
  preferences: PreferencesView,
): boolean {
  if (preferences.minSalary == null || opportunity.salaryMax == null) {
    return false;
  }
  // Only comparable within a currency; converting rates we do not have would
  // be worse than staying quiet.
  if (
    opportunity.salaryCurrency &&
    opportunity.salaryCurrency !== preferences.salaryCurrency
  ) {
    return false;
  }
  // And only within a period. A stated minimum is a yearly figure, so an
  // hourly rate of 32.46 is not "below your minimum of 45,000" — it is a
  // different unit, and saying otherwise would flag every hourly role.
  if (opportunity.salaryPeriod !== null && opportunity.salaryPeriod !== "YEAR") {
    return false;
  }
  return opportunity.salaryMax < preferences.minSalary;
}

function estimateInterviewProbability(
  overallScore: number,
  eligibility: EligibilityResult,
  hard: HardRequirementResult,
  skills: SkillsScore,
): {
  interviewProbability: InterviewProbability;
  interviewProbabilityReason: string;
} {
  if (hard.excluded || eligibility.eligibility === "INELIGIBLE") {
    return {
      interviewProbability: "LOW",
      interviewProbabilityReason:
        "A stated requirement rules this out regardless of how well the rest fits.",
    };
  }

  if (overallScore >= 85 && skills.requiredCoverage >= 0.8) {
    return {
      interviewProbability: "VERY_HIGH",
      interviewProbabilityReason: `You meet ${Math.round(skills.requiredCoverage * 100)}% of the stated requirements and are clearly eligible.`,
    };
  }
  if (overallScore >= 75 && skills.requiredCoverage >= 0.6) {
    return {
      interviewProbability: "HIGH",
      interviewProbabilityReason: `You cover most of the stated requirements (${Math.round(skills.requiredCoverage * 100)}%).`,
    };
  }
  if (overallScore >= DEFAULT_DISPLAY_THRESHOLD) {
    return {
      interviewProbability: "MEDIUM",
      interviewProbabilityReason:
        "A credible application, but there are gaps a stronger candidate may not have.",
    };
  }
  return {
    interviewProbability: "LOW",
    interviewProbabilityReason:
      "Too many of the stated requirements are unmet to expect a callback.",
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function lower(value: string): string {
  return value.toLowerCase();
}

