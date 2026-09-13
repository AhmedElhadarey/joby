import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";

const ENDPOINT = "https://remotive.com/api/remote-jobs";

interface RemotiveJob {
  id?: number;
  url?: string;
  title?: string;
  company_name?: string;
  description?: string;
  job_type?: string;
  publication_date?: string;
  /** "Worldwide", "EMEA", "USA Only", "UK, Germany" — the eligibility rule. */
  candidate_required_location?: string;
  salary?: string;
  tags?: string[];
}

export function parseRemotive(jobs: RemotiveJob[]): RawPosting[] {
  return jobs
    .filter((job) => job.id !== undefined && job.title && job.company_name)
    .map((job) => {
      const posted = job.publication_date ? new Date(job.publication_date) : null;
      return {
        sourceId: "remotive",
        externalId: String(job.id),
        sourceUrl: job.url ?? `https://remotive.com/remote-jobs/${job.id}`,
        title: job.title!.trim(),
        description: job.description ?? "",
        companyName: job.company_name!.trim(),
        // The whole reason this source is here: it states who may hold the
        // role. Most feeds leave that unsaid, which makes every posting
        // "eligibility unclear" for a candidate outside the US or the EU.
        locationRaw: job.candidate_required_location?.trim() || null,
        employmentTypeRaw: job.job_type ?? null,
        salaryRaw: job.salary?.trim() || null,
        remoteHint: true,
        postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : null,
      } satisfies RawPosting;
    });
}

/**
 * Remotive: remote roles that say which countries may apply.
 *
 * Their terms ask for attribution, and the feed itself carries a legal notice
 * to that effect alongside the jobs.
 */
export class RemotiveSource implements JobSource {
  readonly id = "remotive";
  readonly displayName = "Remotive";
  readonly canonicalPriority = 20;
  readonly isSample = false;
  readonly attribution = {
    text: "Jobs from Remotive",
    url: "https://remotive.com",
  };

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    if (!criteria.includeRemote) return [];

    const body = await fetchJson<{ jobs?: RemotiveJob[] }>(
      `${ENDPOINT}?limit=${criteria.limit ?? 200}`,
    );
    let postings = parseRemotive(body.jobs ?? []);

    if (criteria.postedAfter) {
      const cutoff = criteria.postedAfter;
      postings = postings.filter((p) => !p.postedAt || p.postedAt >= cutoff);
    }
    return postings;
  }
}
