import { decodeHtmlEntities } from "./normalize";
import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";
import type { WatchlistBoard } from ".";

interface GreenhouseJob {
  id?: number;
  title?: string;
  /** HTML, but entity-encoded: `&lt;h2&gt;` rather than `<h2>`. */
  content?: string;
  absolute_url?: string;
  location?: { name?: string };
  first_published?: string;
  updated_at?: string;
  company_name?: string;
}

export function parseGreenhouse(
  jobs: GreenhouseJob[],
  board: WatchlistBoard,
): RawPosting[] {
  return jobs
    .filter((job) => job.id !== undefined && job.title)
    .map((job) => {
      const posted = job.first_published ?? job.updated_at;
      const date = posted ? new Date(posted) : null;
      return {
        sourceId: "greenhouse",
        externalId: `${board.boardToken}:${job.id}`,
        sourceUrl:
          job.absolute_url ??
          `https://job-boards.greenhouse.io/${board.boardToken}/jobs/${job.id}`,
        title: job.title!.trim(),
        // Decoded here rather than in the shared normalizer: `stripHtml` must
        // keep treating `&lt;team&gt;` in ordinary prose as the text "<team>",
        // and only Greenhouse ships markup that is encoded twice over.
        description: decodeHtmlEntities(job.content ?? ""),
        companyName: job.company_name?.trim() || board.companyName,
        locationRaw: job.location?.name?.trim() || null,
        remoteHint: null,
        postedAt: date && !Number.isNaN(date.getTime()) ? date : null,
        atsIdentity: {
          provider: "greenhouse",
          boardToken: board.boardToken,
          jobId: String(job.id),
        },
      } satisfies RawPosting;
    });
}

/**
 * Greenhouse, one company board at a time.
 *
 * There is no cross-company search: the public API is keyed on a board token
 * you must already have, which is why this source is driven by a watchlist.
 */
export class GreenhouseSource implements JobSource {
  readonly id = "greenhouse";
  readonly displayName = "Greenhouse (company boards)";
  // A company's own ATS is the canonical home of a role; aggregators are not.
  readonly canonicalPriority = 100;
  readonly isSample = false;

  constructor(private readonly boards: WatchlistBoard[]) {}

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const collected: RawPosting[] = [];

    for (const board of this.boards) {
      // One failing board must not cost the others their results.
      try {
        const body = await fetchJson<{ jobs?: GreenhouseJob[] }>(
          `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board.boardToken)}/jobs?content=true`,
        );
        collected.push(...parseGreenhouse(body.jobs ?? [], board));
      } catch (error) {
        console.warn(
          `[greenhouse] ${board.boardToken}: ${error instanceof Error ? error.message : String(error)}`,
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
