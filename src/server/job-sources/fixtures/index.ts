import { tokenize } from "@/server/matching/relevance";

import type { JobSource, RawPosting, SearchCriteria } from "../types";
import { FIXTURE_POSTINGS } from "./corpus";

/**
 * Serves the development corpus through the real `JobSource` interface.
 *
 * This is an implementation, not a mock: the pipeline cannot tell it apart from
 * an HTTP-backed source, so everything downstream — normalization, dedup,
 * scoring, storage — is exercised for real. Live adapters replace it without
 * anything else changing.
 */
export class FixtureJobSource implements JobSource {
  readonly canonicalPriority: number;
  /** Everything in the corpus is invented. See the `isSample` contract. */
  readonly isSample = true;

  constructor(
    readonly id: string,
    readonly displayName: string,
    private readonly postings: RawPosting[],
    canonicalPriority: number,
    readonly attribution?: { text: string; url: string },
  ) {
    this.canonicalPriority = canonicalPriority;
  }

  search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const mine = this.postings.filter((p) => p.sourceId === this.id);

    const queryTerms = new Set(criteria.queries.flatMap((q) => tokenize(q)));

    const matched = mine.filter((posting) => {
      if (criteria.postedAfter && posting.postedAt) {
        if (posting.postedAt < criteria.postedAfter) return false;
      }
      const isRemote = posting.remoteHint === true;
      if (isRemote && !criteria.includeRemote) return false;
      if (!isRemote && !criteria.includeOnsite) return false;

      // No query means "everything this source has" — the pipeline's
      // deterministic filters do the narrowing.
      if (queryTerms.size === 0) return true;

      const haystack = new Set(
        tokenize(`${posting.title} ${posting.companyName}`),
      );
      for (const term of queryTerms) {
        if (haystack.has(term)) return true;
      }
      // Fall back to the body so a query naming a technology still finds it.
      const body = posting.description.toLowerCase();
      return [...queryTerms].some((term) => body.includes(term));
    });

    return Promise.resolve(
      criteria.limit ? matched.slice(0, criteria.limit) : matched,
    );
  }
}

export function createFixtureSources(): JobSource[] {
  return [
    new FixtureJobSource(
      "fixture-ats",
      "Company ATS boards (fixture)",
      FIXTURE_POSTINGS,
      // A company's own ATS outranks an aggregator for the canonical link.
      100,
    ),
    new FixtureJobSource(
      "fixture-aggregator",
      "Aggregator feeds (fixture)",
      FIXTURE_POSTINGS,
      10,
      {
        text: "Fixture aggregator — stands in for RemoteOK, Arbeitnow and We Work Remotely, all of which require attribution.",
        url: "https://example.invalid/attribution",
      },
    ),
  ];
}

export { FIXTURE_POSTINGS } from "./corpus";
