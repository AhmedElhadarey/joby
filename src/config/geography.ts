/**
 * Country and region rules for remote eligibility. Deterministic by design —
 * "can this person legally hold this job" is a rules question, not a judgement
 * call, and a rule can be tested.
 *
 * ISO 3166-1 alpha-2 throughout.
 */

/** Gulf Cooperation Council. Sponsorship is the regional norm here. */
export const GCC_COUNTRIES = ["AE", "SA", "QA", "KW", "BH", "OM"] as const;

export const EU_COUNTRIES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR",
  "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK",
  "SI", "ES", "SE",
] as const;

/**
 * EMEA — Europe, Middle East and Africa. The membership of this region is the
 * single most consequential rule in the file: a large share of remote roles are
 * EMEA-scoped, and wrongly excluding a country here silently hides most of a
 * candidate's best opportunities.
 */
export const EMEA_COUNTRIES = [
  // Europe (EU plus non-EU)
  ...EU_COUNTRIES,
  "GB", "CH", "NO", "IS", "LI", "UA", "RS", "BA", "AL", "MK", "ME", "MD",
  "TR", "GE", "AM", "AZ",
  // Middle East
  ...GCC_COUNTRIES,
  "IL", "JO", "LB", "IQ", "IR", "YE", "SY", "PS",
  // Africa
  "EG", "MA", "DZ", "TN", "LY", "SD", "ET", "KE", "TZ", "UG", "RW", "NG",
  "GH", "CI", "SN", "CM", "ZA", "ZW", "ZM", "BW", "NA", "MZ", "AO", "MU",
] as const;

export const NORTH_AMERICA_COUNTRIES = ["US", "CA", "MX"] as const;

export type CountryCode = string;

export function isInEmea(country: CountryCode): boolean {
  return (EMEA_COUNTRIES as readonly string[]).includes(country.toUpperCase());
}

export function isInEu(country: CountryCode): boolean {
  return (EU_COUNTRIES as readonly string[]).includes(country.toUpperCase());
}

export function isGcc(country: CountryCode): boolean {
  return (GCC_COUNTRIES as readonly string[]).includes(country.toUpperCase());
}

/** Minimal name → ISO map for the countries our sources actually mention. */
const COUNTRY_NAMES: Record<string, string> = {
  egypt: "EG",
  "united arab emirates": "AE",
  uae: "AE",
  dubai: "AE",
  "abu dhabi": "AE",
  "saudi arabia": "SA",
  ksa: "SA",
  riyadh: "SA",
  qatar: "QA",
  doha: "QA",
  kuwait: "KW",
  bahrain: "BH",
  oman: "OM",
  "united states": "US",
  usa: "US",
  us: "US",
  "united kingdom": "GB",
  uk: "GB",
  england: "GB",
  london: "GB",
  germany: "DE",
  berlin: "DE",
  netherlands: "NL",
  amsterdam: "NL",
  france: "FR",
  spain: "ES",
  portugal: "PT",
  poland: "PL",
  ireland: "IE",
  canada: "CA",
  india: "IN",
  australia: "AU",
  singapore: "SG",
  // Added once live feeds arrived: remote boards name allowed countries
  // directly ("Sweden", "Israel"), and an unrecognised name meant the whole
  // allowlist was discarded and the role read "eligibility unclear".
  sweden: "SE",
  stockholm: "SE",
  norway: "NO",
  denmark: "DK",
  copenhagen: "DK",
  finland: "FI",
  iceland: "IS",
  belgium: "BE",
  brussels: "BE",
  luxembourg: "LU",
  switzerland: "CH",
  zurich: "CH",
  austria: "AT",
  vienna: "AT",
  italy: "IT",
  milan: "IT",
  greece: "GR",
  "czech republic": "CZ",
  czechia: "CZ",
  prague: "CZ",
  slovakia: "SK",
  hungary: "HU",
  budapest: "HU",
  romania: "RO",
  bucharest: "RO",
  bulgaria: "BG",
  croatia: "HR",
  slovenia: "SI",
  serbia: "RS",
  ukraine: "UA",
  estonia: "EE",
  latvia: "LV",
  lithuania: "LT",
  cyprus: "CY",
  malta: "MT",
  turkey: "TR",
  israel: "IL",
  "tel aviv": "IL",
  jordan: "JO",
  lebanon: "LB",
  morocco: "MA",
  tunisia: "TN",
  algeria: "DZ",
  nigeria: "NG",
  lagos: "NG",
  kenya: "KE",
  nairobi: "KE",
  ghana: "GH",
  "south africa": "ZA",
  "cape town": "ZA",
  johannesburg: "ZA",
  brazil: "BR",
  mexico: "MX",
  argentina: "AR",
  colombia: "CO",
  chile: "CL",
  japan: "JP",
  tokyo: "JP",
  china: "CN",
  "hong kong": "HK",
  "south korea": "KR",
  indonesia: "ID",
  philippines: "PH",
  vietnam: "VN",
  thailand: "TH",
  malaysia: "MY",
  pakistan: "PK",
  bangladesh: "BD",
  "new zealand": "NZ",
};

/** Best-effort ISO code for a free-text location. Null when unrecognised. */
export function countryCodeFromText(text: string): CountryCode | null {
  const haystack = text.toLowerCase();
  // Longest names first, so "united arab emirates" beats a bare "us" substring.
  const names = Object.keys(COUNTRY_NAMES).sort((a, b) => b.length - a.length);
  for (const name of names) {
    const pattern = new RegExp(`\\b${name.replace(/\s+/g, "\\s+")}\\b`, "i");
    if (pattern.test(haystack)) return COUNTRY_NAMES[name];
  }
  return null;
}
