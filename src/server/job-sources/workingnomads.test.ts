import { describe, expect, it } from "vitest";

import response from "./__fixtures__/workingnomads.json";
import { parseWorkingNomads } from "./workingnomads";

/**
 * The fixture is a trimmed copy of the real response, so these fail when the
 * feed changes shape — including the id moving out of the redirect URL.
 */
describe("parseWorkingNomads", () => {
  const postings = parseWorkingNomads(response);

  it("reads the id out of the redirect URL", () => {
    expect(postings[0].externalId).toBe("2087212");
    expect(postings[0].sourceUrl).toBe(
      "https://www.workingnomads.com/job/go/2087212/",
    );
  });

  it("reads pub_date as an ISO timestamp", () => {
    const posted = postings[0].postedAt!;
    expect(posted.getUTCFullYear()).toBeGreaterThan(2020);
    expect(posted.getUTCFullYear()).toBeLessThan(2100);
  });

  it("marks everything remote and keeps the location wording", () => {
    expect(postings.every((posting) => posting.remoteHint === true)).toBe(true);
    expect(postings[0].locationRaw).toMatch(/Middle East/i);
  });

  it("gives every posting an id, a link and a company", () => {
    for (const posting of postings) {
      expect(posting.externalId).toMatch(/\S/);
      expect(posting.sourceUrl).toMatch(/^https:\/\//);
      expect(posting.companyName).toMatch(/\S/);
    }
  });
});
