import type { EmploymentType } from "@/server/domain/types";

/** What a source is asked to look for. */
export interface SearchCriteria {
  /** Phrasings from the career-positioning agent, used verbatim. */
  queries: string[];
  /** ISO codes the candidate could work from. */
  countries: string[];
  includeRemote: boolean;
  includeOnsite: boolean;
  employmentTypes: EmploymentType[];
  /** Ignore anything older than this. */
  postedAfter?: Date;
  limit?: number;
}

/** A posting as the source hands it over, before normalization. */
export interface RawPosting {
  sourceId: string;
  /** The source's own identifier. The strongest deduplication signal. */
  externalId: string;
  sourceUrl: string;
  title: string;
  /** May be HTML. The normalizer strips it. */
  description: string;
  companyName: string;
  companyWebsite?: string | null;
  locationRaw?: string | null;
  employmentTypeRaw?: string | null;
  salaryRaw?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  /**
   * The source's own word for the period — "hourly", "annual", "monthly".
   * Without it a rate of 23.52 gets stored as a yearly salary.
   */
  salaryPeriodRaw?: string | null;
  remoteHint?: boolean | null;
  postedAt?: Date | null;
  /** ATS board token where known; lets dedup recognise cross-posted roles. */
  atsIdentity?: { provider: string; boardToken: string; jobId: string } | null;
}

/**
 * A source of Postings.
 *
 * The fixture corpus, an aggregator feed and a company's ATS board all
 * implement this. Adding a source is one file plus a registry entry; nothing
 * downstream changes.
 */
export interface JobSource {
  readonly id: string;
  readonly displayName: string;
  /** Rendered on the job card where the source's terms require it. */
  readonly attribution?: { text: string; url: string };
  /** Precedence when choosing an Opportunity's canonical URL. Higher wins. */
  readonly canonicalPriority: number;
  /**
   * True when this source's postings are invented. The companies and apply
   * links do not exist; the UI marks them and refuses to link out.
   */
  readonly isSample: boolean;

  search(criteria: SearchCriteria): Promise<RawPosting[]>;
  /** Fetches the full description when search returns only a summary. */
  getJobDetails?(posting: RawPosting): Promise<RawPosting>;
}

export interface SourceOutcome {
  sourceId: string;
  ok: boolean;
  count: number;
  durationMs: number;
  error?: string;
}

export interface DiscoveryResult {
  postings: RawPosting[];
  outcomes: SourceOutcome[];
}

/**
 * Runs every source, isolating failures.
 *
 * External job sites fail routinely — rate limits, outages, changed shapes. One
 * source going down must never end a search run, so each is timed out and
 * caught independently and its outcome recorded for the run log.
 */
export async function discoverFromSources(
  sources: JobSource[],
  criteria: SearchCriteria,
  timeoutMs = 30_000,
): Promise<DiscoveryResult> {
  const settled = await Promise.all(
    sources.map(async (source): Promise<{
      outcome: SourceOutcome;
      postings: RawPosting[];
    }> => {
      const started = Date.now();
      try {
        const postings = await withTimeout(
          source.search(criteria),
          timeoutMs,
          `${source.id} timed out after ${timeoutMs}ms`,
        );
        return {
          postings,
          outcome: {
            sourceId: source.id,
            ok: true,
            count: postings.length,
            durationMs: Date.now() - started,
          },
        };
      } catch (error) {
        return {
          postings: [],
          outcome: {
            sourceId: source.id,
            ok: false,
            count: 0,
            durationMs: Date.now() - started,
            error: error instanceof Error ? error.message : String(error),
          },
        };
      }
    }),
  );

  return {
    postings: settled.flatMap((s) => s.postings),
    outcomes: settled.map((s) => s.outcome),
  };
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
