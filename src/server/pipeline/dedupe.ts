import type { NormalizedPosting } from "@/server/job-sources/normalize";

/**
 * Deduplication.
 *
 * The same role is routinely advertised in several places — Arbeitnow
 * aggregates from Greenhouse and SmartRecruiters while we also poll those
 * boards directly, so duplicates arrive on the very first run. Grouping happens
 * here rather than in a query, so that expensive analysis runs once per role
 * (ADR-0001).
 */

export interface OpportunityGroup {
  /** Stable identity for the group, derived from the strongest signal found. */
  key: string;
  postings: NormalizedPosting[];
  /** The posting whose fields represent the group. Highest source priority. */
  primary: NormalizedPosting;
  /** Chosen by source precedence: a company's ATS beats an aggregator. */
  canonicalUrl: string;
  /** Which rule matched, for the run log and for debugging a bad merge. */
  matchedBy: "ats-identity" | "canonical-url" | "content-hash" | "company-title";
}

export interface DedupeOptions {
  /** sourceId → precedence. Higher wins the canonical URL. */
  sourcePriority: Record<string, number>;
}

/**
 * Identity keys for one posting, strongest first.
 *
 * ATS identity is definitive: two links to Greenhouse board `acme` job `12345`
 * are the same job whatever route found them. Company-plus-title is the
 * weakest and deliberately last, because two genuinely different openings can
 * share a title at one company.
 */
function identityKeys(posting: NormalizedPosting): Array<{
  key: string;
  matchedBy: OpportunityGroup["matchedBy"];
}> {
  const keys: Array<{ key: string; matchedBy: OpportunityGroup["matchedBy"] }> = [];

  if (posting.raw.atsIdentity) {
    const { provider, boardToken, jobId } = posting.raw.atsIdentity;
    keys.push({
      key: `ats:${provider}:${boardToken}:${jobId}`.toLowerCase(),
      matchedBy: "ats-identity",
    });
  }

  keys.push({
    key: `url:${posting.canonicalUrl.toLowerCase()}`,
    matchedBy: "canonical-url",
  });

  keys.push({
    key: `hash:${posting.contentHash}`,
    matchedBy: "content-hash",
  });

  /**
   * Country is not identity for a remote role. Aggregators describe the same
   * remote job as "Worldwide" on one feed and a list of allowed countries on
   * another; parseLocation then reads a country from that list, and the pair
   * never merges. Two copies of one role, one of them wrongly ineligible, is
   * exactly the duplicate this rule exists to catch.
   */
  const locationKey =
    posting.remoteType === "REMOTE" ? "remote" : (posting.country ?? "");
  keys.push({
    key: `ct:${posting.normalizedCompanyName}|${posting.normalizedTitle}|${locationKey}`,
    matchedBy: "company-title",
  });

  return keys;
}

/**
 * Groups postings into Opportunities using union-find over identity keys.
 *
 * Transitivity matters: if A and B share an ATS id, and B and C share a
 * content hash, all three are one role. Pairwise comparison would miss that,
 * and would also be quadratic.
 */
export function groupPostings(
  postings: NormalizedPosting[],
  options: DedupeOptions,
): OpportunityGroup[] {
  const parent = new Map<number, number>();
  const find = (i: number): number => {
    let root = i;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    let cursor = i;
    while (parent.get(cursor) !== root) {
      const next = parent.get(cursor) ?? root;
      parent.set(cursor, root);
      cursor = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  };

  postings.forEach((_, index) => parent.set(index, index));

  const keyOwner = new Map<string, number>();
  const strengthByIndex = new Map<number, OpportunityGroup["matchedBy"]>();

  postings.forEach((posting, index) => {
    for (const { key, matchedBy } of identityKeys(posting)) {
      const existing = keyOwner.get(key);
      if (existing === undefined) {
        keyOwner.set(key, index);
        continue;
      }
      union(existing, index);
      // Record the strongest rule that caused this merge.
      const root = find(index);
      if (!strengthByIndex.has(root)) strengthByIndex.set(root, matchedBy);
    }
  });

  const buckets = new Map<number, NormalizedPosting[]>();
  postings.forEach((posting, index) => {
    const root = find(index);
    const bucket = buckets.get(root);
    if (bucket) bucket.push(posting);
    else buckets.set(root, [posting]);
  });

  const groups: OpportunityGroup[] = [];
  for (const [root, members] of buckets) {
    const sorted = [...members].sort(
      (a, b) =>
        (options.sourcePriority[b.raw.sourceId] ?? 0) -
        (options.sourcePriority[a.raw.sourceId] ?? 0),
    );
    const primary = sorted[0];
    groups.push({
      key: `${primary.normalizedCompanyName}|${primary.normalizedTitle}|${primary.country ?? ""}`,
      postings: sorted,
      primary,
      canonicalUrl: primary.canonicalUrl,
      matchedBy: strengthByIndex.get(root) ?? "company-title",
    });
  }

  return groups;
}
