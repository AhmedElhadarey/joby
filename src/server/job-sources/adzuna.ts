import { env } from "@/server/env";

import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";

interface AdzunaResult {
  id?: string | number;
  title?: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string;
  contract_time?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
}

interface AdzunaPage {
  results?: AdzunaResult[];
  count?: number;
}

/** Adzuna quotes each country's index in that country's own currency. */
const CURRENCY_BY_COUNTRY: Record<string, string> = {
  gb: "GBP", us: "USD", at: "EUR", au: "AUD", be: "EUR", br: "BRL",
  ca: "CAD", ch: "CHF", de: "EUR", es: "EUR", fr: "EUR", in: "INR",
  it: "EUR", mx: "MXN", nl: "EUR", nz: "NZD", pl: "PLN", sg: "SGD",
  za: "ZAR", ae: "AED", eg: "EGP", sa: "SAR",
};

export function parseAdzuna(
  results: AdzunaResult[],
  country: string,
): RawPosting[] {
  return results
    .filter((r) => r.id !== undefined && r.title)
    .map((result) => {
      const created = result.created ? new Date(result.created) : null;
      // A predicted salary is Adzuna's own estimate, not the employer's offer.
      // Storing it as if the employer had stated it would be a fabrication.
      const predicted = result.salary_is_predicted === "1";
      return {
        sourceId: "adzuna",
        externalId: `${country}:${result.id}`,
        sourceUrl: result.redirect_url ?? "",
        title: result.title!.trim(),
        description: result.description ?? "",
        companyName: result.company?.display_name?.trim() || "Unknown",
        locationRaw: result.location?.display_name?.trim() || null,
        employmentTypeRaw: result.contract_time ?? null,
        salaryMin: predicted ? null : (result.salary_min ?? null),
        salaryMax: predicted ? null : (result.salary_max ?? null),
        salaryCurrency:
          !predicted && (result.salary_min || result.salary_max)
            ? (CURRENCY_BY_COUNTRY[country] ?? null)
            : null,
        salaryPeriodRaw: "annual",
        remoteHint: null,
        postedAt: created && !Number.isNaN(created.getTime()) ? created : null,
      } satisfies RawPosting;
    })
    .filter((posting) => posting.sourceUrl.length > 0);
}

/**
 * Adzuna: real keyword-and-location search, one country index at a time.
 *
 * Which countries have an index is **not verified here**. The API answers
 * `AUTH_FAIL` before it validates the country, so an unauthenticated probe
 * cannot tell a missing index from a missing key. Rather than guess, this
 * queries every country the candidate named and reports per country: a
 * country without an index shows up as a logged failure, and the rest still
 * return results. Read the run log to learn the real coverage.
 *
 * The free tier is limited to personal, non-commercial research, which is what
 * a single user searching for their own next job is.
 */
export class AdzunaSource implements JobSource {
  readonly id = "adzuna";
  readonly displayName = "Adzuna";
  readonly canonicalPriority = 25;
  readonly isSample = false;
  readonly attribution = {
    text: "Jobs from Adzuna",
    url: "https://www.adzuna.com",
  };

  constructor(
    private readonly appId: string,
    private readonly appKey: string,
  ) {}

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const countries = [
      ...new Set(criteria.countries.map((c) => c.toLowerCase())),
    ].filter(Boolean);
    const queries = criteria.queries.slice(0, 3);
    if (countries.length === 0 || queries.length === 0) return [];

    const collected: RawPosting[] = [];
    const unsupported: string[] = [];

    for (const country of countries) {
      for (const query of queries) {
        const url =
          `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/1` +
          `?app_id=${encodeURIComponent(this.appId)}` +
          `&app_key=${encodeURIComponent(this.appKey)}` +
          `&results_per_page=50` +
          `&what=${encodeURIComponent(query)}` +
          `&content-type=application/json`;
        try {
          const body = await fetchJson<AdzunaPage>(url);
          collected.push(...parseAdzuna(body.results ?? [], country));
        } catch (error) {
          if (!unsupported.includes(country)) unsupported.push(country);
          console.warn(
            `[adzuna] ${country} "${query}": ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    if (unsupported.length > 0) {
      console.warn(
        `[adzuna] no results from: ${unsupported.join(", ")} — these countries may have no Adzuna index`,
      );
    }

    // The same role comes back for several queries in one country.
    const seen = new Set<string>();
    const unique = collected.filter((p) => {
      if (seen.has(p.externalId)) return false;
      seen.add(p.externalId);
      return true;
    });

    return criteria.limit ? unique.slice(0, criteria.limit) : unique;
  }
}

/** Absent keys mean the source is off, not that the app fails to start. */
export function createAdzunaSource(): AdzunaSource | null {
  if (!env.ADZUNA_APP_ID || !env.ADZUNA_APP_KEY) return null;
  return new AdzunaSource(env.ADZUNA_APP_ID, env.ADZUNA_APP_KEY);
}
