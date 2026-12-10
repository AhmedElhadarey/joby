import { countryCodeFromText } from "@/config/geography";
import type {
  CandidateView,
  HardRequirementKind,
  OpportunityView,
  PreferencesView,
  RequirementView,
} from "@/server/domain/types";

import { isKnownSkill, normalizeSkill } from "./skills";

export interface RequirementVerdict {
  requirement: RequirementView;
  /** null when the CV simply does not say. Absence of evidence, not failure. */
  met: boolean | null;
  /** True when failing this makes an application futile, not merely weaker. */
  disqualifying: boolean;
  explanation: string;
}

export interface HardRequirementResult {
  verdicts: RequirementVerdict[];
  /** Any disqualifying requirement demonstrably unmet. */
  excluded: boolean;
  /** Points deducted from the overall score, before banding. 0-100. */
  penalty: number;
  criticalMissing: string[];
  missing: string[];
}

/**
 * Requirements a candidate cannot compensate for with a stronger CV. Failing
 * one of these means the application will not proceed regardless of fit, so
 * they are evaluated before scoring and can exclude an Opportunity outright.
 */
const DISQUALIFYING_KINDS = new Set<HardRequirementKind>([
  "CITIZENSHIP",
  "SECURITY_CLEARANCE",
  "LOCATION",
  "WORK_AUTHORIZATION",
]);

/** Deducted when a non-disqualifying hard requirement is unmet. */
const PENALTY_BY_KIND: Record<HardRequirementKind, number> = {
  CITIZENSHIP: 0,
  SECURITY_CLEARANCE: 0,
  LOCATION: 0,
  WORK_AUTHORIZATION: 0,
  LANGUAGE: 25,
  YEARS_OF_EXPERIENCE: 20,
  DEGREE: 8,
  OTHER: 5,
};

export function evaluateHardRequirements(
  opportunity: OpportunityView,
  candidate: CandidateView,
  preferences: PreferencesView,
): HardRequirementResult {
  const verdicts: RequirementVerdict[] = [];
  let penalty = 0;
  let excluded = false;
  const criticalMissing: string[] = [];
  const missing: string[] = [];

  for (const requirement of opportunity.requirements) {
    if (!requirement.isHard) continue;

    const verdict = evaluateOne(requirement, candidate, preferences);
    verdicts.push(verdict);

    if (verdict.met === true) continue;

    if (verdict.met === false) {
      if (verdict.disqualifying) {
        excluded = true;
        criticalMissing.push(requirement.text);
      } else {
        penalty += PENALTY_BY_KIND[requirement.kind];
        missing.push(requirement.text);
      }
      continue;
    }

    // Unknown: the CV does not say. Nudge, do not punish — and surface it, so
    // the user can confirm rather than the system guessing.
    penalty += 3;
    missing.push(requirement.text);
  }

  return {
    verdicts,
    excluded,
    penalty: Math.min(penalty, 100),
    criticalMissing,
    missing,
  };
}

function evaluateOne(
  requirement: RequirementView,
  candidate: CandidateView,
  preferences: PreferencesView,
): RequirementVerdict {
  const disqualifying = DISQUALIFYING_KINDS.has(requirement.kind);
  const candidateCountry = (candidate.country || preferences.country || "")
    .toUpperCase();

  switch (requirement.kind) {
    case "CITIZENSHIP": {
      const required = String(requirement.parameters.country ?? "").toUpperCase();
      if (!required) return unknown(requirement, disqualifying, "The posting requires a specific citizenship but does not name the country.");
      // Nationality is not on a CV. Location is the only signal available, and
      // it is a weak proxy — so this is reported, never silently assumed met.
      const met = candidateCountry === required;
      return {
        requirement,
        met,
        disqualifying,
        explanation: met
          ? `You are based in ${required}, which is consistent with the citizenship requirement — confirm you hold it.`
          : `This role requires ${required} citizenship. You are based in ${candidateCountry}.`,
      };
    }

    case "SECURITY_CLEARANCE":
      return {
        requirement,
        met: false,
        disqualifying,
        explanation:
          "This role requires an existing security clearance, which your CV does not evidence. Clearances cannot be obtained by the candidate alone.",
      };

    case "LOCATION": {
      const required = String(requirement.parameters.country ?? "").toUpperCase();
      if (!required) return unknown(requirement, disqualifying, "The posting requires a specific location but does not name it.");
      if (candidateCountry === required) {
        return {
          requirement,
          met: true,
          disqualifying,
          explanation: `You are already in ${required}.`,
        };
      }
      const canRelocate =
        preferences.willingToRelocate &&
        preferences.desiredCountries.map((c) => c.toUpperCase()).includes(required);
      return {
        requirement,
        met: canRelocate,
        disqualifying,
        explanation: canRelocate
          ? `This role requires being in ${required}, which is one of your target countries.`
          : `This role requires being located in ${required}. You are in ${candidateCountry}.`,
      };
    }

    case "WORK_AUTHORIZATION": {
      const required = String(requirement.parameters.country ?? "").toUpperCase();

      /**
       * "We do not sponsor visas" names no country. That is a statement about
       * sponsorship, not about where the candidate lives, and it only rules
       * out someone who actually needs sponsorship. Requiring a country match
       * here excluded every candidate — including one who needs none — from
       * roles that merely said they do not sponsor.
       */
      if (!required) {
        const met = !preferences.requiresVisaSponsorship;
        return {
          requirement,
          met,
          disqualifying,
          explanation: met
            ? "This role does not sponsor visas, but you do not need sponsorship."
            : "This role does not sponsor visas, and you need sponsorship.",
        };
      }

      const met =
        !preferences.requiresVisaSponsorship && candidateCountry === required;
      return {
        requirement,
        met,
        disqualifying,
        explanation: met
          ? `You are authorised to work in ${required}.`
          : `This role requires existing work authorisation in ${required} without sponsorship.`,
      };
    }

    case "LANGUAGE": {
      const language = String(requirement.parameters.language ?? "").toLowerCase();
      const needsNative = requirement.parameters.native === true;
      if (!language) return unknown(requirement, disqualifying, "A language requirement was detected but the language could not be identified.");

      const held = candidate.languages.find(
        (l) => l.language.toLowerCase() === language,
      );
      if (!held) {
        return {
          requirement,
          met: false,
          disqualifying,
          explanation: `This role requires ${capitalize(language)}, which your CV does not list.`,
        };
      }
      const proficiency = held.proficiency.toLowerCase();
      const isNative = /native|mother ?tongue|bilingual/.test(proficiency);
      const met = needsNative ? isNative : true;
      return {
        requirement,
        met,
        disqualifying,
        explanation: met
          ? `Your CV lists ${capitalize(language)} at ${held.proficiency}.`
          : `This role requires native-level ${capitalize(language)}; your CV lists ${held.proficiency}.`,
      };
    }

    case "YEARS_OF_EXPERIENCE": {
      const years = Number(requirement.parameters.years ?? 0);
      const skillRaw = requirement.parameters.skill;
      if (!years) return unknown(requirement, disqualifying, "An experience requirement was detected but the number of years could not be read.");

      // "5+ years of experience in software quality assurance" names a field,
      // not a technology. Treating it as a missing skill would penalise a
      // candidate who has exactly that experience.
      if (
        typeof skillRaw === "string" &&
        skillRaw.length > 0 &&
        isKnownSkill(skillRaw)
      ) {
        const skill = normalizeSkill(skillRaw);
        const held = candidate.skills.find((s) => s.normalized === skill);
        if (!held) {
          return {
            requirement,
            met: false,
            disqualifying,
            explanation: `This role requires ${years}+ years of ${skillRaw}, which does not appear on your CV at all.`,
          };
        }
        if (held.yearsOfExperience == null) {
          return unknown(
            requirement,
            disqualifying,
            `Your CV lists ${held.display} but does not say for how long; this role asks for ${years}+ years.`,
          );
        }
        const met = held.yearsOfExperience >= years;
        return {
          requirement,
          met,
          disqualifying,
          explanation: met
            ? `You have roughly ${held.yearsOfExperience} years of ${held.display}, meeting the ${years}-year requirement.`
            : `This role asks for ${years}+ years of ${held.display}; your CV evidences about ${held.yearsOfExperience}.`,
        };
      }

      if (candidate.totalYearsExperience == null) {
        return unknown(requirement, disqualifying, `This role asks for ${years}+ years of experience; your CV does not make the total clear.`);
      }
      const met = candidate.totalYearsExperience >= years;
      return {
        requirement,
        met,
        disqualifying,
        explanation: met
          ? `Your ${candidate.totalYearsExperience} years of experience meets the ${years}-year requirement.`
          : `This role asks for ${years}+ years of experience; your CV evidences about ${candidate.totalYearsExperience}.`,
      };
    }

    case "DEGREE":
    case "OTHER":
    default:
      return unknown(
        requirement,
        disqualifying,
        "This requirement could not be checked automatically against your CV.",
      );
  }
}

function unknown(
  requirement: RequirementView,
  disqualifying: boolean,
  explanation: string,
): RequirementVerdict {
  return { requirement, met: null, disqualifying, explanation };
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/* -------------------------------------------------------------------------- */
/* Detection                                                                  */
/* -------------------------------------------------------------------------- */

interface DetectionRule {
  kind: HardRequirementKind;
  pattern: RegExp;
  build: (match: RegExpMatchArray) => Record<string, unknown>;
}

const DETECTION_RULES: DetectionRule[] = [
  {
    kind: "CITIZENSHIP",
    pattern:
      /\b(?:must (?:be|hold)|requires?)\s+(?:an?\s+)?([A-Za-z. ]{2,30}?)\s+citizens(?:hip)?\b/i,
    build: (m) => ({ country: countryCodeFromText(m[1]) ?? m[1].trim() }),
  },
  {
    kind: "CITIZENSHIP",
    pattern: /\b([A-Za-z. ]{2,30}?)\s+citizenship (?:is )?required\b/i,
    build: (m) => ({ country: countryCodeFromText(m[1]) ?? m[1].trim() }),
  },
  {
    kind: "SECURITY_CLEARANCE",
    pattern:
      /\b(?:active\s+)?(?:security\s+clearance|ts\/sci|top secret|public trust)\b[^.]{0,40}\b(?:required|must)\b|\b(?:must (?:have|hold)|requires?)\b[^.]{0,30}\b(?:security clearance|ts\/sci)\b/i,
    build: () => ({}),
  },
  {
    kind: "LOCATION",
    pattern:
      /\bmust (?:be|reside|live|be located|be based)\s+(?:in|within)\s+(?:the\s+)?([A-Za-z. ]{2,40})/i,
    build: (m) => ({ country: countryCodeFromText(m[1]) ?? m[1].trim() }),
  },
  {
    kind: "WORK_AUTHORIZATION",
    pattern:
      /\b(?:must be |are )?(?:legally\s+)?authoriz(?:ed|ation) to work in (?:the\s+)?([A-Za-z. ]{2,40}?)\b[^.]{0,60}\bwithout (?:visa )?sponsorship\b/i,
    build: (m) => ({ country: countryCodeFromText(m[1]) ?? m[1].trim() }),
  },
  {
    kind: "WORK_AUTHORIZATION",
    pattern: /\bwe (?:are|do) not (?:currently )?(?:offer|provide|sponsor)\b[^.]{0,40}\b(?:sponsorship|visas?)\b/i,
    build: () => ({}),
  },
  {
    kind: "LANGUAGE",
    pattern:
      /\b(?:must (?:speak|be)|requires?)\b[^.]{0,20}\b(native|fluent|business[- ]level)\s+([A-Z][a-z]{2,15})\b/i,
    build: (m) => ({
      language: m[2].toLowerCase(),
      native: /native/i.test(m[1]),
    }),
  },
  {
    kind: "LANGUAGE",
    pattern: /\b(native|fluent)\s+([A-Z][a-z]{2,15})\s+(?:speaker\s+)?(?:is\s+)?required\b/i,
    build: (m) => ({
      language: m[2].toLowerCase(),
      native: /native/i.test(m[1]),
    }),
  },
  {
    kind: "YEARS_OF_EXPERIENCE",
    pattern:
      /\b(\d{1,2})\+?\s*(?:\+|or more)?\s*years?(?:\s+of)?\s+(?:hands-on\s+|professional\s+|commercial\s+)?(?:experience\s+(?:with|in|using)\s+)?([A-Za-z0-9#+./ ]{2,30}?)(?:\s+(?:is\s+)?(?:required|mandatory|essential)|[.,;)])/i,
    build: (m) => ({ years: Number(m[1]), skill: cleanSkillPhrase(m[2]) }),
  },
  {
    kind: "DEGREE",
    pattern:
      /\b(?:bachelor'?s?|master'?s?|bsc|msc|phd|degree)\b[^.]{0,40}\b(?:is\s+)?(?:required|mandatory)\b/i,
    build: () => ({}),
  },
];

/** Phrasings that mark a requirement as non-negotiable rather than desirable. */
const HARD_MARKERS =
  /\b(must|required|mandatory|essential|non-negotiable|only consider|will not consider|strictly)\b/i;

/**
 * Extracts hard requirements from posting text. Deterministic: a rule that can
 * be read in the source is a rule a test can pin down, and these decisions
 * exclude jobs from the feed, so they must be inspectable.
 */
export function detectHardRequirements(text: string): RequirementView[] {
  const found: RequirementView[] = [];
  const sentences = splitSentences(text);

  for (const sentence of sentences) {
    for (const rule of DETECTION_RULES) {
      const match = sentence.match(rule.pattern);
      if (!match) continue;

      const isHard =
        DISQUALIFYING_KINDS.has(rule.kind) || HARD_MARKERS.test(sentence);
      if (!isHard) continue;

      const parameters = rule.build(match);
      // A rule that fired but produced nothing usable is noise, not a finding.
      if (rule.kind === "YEARS_OF_EXPERIENCE" && !parameters.years) continue;

      found.push({
        text: sentence.trim(),
        kind: rule.kind,
        isHard: true,
        parameters,
      });
      break;
    }
  }

  return dedupeRequirements(found);
}

function cleanSkillPhrase(raw: string): string {
  return raw
    .replace(/\b(experience|expertise|working|hands-on|professional|commercial|with|in|using|of|the|a|an)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/(?<=[.!?])\s+|\n+|•|·|•/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8 && s.length < 400);
}

function dedupeRequirements(items: RequirementView[]): RequirementView[] {
  const seen = new Set<string>();
  const out: RequirementView[] = [];
  for (const item of items) {
    const key = `${item.kind}:${JSON.stringify(item.parameters)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
