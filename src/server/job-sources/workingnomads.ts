import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";

const ENDPOINT = "https://www.workingnomads.com/api/exposed_jobs/";

/** The endpoint has no paging or limit; keep a cold start bounded. */
const MAX_POSTINGS = 500;

interface WorkingNomadsJob {
  url?: string;
  title?: string;
  description?: string;
  company_name?: string;
  category_name?: string;
  /** Comma-separated, not an array. */
  tags?: string;
  /** Eligibility wording: "Worldwide", "USA", "Europe, ..." or a timezone. */
  location?: string;
  pub_date?: string;
}

/**
 * Turns the feed into Postings.
 *
 * Pure so the shape can be tested against a saved response. The id is in the
 * redirect URL (`/job/go/2087212/`), not a field, and `tags` is a string.
 */
export function parseWorkingNomads(jobs: WorkingNomadsJob[]): RawPosting[] {
  return jobs
    .filter((job) => job.url && job.title && job.company_name)
    .map((job) => {
      const posted = job.pub_date ? new Date(job.pub_date) : null;
      const sourceUrl = job.url!;
      return {
        sourceId: "workingnomads",
        externalId: externalIdFromUrl(sourceUrl),
        sourceUrl,
        title: job.title!.trim(),
        description: job.description ?? "",
        companyName: job.company_name!.trim(),
        // Working Nomads is remote by definition; the location field narrows
        // which remote, which is exactly what eligibility reads.
        locationRaw: job.location?.trim() || null,
        remoteHint: true,
        postedAt:
          posted && !Number.isNaN(posted.getTime()) ? posted : null,
      } satisfies RawPosting;
    });
}

function externalIdFromUrl(url: string): string {
  const match = /\/job\/go\/([^/?#]+)/i.exec(url);
  return match?.[1] ?? url;
}

/**
 * Working Nomads: one request returns every current remote role.
 *
 * The feed is small and global, and its `location` field often names the
 * countries that may apply — the same evidence Remotive and Himalayas provide.
 * Attribution is required by their API terms.
 */
export class WorkingNomadsSource implements JobSource {
  readonly id = "workingnomads";
  readonly displayName = "Working Nomads";
  readonly canonicalPriority = 20;
  readonly isSample = false;
  readonly attribution = {
    text: "Jobs from Working Nomads",
    url: "https://www.workingnomads.com",
  };

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    if (!criteria.includeRemote) return [];

    const body = await fetchJson<WorkingNomadsJob[]>(ENDPOINT);
    if (!Array.isArray(body)) {
      throw new Error("Working Nomads returned something other than a list");
    }

    let postings = parseWorkingNomads(body);

    if (criteria.postedAfter) {
      const cutoff = criteria.postedAfter;
      postings = postings.filter((p) => !p.postedAt || p.postedAt >= cutoff);
    }

    // Newest first, so a bounded cold start keeps the fresh end of the feed.
    postings = postings
      .sort(
        (a, b) =>
          (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0),
      )
      .slice(0, MAX_POSTINGS);

    return criteria.limit ? postings.slice(0, criteria.limit) : postings;
  }
}
