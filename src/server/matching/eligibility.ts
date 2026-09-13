import {
  countryCodeFromText,
  isGcc,
  isInEmea,
  isInEu,
} from "@/config/geography";
import type {
  CandidateView,
  Eligibility,
  OpportunityView,
  PreferencesView,
  RemoteScope,
} from "@/server/domain/types";

export interface EligibilityResult {
  eligibility: Eligibility;
  /** Shown to the user verbatim. Always says *why*. */
  reason: string;
  requiresRelocation: boolean;
  /** The `location` component of the weighted score, 0-100. */
  score: number;
}

/**
 * Can this candidate actually hold this role?
 *
 * Deliberately deterministic. "Remote" says nothing about who may hold a role,
 * and getting this wrong in either direction is expensive: too strict and the
 * candidate never sees the EMEA roles they are entitled to, too loose and the
 * feed fills with jobs they cannot legally take.
 */
export function evaluateEligibility(
  opportunity: OpportunityView,
  candidate: CandidateView,
  preferences: PreferencesView,
): EligibilityResult {
  const candidateCountry = (candidate.country || preferences.country || "")
    .toUpperCase();

  if (opportunity.remoteType === "REMOTE") {
    return evaluateRemote(opportunity, candidateCountry, preferences);
  }
  return evaluateOnsite(opportunity, candidateCountry, preferences);
}

function evaluateRemote(
  opportunity: OpportunityView,
  candidateCountry: string,
  preferences: PreferencesView,
): EligibilityResult {
  if (!preferences.remoteJobsEnabled) {
    return {
      eligibility: "INELIGIBLE",
      reason: "You have remote roles switched off in your preferences.",
      requiresRelocation: false,
      score: 0,
    };
  }

  const scope = opportunity.remoteScope;

  switch (scope) {
    case "REMOTE_GLOBAL":
      return ok("This role is open to candidates worldwide.");

    case "REMOTE_EMEA":
      return isInEmea(candidateCountry)
        ? ok(
            `This role is open across EMEA, which includes ${candidateCountry}.`,
          )
        : no(`This role is restricted to EMEA, and ${candidateCountry} is outside it.`);

    case "REMOTE_EU_ONLY":
      return isInEu(candidateCountry)
        ? ok("This role is open to EU-based candidates.")
        : no(
            `This role requires an EU location. ${candidateCountry} is not in the EU.`,
          );

    case "REMOTE_US_ONLY":
      return candidateCountry === "US"
        ? ok("This role is open to US-based candidates.")
        : no(
            `This role is restricted to candidates in the United States. You are in ${candidateCountry}.`,
          );

    case "REMOTE_SPECIFIC_COUNTRIES": {
      const allowed = opportunity.remoteCountries.map((c) => c.toUpperCase());
      if (allowed.length === 0) return unclear(scope, candidateCountry);
      return allowed.includes(candidateCountry)
        ? ok(`This role lists ${candidateCountry} among its eligible countries.`)
        : no(
            `This role is limited to ${allowed.join(", ")}, which does not include ${candidateCountry}.`,
          );
    }

    case "REMOTE_UNKNOWN":
    default:
      return unclear(scope, candidateCountry);
  }

  function ok(reason: string): EligibilityResult {
    return {
      eligibility: "ELIGIBLE",
      reason,
      requiresRelocation: false,
      score: 100,
    };
  }

  function no(reason: string): EligibilityResult {
    return {
      eligibility: "INELIGIBLE",
      reason,
      requiresRelocation: false,
      score: 0,
    };
  }
}

function unclear(
  _scope: RemoteScope,
  candidateCountry: string,
): EligibilityResult {
  return {
    eligibility: "UNCLEAR",
    // Surfaced rather than hidden: an unclear posting is often just a posting
    // that forgot to say, and those are worth a look.
    reason: `The posting says "remote" without stating which countries it covers, so eligibility from ${candidateCountry} is unconfirmed. Worth checking before applying.`,
    requiresRelocation: false,
    score: 55,
  };
}

function evaluateOnsite(
  opportunity: OpportunityView,
  candidateCountry: string,
  preferences: PreferencesView,
): EligibilityResult {
  const isHybrid = opportunity.remoteType === "HYBRID";

  if (isHybrid && !preferences.hybridJobsEnabled) {
    return {
      eligibility: "INELIGIBLE",
      reason: "You have hybrid roles switched off in your preferences.",
      requiresRelocation: false,
      score: 0,
    };
  }
  if (!isHybrid && !preferences.localJobsEnabled) {
    return {
      eligibility: "INELIGIBLE",
      reason: "You have onsite roles switched off in your preferences.",
      requiresRelocation: false,
      score: 0,
    };
  }

  const jobCountry =
    (opportunity.country ?? "").toUpperCase() ||
    (opportunity.city ? (countryCodeFromText(opportunity.city) ?? "") : "");

  if (!jobCountry) {
    return {
      eligibility: "UNCLEAR",
      reason:
        "The posting does not state where the role is based, so relocation requirements are unknown.",
      requiresRelocation: false,
      score: 55,
    };
  }

  if (jobCountry === candidateCountry) {
    return {
      eligibility: "ELIGIBLE",
      reason: `This role is based in ${jobCountry}, where you already are.`,
      requiresRelocation: false,
      score: 100,
    };
  }

  if (!preferences.willingToRelocate) {
    return {
      eligibility: "INELIGIBLE",
      reason: `This role is based in ${jobCountry} and you have not marked yourself as willing to relocate.`,
      requiresRelocation: true,
      score: 0,
    };
  }

  const desired = preferences.desiredCountries.map((c) => c.toUpperCase());

  /**
   * Gulf states are treated as fully eligible rather than discounted. Employer
   * sponsorship is the standard employment model there, so postings routinely
   * omit any mention of it — penalising that silence would systematically
   * down-rank the roles a candidate in the region is most likely to get.
   */
  if (isGcc(jobCountry)) {
    return {
      eligibility: "ELIGIBLE",
      reason: `This role is based in ${jobCountry}. Relocation is required; employer visa sponsorship is standard practice in the Gulf.`,
      requiresRelocation: true,
      score: 100,
    };
  }

  if (desired.includes(jobCountry)) {
    return {
      eligibility: "ELIGIBLE",
      reason: `This role is based in ${jobCountry}, one of your target countries. Relocation is required.`,
      requiresRelocation: true,
      score: 100,
    };
  }

  return {
    eligibility: "UNCLEAR",
    reason: `This role is based in ${jobCountry}, which is not among your target countries. Relocation and work authorisation would both need checking.`,
    requiresRelocation: true,
    score: 45,
  };
}

/* -------------------------------------------------------------------------- */
/* Classification                                                             */
/* -------------------------------------------------------------------------- */

interface ScopeRule {
  scope: RemoteScope;
  patterns: RegExp[];
}

/**
 * A location field that *is* the eligibility statement, not prose containing it.
 *
 * Boards that state who may hold a role do it in a few words — "Worldwide",
 * "Europe", "USA, Canada" — with none of the sentence structure the prose
 * rules below look for. Matching those as prose classified every one of them
 * UNKNOWN, so 1,604 of 1,641 live postings read "eligibility unclear" and a
 * candidate outside the US and the EU could not tell which roles were open to
 * them. Applied only to a short location field, never to a description, where
 * the word "Europe" is far more likely to be a sentence about customers.
 */
const LOCATION_FIELD_RULES: ScopeRule[] = [
  {
    scope: "REMOTE_GLOBAL",
    patterns: [
      /^\s*(worldwide|global(ly)?|anywhere|remote)\s*$/i,
      /\banywhere in the world\b/i,
    ],
  },
  {
    scope: "REMOTE_EMEA",
    patterns: [/\bemea\b/i],
  },
  {
    scope: "REMOTE_US_ONLY",
    patterns: [
      /^\s*(usa?|u\.s\.a?\.?|united states)\b[^a-z]*(only|timezones?)?\s*$/i,
      /^\s*(usa?|united states)\s*,\s*canada\b[^a-z]*(usa? timezones?)?\s*$/i,
    ],
  },
  {
    scope: "REMOTE_EU_ONLY",
    patterns: [
      /^\s*(eu|european union|europe)\s*$/i,
      /^\s*europe\s*,\s*(uk|united kingdom)\s*$/i,
    ],
  },
];

/**
 * Is this a short eligibility label rather than a job description?
 *
 * Only a label gets the rules above. "Europe" alone means the role is open in
 * Europe; "Europe" inside a paragraph usually means the company sells there.
 */
function looksLikeLocationLabel(text: string): boolean {
  return text.length <= 120 && !/[.!?]/.test(text);
}

/**
 * Ordered most-specific first. A posting saying "Remote (US only)" must not be
 * caught by the generic remote rule.
 */
const SCOPE_RULES: ScopeRule[] = [
  {
    scope: "REMOTE_US_ONLY",
    patterns: [
      /\b(us|u\.s\.|usa|united states)[ -]?(only|based|resident)/i,
      /\bmust (be |reside |be located )?(in|within) the (us|u\.s\.|united states)/i,
      /\bremote\b[^.]{0,40}\b(us|usa|united states)\s*(only|based)/i,
      /\bauthoriz(ed|ation) to work in the (us|united states)/i,
    ],
  },
  {
    scope: "REMOTE_EU_ONLY",
    patterns: [
      /\b(eu|european union)[ -]?(only|based|resident)/i,
      /\bmust (be |reside )?(in|within) the (eu|european union)/i,
      /\bremote\b[^.]{0,40}\b(eu|european union)\s*(only|based)/i,
    ],
  },
  {
    scope: "REMOTE_EMEA",
    patterns: [
      /\bemea\b/i,
      /\beurope,? middle east(,? and| and|,)? africa\b/i,
    ],
  },
  {
    scope: "REMOTE_GLOBAL",
    patterns: [
      /\b(fully|100%)?\s*remote[ -]?(worldwide|globally|global|anywhere)/i,
      /\bwork from anywhere\b/i,
      /\banywhere in the world\b/i,
      /\bremote\b[^.]{0,30}\bany (time ?zone|timezone|country)\b/i,
    ],
  },
];

/**
 * Best-effort remote scope from posting text. Returns REMOTE_UNKNOWN rather
 * than guessing — an unconfirmed posting is shown with a warning, whereas a
 * wrong confident answer silently hides or promotes the wrong roles.
 */
export function classifyRemoteScope(text: string): {
  scope: RemoteScope;
  countries: string[];
} {
  const isLabel = looksLikeLocationLabel(text);

  if (isLabel) {
    for (const rule of LOCATION_FIELD_RULES) {
      if (rule.patterns.some((pattern) => pattern.test(text))) {
        return { scope: rule.scope, countries: [] };
      }
    }
  }

  // The prose rules run on a label too, and before the region list: a field
  // reading "Remote (US only)" is a restriction stated in words, and treating
  // it as a one-item country list would lose the "only".
  for (const rule of SCOPE_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(text))) {
      return { scope: rule.scope, countries: [] };
    }
  }

  if (isLabel) {
    // A list of regions the candidate's country may or may not be in —
    // "LATAM, Europe, USA, Canada, APAC". Naming the countries is more useful
    // than picking one of them as the scope.
    const regions = extractRegionList(text);
    if (regions.length > 0) {
      return { scope: "REMOTE_SPECIFIC_COUNTRIES", countries: regions };
    }
  }

  const listed = extractCountryList(text);
  if (listed.length > 0) {
    return { scope: "REMOTE_SPECIFIC_COUNTRIES", countries: listed };
  }

  return { scope: "REMOTE_UNKNOWN", countries: [] };
}

/**
 * Splits a comma-separated eligibility label into country codes.
 *
 * Region words expand to the countries the geography module knows about, so
 * "Europe, EMEA, UK" resolves rather than being discarded for not being a
 * country name.
 */
function extractRegionList(text: string): string[] {
  const parts = text
    .split(/[,/|]| and /i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];

  const codes = new Set<string>();
  for (const part of parts) {
    // Timezone qualifiers say when, not where.
    if (/time ?zones?/i.test(part)) continue;
    const code = countryCodeFromText(part);
    if (code) codes.add(code);
  }
  return [...codes];
}

/** Pulls an explicit country allowlist out of phrasings sources actually use. */
function extractCountryList(text: string): string[] {
  const phrases = [
    /(?:hire|employ|located|residing|based|available)[^.]{0,30}\bin[:\s]+([^.]{3,160})/gi,
    /eligible countries?[:\s]+([^.]{3,160})/gi,
    /open to candidates? (?:in|from)[:\s]+([^.]{3,160})/gi,
  ];

  const found = new Set<string>();
  for (const phrase of phrases) {
    for (const match of text.matchAll(phrase)) {
      for (const chunk of match[1].split(/,|\band\b|\/|\|/)) {
        const code = countryCodeFromText(chunk.trim());
        if (code) found.add(code);
      }
    }
  }
  // A single hit is more likely a stray sentence than a real allowlist.
  return found.size >= 2 ? [...found] : [];
}
