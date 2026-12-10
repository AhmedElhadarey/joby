import { createHash } from "node:crypto";

import { countryCodeFromText } from "@/config/geography";
import type {
  EmploymentType,
  RemoteType,
  Seniority,
} from "@/server/domain/types";
import { classifyRemoteScope } from "@/server/matching/eligibility";
import { detectHardRequirements } from "@/server/matching/hard-requirements";
import { normalizeSkills, SKILL_VOCABULARY } from "@/server/matching/skills";

import type { RawPosting } from "./types";

export interface NormalizedPosting {
  raw: RawPosting;

  title: string;
  normalizedTitle: string;
  description: string;
  contentHash: string;

  companyName: string;
  normalizedCompanyName: string;

  city: string | null;
  country: string | null;

  remoteType: RemoteType;
  remoteScope: ReturnType<typeof classifyRemoteScope>["scope"];
  remoteCountries: string[];

  employmentType: EmploymentType;
  seniority: Seniority;
  minimumYearsExperience: number | null;

  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;

  visaSponsorship: boolean | null;

  requiredSkills: string[];
  preferredSkills: string[];
  requirements: ReturnType<typeof detectHardRequirements>;
  responsibilities: string[];
  canonicalUrl: string;
}

/**
 * Turns a source's payload into the shape the pipeline works with.
 *
 * Everything here is deterministic. Salary parsing, remote classification, URL
 * canonicalisation and seniority detection are all rules — sending them to a
 * model would cost money, vary between runs, and be harder to test.
 */
/**
 * Who may hold a remote role.
 *
 * A source's location field, when it has one, *is* the eligibility statement —
 * Remotive says "Worldwide", Himalayas lists the allowed countries. That is
 * far better evidence than prose, and it was being ignored: classifying the
 * description alone left almost every live posting "eligibility unclear".
 * The description is still read when the field says nothing useful.
 */
function classifyRemoteEligibility(
  locationRaw: string | null | undefined,
  searchText: string,
): ReturnType<typeof classifyRemoteScope> {
  if (locationRaw && locationRaw.trim().length > 0) {
    const fromField = classifyRemoteScope(locationRaw);
    if (fromField.scope !== "REMOTE_UNKNOWN") return fromField;
  }
  return classifyRemoteScope(searchText);
}

export function normalizePosting(raw: RawPosting): NormalizedPosting {
  const description = stripHtml(raw.description);
  const searchText = `${raw.title}\n${description}`;

  const location = parseLocation(raw.locationRaw ?? "", description);
  const remoteType = detectRemoteType(raw, searchText);
  const remote =
    remoteType === "REMOTE"
      ? classifyRemoteEligibility(raw.locationRaw, searchText)
      : { scope: "REMOTE_UNKNOWN" as const, countries: [] };

  const salary = parseSalary(raw, description);
  const skills = extractSkills(description);

  return {
    raw,
    title: raw.title.trim(),
    normalizedTitle: normalizeTitle(raw.title),
    description,
    contentHash: hashContent(raw.title, description),

    companyName: raw.companyName.trim(),
    normalizedCompanyName: normalizeCompanyName(raw.companyName),

    city: location.city,
    country: location.country,

    remoteType,
    remoteScope: remote.scope,
    remoteCountries: remote.countries,

    employmentType: detectEmploymentType(raw.employmentTypeRaw, searchText),
    seniority: detectSeniority(raw.title, description),
    minimumYearsExperience: detectMinimumYears(description),

    salaryMin: salary.min,
    salaryMax: salary.max,
    salaryCurrency: salary.currency,
    salaryPeriod: salary.period,

    visaSponsorship: detectVisaSponsorship(description),

    requiredSkills: skills.required,
    preferredSkills: skills.preferred,
    requirements: detectHardRequirements(description),
    responsibilities: extractResponsibilities(description),
    canonicalUrl: canonicalizeUrl(raw.sourceUrl),
  };
}

/* -------------------------------------------------------------------------- */
/* Text                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Decodes HTML entities without touching tags.
 *
 * Kept separate from `stripHtml` because the two must not be combined: a
 * description that legitimately contains the text `&lt;team&gt;` should read
 * "<team>", so stripping has to happen before decoding. Greenhouse is the
 * exception — it entity-encodes real markup, so its adapter decodes first and
 * hands ordinary HTML on.
 */
export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    // Ampersand last: decoding it first would turn `&amp;lt;` into a tag.
    .replace(/&amp;/gi, "&");
}

export function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCharCode(Number(code)),
    )
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Drops decoration so two spellings of one role collide for deduplication. */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[–—-]/g, " ")
    .replace(/\b(m\/f\/d|m\/w\/d|f\/m\/x|h\/f)\b/gi, " ")
    .replace(/\b(remote|hybrid|onsite|on-site|full[ -]?time|part[ -]?time|contract)\b/gi, " ")
    .replace(/[^a-z0-9+#./ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const COMPANY_SUFFIXES =
  /\b(inc|llc|ltd|limited|gmbh|ag|ab|bv|nv|sa|sas|sarl|srl|plc|corp|corporation|co|company|aps|oy|oyj|pte|pty|holdings|group|technologies|technology|labs|software|solutions)\b\.?/gi;

export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(COMPANY_SUFFIXES, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hashContent(title: string, description: string): string {
  const canonical = `${normalizeTitle(title)}\u0000${description
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()}`;
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Strips tracking parameters and fragments so the same job reached by two
 * marketing links resolves to one URL.
 */
export function canonicalizeUrl(input: string): string {
  try {
    const url = new URL(input);
    const drop = [
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
      "ref", "referrer", "source", "src", "gh_src", "lever-source",
      "gclid", "fbclid", "mc_cid", "mc_eid", "trk", "trackingId",
    ];
    for (const key of drop) url.searchParams.delete(key);
    url.hash = "";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
    url.protocol = "https:";
    return url.toString();
  } catch {
    return input.trim();
  }
}

/* -------------------------------------------------------------------------- */
/* Fields                                                                     */
/* -------------------------------------------------------------------------- */

function parseLocation(
  locationRaw: string,
  description: string,
): { city: string | null; country: string | null } {
  const source = locationRaw.trim();
  if (source) {
    const country = countryCodeFromText(source);
    const parts = source
      .split(/[,|·•]/)
      .map((p) => p.trim())
      .filter(Boolean);
    const city =
      parts.find(
        (p) =>
          !/^remote$/i.test(p) &&
          !/^(hybrid|onsite|on-site)$/i.test(p) &&
          countryCodeFromText(p) === null,
      ) ?? null;
    if (country || city) return { city, country };
  }

  // Fall back to the first location-shaped phrase in the body.
  const match = description.match(
    /\b(?:based in|located in|office in|headquartered in)\s+([A-Z][A-Za-z .'-]{2,40})/,
  );
  if (match) {
    return { city: match[1].trim(), country: countryCodeFromText(match[1]) };
  }
  return { city: null, country: null };
}

function detectRemoteType(raw: RawPosting, text: string): RemoteType {
  if (/\bhybrid\b/i.test(text) || /\bhybrid\b/i.test(raw.locationRaw ?? "")) {
    return "HYBRID";
  }
  if (raw.remoteHint === true) return "REMOTE";
  if (/\bremote\b/i.test(raw.locationRaw ?? "")) return "REMOTE";
  if (/\b(fully remote|100% remote|remote[- ]first|work from home|work from anywhere)\b/i.test(text)) {
    return "REMOTE";
  }
  if (/\b(on[- ]?site|in[- ]office)\b/i.test(text)) return "ONSITE";
  return "ONSITE";
}

function detectEmploymentType(
  raw: string | null | undefined,
  text: string,
): EmploymentType {
  const haystack = `${raw ?? ""} ${text.slice(0, 2000)}`;
  if (/\b(intern|internship)\b/i.test(haystack)) return "INTERNSHIP";
  if (/\b(freelance|freelancer)\b/i.test(haystack)) return "FREELANCE";
  if (/\b(contract|contractor|fixed[- ]term|b2b)\b/i.test(haystack)) return "CONTRACT";
  if (/\bpart[- ]time\b/i.test(haystack)) return "PART_TIME";
  if (/\bfull[- ]time\b/i.test(haystack)) return "FULL_TIME";
  return "UNKNOWN";
}

/** Ordered so "senior staff engineer" resolves to STAFF, not SENIOR. */
const SENIORITY_PATTERNS: Array<[Seniority, RegExp]> = [
  ["DIRECTOR", /\b(director|vp|vice president|head of)\b/i],
  ["PRINCIPAL", /\bprincipal\b/i],
  ["STAFF", /\bstaff\b/i],
  ["MANAGER", /\b(engineering manager|qa manager|manager)\b/i],
  ["LEAD", /\b(tech(nical)? lead|team lead|lead)\b/i],
  ["SENIOR", /\b(senior|sr\.?|snr)\b/i],
  ["JUNIOR", /\b(junior|jr\.?|entry[- ]level|graduate)\b/i],
  ["INTERN", /\b(intern|internship|trainee)\b/i],
  ["MID", /\b(mid[- ]level|intermediate|ii|2)\b/i],
];

/** Clauses that describe colleagues rather than the role being advertised. */
const OTHER_PEOPLES_ROLES =
  /\b(report(s|ing)?\s+(to|into)|reports\s+directly\s+to|work(ing|s)?\s+(with|alongside|under)|collaborat\w*\s+with|liais\w*\s+with|partner(s|ing)?\s+with|supported\s+by|mentorship\s+from)\b[^.\n]{0,90}/gi;

function detectSeniority(title: string, description: string): Seniority {
  for (const [seniority, pattern] of SENIORITY_PATTERNS) {
    if (pattern.test(title)) return seniority;
  }
  // A description mentions other people's job titles. "Reports to a Finance
  // Team Manager" made a part-time analyst role come out as MANAGER, which
  // inflates its seniority score against every candidate.
  const aboutThisRole = description
    .slice(0, 1500)
    .replace(OTHER_PEOPLES_ROLES, " ");

  for (const [seniority, pattern] of SENIORITY_PATTERNS) {
    if (pattern.test(aboutThisRole)) return seniority;
  }
  return "UNKNOWN";
}

function detectMinimumYears(description: string): number | null {
  const matches = [
    ...description.matchAll(
      /\b(\d{1,2})\s*(?:\+|or more|plus)?\s*years?\b[^.]{0,40}\bexperience\b/gi,
    ),
  ];
  if (matches.length === 0) return null;
  // The lowest stated figure is the entry bar; higher ones qualify specialisms.
  const years = matches
    .map((m) => Number(m[1]))
    .filter((n) => n > 0 && n <= 40);
  return years.length > 0 ? Math.min(...years) : null;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "د.إ": "AED",
  "﷼": "SAR",
  "E£": "EGP",
};

/** WEEK is here because live feeds quote weekly rates. */
type SalaryPeriod = "YEAR" | "MONTH" | "WEEK" | "DAY" | "HOUR";

interface ParsedSalary {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: SalaryPeriod | null;
}

/**
 * Salary parsing is code, not an LLM call: it runs on every posting, the
 * formats are finite, and a wrong number here silently misranks a job.
 */
export function parseSalary(
  raw: Pick<
    RawPosting,
    "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryRaw" | "salaryPeriodRaw"
  >,
  description: string,
): ParsedSalary {
  // A feed that has no salary sends 0 rather than omitting the field, and a
  // stored 0 renders as "0 a year" — worse than saying nothing.
  const statedMin = positive(raw.salaryMin);
  const statedMax = positive(raw.salaryMax);

  if (statedMin != null || statedMax != null) {
    return {
      min: statedMin,
      max: statedMax,
      currency: raw.salaryCurrency ?? null,
      // Assuming YEAR here turned "$23.52 an hour" into a yearly salary of
      // twenty-three dollars: nonsense on the card, and a false "below your
      // minimum" concern on every hourly role.
      period: periodFromRaw(raw.salaryPeriodRaw, statedMin ?? statedMax),
    };
  }

  const text = raw.salaryRaw ?? findSalarySentence(description);
  if (!text) return { min: null, max: null, currency: null, period: null };

  const currency =
    /\b(USD|EUR|GBP|AED|SAR|EGP|QAR|KWD|CHF|CAD|AUD|PLN|SEK)\b/i.exec(text)?.[1].toUpperCase() ??
    Object.entries(CURRENCY_SYMBOLS).find(([symbol]) => text.includes(symbol))?.[1] ??
    null;

  const period: SalaryPeriod = /\b(per hour|hourly|\/hr|\/hour|an hour)\b/i.test(text)
    ? "HOUR"
    : /\b(per day|daily|\/day|a day)\b/i.test(text)
      ? "DAY"
      : /\b(per week|weekly|\/wk|\/week|a week)\b/i.test(text)
        ? "WEEK"
        : /\b(per month|monthly|\/mo|\/month|a month)\b/i.test(text)
          ? "MONTH"
          : "YEAR";

  // The floor keeps stray numbers — a street address, "top 100 employer" — out
  // of the salary, so it has to follow the period: 100 is a sensible minimum
  // for a yearly figure and absurd for an hourly one, where it silently threw
  // away every rate under three digits.
  const floor = period === "YEAR" || period === "MONTH" ? 100 : 5;

  const numbers = [...text.matchAll(/(\d[\d,._]*)\s*(k\b)?/gi)]
    .map((m) => {
      const value = Number(m[1].replace(/[,_.]/g, ""));
      return m[2] ? value * 1000 : value;
    })
    .filter((n) => Number.isFinite(n) && n >= floor);

  if (numbers.length === 0) {
    return { min: null, max: null, currency, period: null };
  }
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  return { min, max: max === min ? null : max, currency, period };
}

/** Zero and negative pay are missing data, not an offer. */
function positive(value: number | null | undefined): number | null {
  return typeof value === "number" && value > 0 ? value : null;
}

/**
 * The period a pay figure is quoted in.
 *
 * The source's own word wins. Without one, magnitude is the only evidence
 * left, and it is only trusted where it is unambiguous — nobody is paid four
 * hundred a year, and nobody is paid ninety thousand an hour.
 */
function periodFromRaw(
  raw: string | null | undefined,
  amount: number | null,
): SalaryPeriod | null {
  const stated = (raw ?? "").toLowerCase();
  if (/hour|hourly|hr\b/.test(stated)) return "HOUR";
  if (/\bday|daily/.test(stated)) return "DAY";
  if (/week/.test(stated)) return "WEEK";
  if (/month/.test(stated)) return "MONTH";
  if (/year|annual|annum|yr\b/.test(stated)) return "YEAR";

  if (amount == null) return null;
  // A rate under 1,000 in any currency this app sees is not a yearly salary.
  if (amount < 1_000) return "HOUR";
  if (amount >= 10_000) return "YEAR";
  // Between the two, guessing would be worse than admitting we do not know.
  return null;
}

function findSalarySentence(description: string): string | null {
  const match = description.match(
    /[^.\n]{0,80}(?:salary|compensation|package|base pay|we offer)[^.\n]{0,120}/i,
  );
  return match ? match[0] : null;
}

function detectVisaSponsorship(description: string): boolean | null {
  if (/\b(we (do not|don't|cannot|can't) (offer|provide|sponsor))\b[^.]{0,40}\b(sponsorship|visas?)\b/i.test(description)) {
    return false;
  }
  if (/\bno (visa )?sponsorship\b/i.test(description)) return false;
  if (/\b(visa sponsorship (is )?(available|provided|offered)|we sponsor visas?|relocation (support|package|assistance))\b/i.test(description)) {
    return true;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Skills and responsibilities                                                */
/* -------------------------------------------------------------------------- */


function extractSkills(description: string): {
  required: string[];
  preferred: string[];
} {
  const { requiredText, preferredText } = splitRequirementSections(description);

  const required = normalizeSkills(findSkills(requiredText || description));
  const requiredSet = new Set(required);

  return {
    required,
    // A skill listed in both sections is required; the softer mention loses.
    preferred: normalizeSkills(findSkills(preferredText)).filter(
      (skill) => !requiredSet.has(skill),
    ),
  };
}

function findSkills(text: string): string[] {
  if (!text) return [];
  const haystack = text.toLowerCase();
  const found: string[] = [];
  for (const skill of SKILL_VOCABULARY) {
    // Word-boundary match, but the vocabulary contains '.', '+' and '#', which
    // are regex metacharacters — escape before building the pattern.
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, "i");
    if (pattern.test(haystack)) found.push(skill);
  }
  return found;
}

/** Splits "requirements" from "nice to have", which most postings separate. */
function splitRequirementSections(description: string): {
  requiredText: string;
  preferredText: string;
} {
  const preferredHeading =
    /\n[^\n]{0,60}\b(nice to have|bonus points|preferred|desirable|plus(?:es)?|would be a plus|good to have)\b[^\n]{0,40}\n/i;

  const match = description.match(preferredHeading);
  if (!match || match.index === undefined) {
    return { requiredText: description, preferredText: "" };
  }
  return {
    requiredText: description.slice(0, match.index),
    preferredText: description.slice(match.index),
  };
}

function extractResponsibilities(description: string): string[] {
  const match = description.match(
    /\n[^\n]{0,60}\b(responsibilities|what you'?ll do|your role|the role)\b[^\n]{0,40}\n([\s\S]{0,2000}?)(?:\n[^\n]{0,60}\b(requirements|qualifications|what we'?re looking for|about you)\b|$)/i,
  );
  const section = match?.[2] ?? "";
  return section
    .split("\n")
    .map((line) => line.replace(/^[•\-*\s]+/, "").trim())
    .filter((line) => line.length > 15 && line.length < 300)
    .slice(0, 12);
}
