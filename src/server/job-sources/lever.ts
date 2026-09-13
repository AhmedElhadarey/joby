import { fetchJson } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";
import type { WatchlistBoard } from ".";

interface LeverList {
  text?: string;
  content?: string;
}

interface LeverPosting {
  id?: string;
  text?: string;
  description?: string;
  lists?: LeverList[];
  additional?: string;
  categories?: { commitment?: string; location?: string; team?: string };
  country?: string;
  workplaceType?: string;
  hostedUrl?: string;
  applyUrl?: string;
  /** Milliseconds, unlike the seconds the aggregators use. */
  createdAt?: number;
}

export function parseLever(
  postings: LeverPosting[],
  board: WatchlistBoard,
): RawPosting[] {
  return postings
    .filter((p) => p.id && p.text)
    .map((posting) => ({
      sourceId: "lever",
      externalId: `${board.boardToken}:${posting.id}`,
      sourceUrl:
        posting.hostedUrl ??
        `https://jobs.lever.co/${board.boardToken}/${posting.id}`,
      title: posting.text!.trim(),
      // Lever splits a posting across three fields. Using `description` alone
      // loses the requirements, which live in `lists`, and with them most of
      // what the matcher has to work with.
      description: [
        posting.description ?? "",
        ...(posting.lists ?? []).map((list) =>
          `<h3>${list.text ?? ""}</h3>${list.content ?? ""}`,
        ),
        posting.additional ?? "",
      ]
        .filter((part) => part.trim().length > 0)
        .join("\n"),
      companyName: board.companyName,
      locationRaw:
        [posting.categories?.location, posting.country]
          .filter((v) => typeof v === "string" && v.length > 0)
          .join(", ") || null,
      employmentTypeRaw: posting.categories?.commitment ?? null,
      remoteHint: posting.workplaceType
        ? posting.workplaceType.toLowerCase() === "remote"
        : null,
      // Milliseconds here; multiplying by 1000 as the aggregators need would
      // date every Lever posting to the year 58,000.
      postedAt:
        typeof posting.createdAt === "number" && posting.createdAt > 0
          ? new Date(posting.createdAt)
          : null,
      atsIdentity: {
        provider: "lever",
        boardToken: board.boardToken,
        jobId: String(posting.id),
      },
    }));
}

/** Lever, one company board at a time. */
export class LeverSource implements JobSource {
  readonly id = "lever";
  readonly displayName = "Lever (company boards)";
  readonly canonicalPriority = 100;
  readonly isSample = false;

  constructor(private readonly boards: WatchlistBoard[]) {}

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const collected: RawPosting[] = [];

    for (const board of this.boards) {
      try {
        const body = await fetchJson<LeverPosting[] | Record<string, unknown>>(
          `https://api.lever.co/v0/postings/${encodeURIComponent(board.boardToken)}?mode=json`,
        );
        // Some tokens answer 200 with an object instead of a list. That is a
        // board that is not public, not a board with no jobs, and reporting it
        // as an empty result would hide a wrong token forever.
        if (!Array.isArray(body)) {
          throw new Error(
            `board "${board.boardToken}" did not return a posting list — check the token`,
          );
        }
        collected.push(...parseLever(body, board));
      } catch (error) {
        console.warn(
          `[lever] ${board.boardToken}: ${error instanceof Error ? error.message : String(error)}`,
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
