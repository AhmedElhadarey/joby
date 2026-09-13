import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";
import type { WatchlistBoard } from ".";

interface AshbyJob {
  id?: string;
  title?: string;
  descriptionHtml?: string;
  descriptionPlain?: string;
  employmentType?: string;
  location?: string;
  secondaryLocations?: Array<{ location?: string }>;
  isListed?: boolean;
  isRemote?: boolean;
  workplaceType?: string;
  publishedAt?: string;
  jobUrl?: string;
  compensation?: { compensationTierSummary?: string };
}

export function parseAshby(
  jobs: AshbyJob[],
  board: WatchlistBoard,
): RawPosting[] {
  return jobs
    // Unlisted postings are drafts or closed roles that the API still returns.
    .filter((job) => job.isListed !== false)
    .filter((job) => job.id && job.title)
    .map((job) => {
      const published = job.publishedAt ? new Date(job.publishedAt) : null;
      return {
        sourceId: "ashby",
        externalId: `${board.boardToken}:${job.id}`,
        sourceUrl:
          job.jobUrl ?? `https://jobs.ashbyhq.com/${board.boardToken}/${job.id}`,
        // Ashby titles arrive with stray leading whitespace often enough that
        // trimming is not optional — it shows up in the feed otherwise.
        title: job.title!.trim(),
        description: job.descriptionHtml ?? job.descriptionPlain ?? "",
        companyName: board.companyName,
        locationRaw:
          [job.location, ...(job.secondaryLocations ?? []).map((l) => l.location)]
            .filter((v): v is string => Boolean(v && v.trim()))
            .join(" · ") || null,
        employmentTypeRaw: job.employmentType ?? null,
        salaryRaw: job.compensation?.compensationTierSummary ?? null,
        remoteHint:
          job.isRemote ??
          (job.workplaceType ? job.workplaceType.toLowerCase() === "remote" : null),
        postedAt:
          published && !Number.isNaN(published.getTime()) ? published : null,
        atsIdentity: {
          provider: "ashby",
          boardToken: board.boardToken,
          jobId: String(job.id),
        },
      } satisfies RawPosting;
    });
}

/** Ashby, one company board at a time. */
export class AshbySource implements JobSource {
  readonly id = "ashby";
  readonly displayName = "Ashby (company boards)";
  readonly canonicalPriority = 100;
  readonly isSample = false;

  constructor(private readonly boards: WatchlistBoard[]) {}

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const collected: RawPosting[] = [];

    for (const board of this.boards) {
      try {
        const body = await fetchJson<{ jobs?: AshbyJob[] }>(
          `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board.boardToken)}?includeCompensation=true`,
        );
        collected.push(...parseAshby(body.jobs ?? [], board));
      } catch (error) {
        console.warn(
          `[ashby] ${board.boardToken}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    let postings = collected;
    if (criteria.postedAfter) {
      const cutoff = criteria.postedAfter;
      postings = postings.filter((p) => !p.postedAt || p.postedAt >= cutoff);
    }
    return criteria.limit ? postings.slice(0, criteria.limit) : postings;
  }
}
