import { describe, expect, it } from "vitest";

import { FIXTURE_POSTINGS } from "@/server/job-sources/fixtures";
import { normalizePosting } from "@/server/job-sources/normalize";

import { groupPostings } from "./dedupe";

const SOURCE_PRIORITY = { "fixture-ats": 100, "fixture-aggregator": 10 };

describe("deduplication", () => {
  it("collapses the same Greenhouse role reached by two different URLs", () => {
    // The spec's scenario. Both postings are the same job: one direct from the
    // ATS, one via an aggregator that syndicates it.
    const direct = FIXTURE_POSTINGS.find(
      (p) => p.externalId === "gh-northwind-4417",
    )!;
    const viaAggregator = FIXTURE_POSTINGS.find(
      (p) => p.externalId === "arb-88213",
    )!;

    expect(direct.sourceUrl).not.toBe(viaAggregator.sourceUrl);

    const groups = groupPostings(
      [direct, viaAggregator].map(normalizePosting),
      { sourcePriority: SOURCE_PRIORITY },
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].postings).toHaveLength(2);
    expect(groups[0].matchedBy).toBe("ats-identity");
  });

  it("prefers the ATS URL over the aggregator URL as canonical", () => {
    const postings = FIXTURE_POSTINGS.filter((p) =>
      ["gh-northwind-4417", "arb-88213"].includes(p.externalId),
    ).map(normalizePosting);

    const [group] = groupPostings(postings, { sourcePriority: SOURCE_PRIORITY });

    expect(group.canonicalUrl).toContain("greenhouse.io");
    expect(group.canonicalUrl).not.toContain("arbeitnow");
  });

  it("strips tracking parameters when canonicalising", () => {
    const viaAggregator = normalizePosting(
      FIXTURE_POSTINGS.find((p) => p.externalId === "arb-88213")!,
    );
    expect(viaAggregator.raw.sourceUrl).toContain("utm_source");
    expect(viaAggregator.canonicalUrl).not.toContain("utm_source");
    expect(viaAggregator.canonicalUrl).not.toContain("utm_medium");
  });

  it("keeps genuinely different roles apart", () => {
    const groups = groupPostings(FIXTURE_POSTINGS.map(normalizePosting), {
      sourcePriority: SOURCE_PRIORITY,
    });

    // One fewer group than postings: exactly one duplicate pair in the corpus.
    expect(groups).toHaveLength(FIXTURE_POSTINGS.length - 1);
    const companies = groups.map((g) => g.primary.normalizedCompanyName);
    expect(new Set(companies).size).toBeGreaterThan(5);
  });

  it("merges a remote role whose sources describe eligibility differently", () => {
    // The same Lemon.io role arrived from WWR as "Anywhere in the World" and
    // from Remotive as "LATAM, Europe, USA, Canada, APAC". Both are remote, and
    // the differing location field is not a different opening.
    const base = {
      sourceId: "wwr",
      externalId: "lemon-1",
      sourceUrl: "https://weworkremotely.com/remote-jobs/lemon-1",
      title: "Senior React Full-stack Developer",
      description: "React and Node.js across client projects.",
      companyName: "Lemon.io",
      locationRaw: "Anywhere in the World",
      remoteHint: true,
    };
    const viaRemotive = {
      ...base,
      sourceId: "remotive",
      externalId: "lemon-2",
      sourceUrl: "https://remotive.com/remote-jobs/lemon-2",
      description: "React and Node.js across client projects, with clients in LATAM and Europe.",
      locationRaw: "LATAM, Europe, USA, Canada, APAC",
    };

    const groups = groupPostings(
      [base, viaRemotive].map(normalizePosting),
      { sourcePriority: { wwr: 20, remotive: 20 } },
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].postings).toHaveLength(2);
  });

  it("merges transitively across different identity signals", () => {
    // A shares an ATS id with B; B shares a content hash with C. All three are
    // one role, which pairwise comparison would miss.
    const base = FIXTURE_POSTINGS.find(
      (p) => p.externalId === "gh-northwind-4417",
    )!;

    const sameAts = { ...base, externalId: "other-1", sourceUrl: "https://x.example/1" };
    const sameContent = {
      ...base,
      externalId: "other-2",
      sourceUrl: "https://y.example/2",
      atsIdentity: null,
    };

    const groups = groupPostings(
      [base, sameAts, sameContent].map(normalizePosting),
      { sourcePriority: SOURCE_PRIORITY },
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].postings).toHaveLength(3);
  });
});
