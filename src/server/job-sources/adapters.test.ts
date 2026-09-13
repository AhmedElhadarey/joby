import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import arbeitnowResponse from "./__fixtures__/arbeitnow.json";
import ashbyResponse from "./__fixtures__/ashby.json";
import greenhouseResponse from "./__fixtures__/greenhouse.json";
import leverResponse from "./__fixtures__/lever.json";
import { parseArbeitnow } from "./arbeitnow";
import { parseAshby } from "./ashby";
import { parseGreenhouse } from "./greenhouse";
import { parseLever } from "./lever";
import { stripHtml } from "./normalize";
import { parseWwr } from "./wwr";

/**
 * Every fixture is a trimmed copy of a real response, so these fail when a
 * board changes shape — which is the only warning we would otherwise get.
 */
const board = (boardToken: string, companyName: string) => ({
  provider: "x",
  boardToken,
  companyName,
});

const plausibleDate = (date: Date | null | undefined) => {
  expect(date).toBeInstanceOf(Date);
  const year = date!.getUTCFullYear();
  expect(year).toBeGreaterThan(2015);
  expect(year).toBeLessThan(2100);
};

describe("parseArbeitnow", () => {
  const postings = parseArbeitnow(arbeitnowResponse.data);

  it("reads created_at as seconds", () => {
    plausibleDate(postings[0].postedAt);
  });

  it("keeps the slug as the identity and a usable link", () => {
    expect(postings[0].externalId).toMatch(/\S/);
    expect(postings[0].sourceUrl).toMatch(/^https:\/\//);
  });
});

describe("parseGreenhouse", () => {
  const postings = parseGreenhouse(
    greenhouseResponse.jobs,
    board("stripe", "Stripe"),
  );

  it("decodes the double-encoded description", () => {
    // Greenhouse ships `&lt;h2&gt;` rather than `<h2>`. Strip-then-decode
    // leaves literal tag text in the description the model has to read.
    const text = stripHtml(postings[0].description);
    expect(text).not.toMatch(/&lt;|&gt;/);
    expect(text).not.toMatch(/<h[1-6]>|<\/p>/);
  });

  it("carries the ATS identity that makes cross-posting detectable", () => {
    expect(postings[0].atsIdentity).toMatchObject({
      provider: "greenhouse",
      boardToken: "stripe",
    });
  });
});

describe("parseLever", () => {
  const postings = parseLever(leverResponse, board("spotify", "Spotify"));

  it("reads createdAt as milliseconds", () => {
    // The aggregators use seconds and Lever uses milliseconds; multiplying
    // here would date every posting to the year 58,000.
    plausibleDate(postings[0].postedAt);
  });

  it("keeps the requirements, which live outside `description`", () => {
    const withLists = leverResponse.find((p) => (p.lists?.length ?? 0) > 0);
    if (!withLists) return;
    const posting = postings.find((p) => p.externalId.endsWith(withLists.id!))!;
    expect(posting.description.length).toBeGreaterThan(
      (withLists.description ?? "").length,
    );
  });
});

describe("parseAshby", () => {
  const postings = parseAshby(ashbyResponse.jobs, board("ramp", "Ramp"));

  it("drops unlisted postings", () => {
    const unlisted = ashbyResponse.jobs.filter((j) => j.isListed === false);
    expect(postings).toHaveLength(ashbyResponse.jobs.length - unlisted.length);
  });

  it("trims titles that arrive with leading space", () => {
    for (const posting of postings) {
      expect(posting.title).toBe(posting.title.trim());
      expect(posting.title.length).toBeGreaterThan(0);
    }
  });
});

describe("parseWwr", () => {
  const xml = readFileSync(
    join(__dirname, "__fixtures__", "wwr.xml"),
    "utf8",
  );
  const postings = parseWwr(xml);

  it("splits the company off the front of the title", () => {
    // Feed titles are "Company: Role"; without the split every job is
    // attributed to a company called the whole string.
    expect(postings.length).toBeGreaterThan(0);
    for (const posting of postings) {
      expect(posting.title).not.toContain(posting.companyName + ":");
      expect(posting.companyName).not.toContain(":");
    }
  });

  it("keeps the region, which is the eligibility statement", () => {
    // "Anywhere in the World" vs "USA Only" is the only place WWR says who
    // may hold the job, and the remote-scope classifier reads it.
    const regions = postings.map((p) => p.locationRaw).join(" ");
    expect(regions).toMatch(/\S/);
  });

  it("marks every posting remote", () => {
    expect(postings.every((p) => p.remoteHint === true)).toBe(true);
  });
});
