import { describe, expect, it } from "vitest";

import response from "./__fixtures__/remoteok.json";
import { parseRemoteOk } from "./remoteok";

/**
 * The fixture is a trimmed copy of a real response, so these assertions fail
 * if RemoteOK changes shape — which is the point.
 */
describe("parseRemoteOk", () => {
  const postings = parseRemoteOk(response);

  it("drops the legal notice that leads the feed", () => {
    // It is an element of the same array as the jobs, and has no position or
    // company, so treating it as a posting yields a nameless job at the top.
    expect(response).toHaveLength(6);
    expect(postings).toHaveLength(5);
    expect(postings.map((p) => p.title)).not.toContain(undefined);
  });

  it("reads epoch as seconds, not milliseconds", () => {
    // `new Date(epoch)` without the ×1000 dates every posting to 1970 and the
    // freshness filter then throws the whole feed away.
    const posted = postings[0].postedAt!;
    expect(posted.getUTCFullYear()).toBeGreaterThan(2020);
    expect(posted.getUTCFullYear()).toBeLessThan(2100);
  });

  it("marks everything remote and keeps the location as the narrowing", () => {
    expect(postings.every((p) => p.remoteHint === true)).toBe(true);
  });

  it("labels a salary with the currency the feed omits", () => {
    const withSalary = postings.find((p) => p.salaryMin !== null);
    if (withSalary) expect(withSalary.salaryCurrency).toBe("USD");
  });

  it("gives every posting an id and a link", () => {
    for (const posting of postings) {
      expect(posting.externalId).toMatch(/\S/);
      expect(posting.sourceUrl).toMatch(/^https?:\/\//);
      expect(posting.companyName).toMatch(/\S/);
    }
  });
});
