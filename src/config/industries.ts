/**
 * Industry classification.
 *
 * Deterministic keyword matching over a posting's own text. Deliberately narrow:
 * it exists so that "industries to avoid" and "industries of interest" are real
 * controls rather than settings that do nothing, and a wrong guess here quietly
 * suppresses jobs — so a term earns its place only when it is rarely ambiguous.
 */
const INDUSTRY_TERMS: Record<string, string[]> = {
  fintech: ["fintech", "payments platform", "payment processing", "banking", "neobank", "lending platform", "insurtech", "trading platform", "merchant payments"],
  healthcare: ["healthcare", "health tech", "clinical trials", "patient care", "patient data", "patient records", "patient outcomes", "medical device", "ehr", "telemedicine", "pharmaceutical"],
  gambling: ["gambling", "casino", "sports betting", "sportsbook", "igaming", "wagering"],
  defence: ["defense systems", "defence systems", "military systems", "defense contractor", "mission systems", "security clearance", "aerospace and defense"],
  gaming: ["game studio", "video game", "gameplay", "games industry", "game development"],
  ecommerce: ["e-commerce", "ecommerce", "online marketplace", "online retail", "storefront", "checkout flow"],
  education: ["edtech", "e-learning", "learning platform", "curriculum", "online courses"],
  logistics: ["logistics", "supply chain", "freight", "warehousing", "last mile"],
  crypto: ["blockchain", "cryptocurrency", "web3", "defi", "smart contract"],
  saas: ["b2b saas", "saas platform", "subscription software"],
  "real estate": ["real estate", "proptech", "property management"],
  hr: ["hr tech", "recruiting platform", "applicant tracking", "payroll platform", "payroll software"],
  security: ["cybersecurity", "threat detection", "penetration testing", "siem"],
  media: ["streaming platform", "digital publishing", "publishing platform", "advertising platform", "adtech"],
  travel: ["travel booking", "hospitality platform", "airline", "hotel booking"],
};

/**
 * Terms are matched on word boundaries, never as bare substrings.
 *
 * Without this, "ehr" matches the German "mehr" and "patient" matches "patient
 * and detail-oriented" — and because an avoided industry scores zero, a false
 * tag silently deletes a job from the feed. Every term is also a phrase or an
 * unambiguous noun for the same reason: "military" appears in EEO boilerplate,
 * "students" in perks, "publishing" in half of engineering.
 */
const INDUSTRY_PATTERNS: Array<{ industry: string; patterns: RegExp[] }> =
  Object.entries(INDUSTRY_TERMS).map(([industry, terms]) => ({
    industry,
    patterns: terms.map(
      (term) =>
        new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
    ),
  }));

/**
 * Industries a posting appears to belong to. Returns an empty list rather than
 * guessing — an unknown industry scores neutral, an incorrect one suppresses.
 */
export function classifyIndustries(text: string): string[] {
  return INDUSTRY_PATTERNS.filter(({ patterns }) =>
    patterns.some((pattern) => pattern.test(text)),
  ).map(({ industry }) => industry);
}

export const KNOWN_INDUSTRIES = Object.keys(INDUSTRY_TERMS);

/**
 * Short labels for an industry, as a person writes them.
 *
 * Kept separate from INDUSTRY_TERMS on purpose: these are matched against a
 * *label* someone chose ("Financial Services"), never scanned for inside a
 * posting's prose, where a bare word like "payments" would tag half the corpus.
 */
const INDUSTRY_ALIASES: Record<string, string> = {
  "financial services": "fintech",
  payments: "fintech",
  banking: "fintech",
  insurance: "fintech",
  finance: "fintech",
  health: "healthcare",
  "health care": "healthcare",
  medical: "healthcare",
  "life sciences": "healthcare",
  betting: "gambling",
  casino: "gambling",
  igaming: "gambling",
  defense: "defence",
  military: "defence",
  games: "gaming",
  "video games": "gaming",
  retail: "ecommerce",
  "e commerce": "ecommerce",
  edtech: "education",
  "e learning": "education",
  supplychain: "logistics",
  "supply chain": "logistics",
  blockchain: "crypto",
  web3: "crypto",
  proptech: "real estate",
  property: "real estate",
  "human resources": "hr",
  hrtech: "hr",
  cybersecurity: "security",
  "cyber security": "security",
  infosec: "security",
  advertising: "media",
  adtech: "media",
  publishing: "media",
  hospitality: "travel",
  airlines: "travel",
};

/**
 * Map an industry label onto the vocabulary, keeping anything already canonical.
 *
 * A CV says "Financial Services / Payments" and a posting says "payments
 * platform"; both must land on `fintech` or an industry preference silently
 * never matches — a setting that appears to work and does nothing.
 */
export function canonicalizeIndustries(values: string[]): string[] {
  const out = new Set<string>();
  for (const value of values) {
    const lower = value.toLowerCase().trim();
    if (KNOWN_INDUSTRIES.includes(lower)) {
      out.add(lower);
      continue;
    }

    // A label is often a compound: "Financial Services / Payments", "SaaS & HR".
    const fragments = lower
      .split(/[/,&|·]|\band\b/)
      .map((f) => f.replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim())
      .filter(Boolean);

    const matched = new Set<string>();
    for (const fragment of fragments) {
      if (KNOWN_INDUSTRIES.includes(fragment)) matched.add(fragment);
      const alias = INDUSTRY_ALIASES[fragment];
      if (alias) matched.add(alias);
      for (const industry of classifyIndustries(fragment)) matched.add(industry);
    }

    if (matched.size > 0) {
      for (const industry of matched) out.add(industry);
    } else {
      // Unrecognised labels are kept verbatim so an exact-string preference
      // still works; they simply never match a classified posting.
      out.add(lower);
    }
  }
  return [...out];
}
