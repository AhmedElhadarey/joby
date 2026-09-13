import { PIPELINE_LIMITS } from "@/config/scoring";

import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";

const ENDPOINT = "https://himalayas.app/jobs/api";
/** The API returns 20 whatever `limit` says. */
const PAGE_SIZE = 20;

interface HimalayasJob {
  guid?: string;
  title?: string;
  companyName?: string;
  companySlug?: string;
  description?: string;
  excerpt?: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency?: string | null;
  /** "annual" | "hourly" | "monthly" | "weekly". */
  salaryPeriod?: string | null;
  /** Countries that may hold the role; empty means unrestricted. */
  locationRestrictions?: string[];
  applicationLink?: string;
  /** Unix seconds. */
  pubDate?: number;
  expiryDate?: number;
}

export function parseHimalayas(jobs: HimalayasJob[]): RawPosting[] {
  return jobs
    .filter((job) => job.title && job.companyName)
    .map((job, index) => {
      const restrictions = (job.locationRestrictions ?? []).filter(Boolean);
      const url =
        job.applicationLink ??
        `https://himalayas.app/companies/${job.companySlug ?? ""}/jobs`;
      return {
        sourceId: "himalayas",
        externalId: String(job.guid ?? `${job.companySlug}-${job.title}-${index}`),
        sourceUrl: url,
        title: job.title!.trim(),
        description: job.description ?? job.excerpt ?? "",
        companyName: job.companyName!.trim(),
        // An empty restriction list means anywhere, and saying so beats
        // leaving it blank — blank reads as "unknown", which hides a role a
        // candidate outside the usual countries could actually take.
        locationRaw:
          restrictions.length > 0 ? restrictions.join(", ") : "Worldwide",
        employmentTypeRaw: job.employmentType ?? null,
        salaryMin: job.minSalary ?? null,
        salaryMax: job.maxSalary ?? null,
        salaryCurrency: job.currency ?? null,
        salaryPeriodRaw: job.salaryPeriod ?? null,
        remoteHint: true,
        postedAt:
          typeof job.pubDate === "number" && job.pubDate > 0
            ? new Date(job.pubDate * 1000)
            : null,
      } satisfies RawPosting;
    });
}

/** Himalayas: remote roles with explicit country restrictions. */
export class HimalayasSource implements JobSource {
  readonly id = "himalayas";
  readonly displayName = "Himalayas";
  readonly canonicalPriority = 20;
  readonly isSample = false;
  readonly attribution = {
    text: "Jobs from Himalayas",
    url: "https://himalayas.app",
  };

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    if (!criteria.includeRemote) return [];

    // The API caps a page at 20 regardless of what `limit` asks for, and the
    // feed is six figures deep, so one request is not a source. Walk a few
    // pages newest-first and stop at the freshness cutoff like Arbeitnow.
    const collected: HimalayasJob[] = [];
    for (let page = 0; page < PIPELINE_LIMITS.maxPagesPerSource * 2; page++) {
      const body = await fetchJson<{ jobs?: HimalayasJob[] }>(
        `${ENDPOINT}?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`,
      );
      const batch = body.jobs ?? [];
      if (batch.length === 0) break;
      collected.push(...batch);
      if (criteria.limit && collected.length >= criteria.limit) break;
    }

    let postings = parseHimalayas(collected);

    if (criteria.postedAfter) {
      const cutoff = criteria.postedAfter;
      postings = postings.filter((p) => !p.postedAt || p.postedAt >= cutoff);
    }
    return postings;
  }
}
