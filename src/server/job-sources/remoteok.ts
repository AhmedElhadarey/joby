import type { JobSource, RawPosting, SearchCriteria } from "./types";
import { fetchJson } from "./http";

const ENDPOINT = "https://remoteok.com/api";

/** One entry of the RemoteOK feed. Fields are absent more often than typed. */
interface RemoteOkEntry {
  id?: string | number;
  slug?: string;
  epoch?: number;
  date?: string;
  company?: string;
  position?: string;
  description?: string;
  location?: string;
  tags?: string[];
  salary_min?: number;
  salary_max?: number;
  url?: string;
  apply_url?: string;
  /** Only the first element has this: it is the terms notice, not a job. */
  legal?: string;
}

/**
 * Turns the feed into Postings.
 *
 * Pure so the shape can be tested against a saved response — the parts that
 * bite are the legal element in position zero and `epoch` being seconds.
 */
export function parseRemoteOk(entries: RemoteOkEntry[]): RawPosting[] {
  return entries
    // The first element carries the API terms rather than a job. Filtering on
    // the presence of `legal` rather than on the index survives it moving.
    .filter((e) => e.legal === undefined)
    .filter((e) => e.id !== undefined && e.position && e.company)
    .map((entry) => {
      const url =
        entry.url ??
        entry.apply_url ??
        `https://remoteok.com/remote-jobs/${entry.slug ?? entry.id}`;
      return {
        sourceId: "remoteok",
        externalId: String(entry.id),
        sourceUrl: url,
        title: entry.position!.trim(),
        description: entry.description ?? "",
        companyName: entry.company!.trim(),
        locationRaw: entry.location?.trim() || null,
        // Everything on RemoteOK is remote; the location field, when set,
        // narrows *which* remote, which the eligibility engine reads.
        remoteHint: true,
        salaryMin: entry.salary_min ?? null,
        salaryMax: entry.salary_max ?? null,
        // The feed quotes USD without saying so anywhere in the payload.
        salaryCurrency:
          entry.salary_min || entry.salary_max ? "USD" : null,
        // RemoteOK quotes annual figures and says so nowhere in the payload.
        salaryPeriodRaw: "annual",
        postedAt: postedAt(entry),
      } satisfies RawPosting;
    });
}

function postedAt(entry: RemoteOkEntry): Date | null {
  // `epoch` is seconds, not milliseconds — a straight `new Date(epoch)` dates
  // every posting to January 1970 and the freshness filter drops the lot.
  if (typeof entry.epoch === "number" && entry.epoch > 0) {
    return new Date(entry.epoch * 1000);
  }
  if (entry.date) {
    const parsed = new Date(entry.date);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

/**
 * RemoteOK: one request returns the whole current feed.
 *
 * Their terms require a followed link back, which is why `attribution` is set
 * and rendered on the job detail page.
 */
export class RemoteOkSource implements JobSource {
  readonly id = "remoteok";
  readonly displayName = "RemoteOK";
  readonly canonicalPriority = 20;
  readonly isSample = false;
  readonly attribution = {
    text: "Jobs from RemoteOK",
    url: "https://remoteok.com",
  };

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const entries = await fetchJson<RemoteOkEntry[]>(ENDPOINT);
    if (!Array.isArray(entries)) {
      throw new Error("RemoteOK returned something other than a list");
    }

    let postings = parseRemoteOk(entries);

    if (criteria.postedAfter) {
      const cutoff = criteria.postedAfter;
      postings = postings.filter((p) => !p.postedAt || p.postedAt >= cutoff);
    }
    // The candidate's own filters run downstream; a source only narrows what
    // it can answer cheaply and correctly.
    if (!criteria.includeRemote) return [];

    return criteria.limit ? postings.slice(0, criteria.limit) : postings;
  }
}
