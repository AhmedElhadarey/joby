import { PIPELINE_LIMITS } from "@/config/scoring";

import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";

const ENDPOINT = "https://www.arbeitnow.com/api/job-board-api";

interface ArbeitnowEntry {
  slug?: string;
  company_name?: string;
  title?: string;
  description?: string;
  remote?: boolean;
  url?: string;
  tags?: string[];
  job_types?: string[];
  location?: string;
  /** Unix seconds. */
  created_at?: number;
}

interface ArbeitnowPage {
  data?: ArbeitnowEntry[];
  links?: { next?: string | null };
}

export function parseArbeitnow(entries: ArbeitnowEntry[]): RawPosting[] {
  return entries
    .filter((e) => e.slug && e.title && e.company_name)
    .map((entry) => ({
      sourceId: "arbeitnow",
      externalId: entry.slug!,
      sourceUrl: entry.url ?? `https://www.arbeitnow.com/jobs/${entry.slug}`,
      title: entry.title!.trim(),
      description: entry.description ?? "",
      companyName: entry.company_name!.trim(),
      locationRaw: entry.location?.trim() || null,
      employmentTypeRaw: entry.job_types?.[0] ?? null,
      remoteHint: entry.remote ?? null,
      // Seconds, like RemoteOK. Treating it as milliseconds dates everything
      // to 1970 and the freshness filter then discards the feed.
      postedAt:
        typeof entry.created_at === "number" && entry.created_at > 0
          ? new Date(entry.created_at * 1000)
          : null,
    }));
}

/**
 * Arbeitnow: a paginated dump, 250 postings a page, updated hourly.
 *
 * It already aggregates Greenhouse, SmartRecruiters and Recruitee boards, which
 * is why its canonical priority is low — when the same role also arrives from a
 * company's own ATS, that URL should win.
 */
export class ArbeitnowSource implements JobSource {
  readonly id = "arbeitnow";
  readonly displayName = "Arbeitnow";
  readonly canonicalPriority = 15;
  readonly isSample = false;
  readonly attribution = {
    text: "Jobs from Arbeitnow",
    url: "https://www.arbeitnow.com",
  };

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const collected: RawPosting[] = [];

    // Pages are ordered newest first, so the walk stops as soon as it reaches
    // postings older than the caller cares about rather than reading the lot.
    for (let page = 1; page <= PIPELINE_LIMITS.maxPagesPerSource; page++) {
      const body = await fetchJson<ArbeitnowPage>(`${ENDPOINT}?page=${page}`);
      const batch = parseArbeitnow(body.data ?? []);
      if (batch.length === 0) break;

      collected.push(...batch);

      const oldest = batch[batch.length - 1]?.postedAt;
      if (criteria.postedAfter && oldest && oldest < criteria.postedAfter) break;
      if (!body.links?.next) break;
      if (criteria.limit && collected.length >= criteria.limit) break;
    }

    let postings = collected;
    if (criteria.postedAfter) {
      const cutoff = criteria.postedAfter;
      postings = postings.filter((p) => !p.postedAt || p.postedAt >= cutoff);
    }
    postings = postings.filter((p) =>
      p.remoteHint ? criteria.includeRemote : criteria.includeOnsite,
    );

    return criteria.limit ? postings.slice(0, criteria.limit) : postings;
  }
}
