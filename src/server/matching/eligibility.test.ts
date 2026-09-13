import { describe, expect, it } from "vitest";

import { aCandidate, anOpportunity, preferences } from "@/test/builders";

import { classifyRemoteScope, evaluateEligibility } from "./eligibility";

describe("remote eligibility", () => {
  it("rules out a US-only remote role for a candidate in Egypt", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteType: "REMOTE", remoteScope: "REMOTE_US_ONLY" }),
      aCandidate({ country: "EG" }),
      preferences(),
    );

    expect(result.eligibility).toBe("INELIGIBLE");
    expect(result.score).toBe(0);
    expect(result.reason).toMatch(/United States/i);
  });

  it("allows an EMEA remote role for a candidate in Egypt", () => {
    // The consequential case: Egypt is in EMEA, and treating it otherwise would
    // hide most of this candidate's best opportunities.
    const result = evaluateEligibility(
      anOpportunity({ remoteType: "REMOTE", remoteScope: "REMOTE_EMEA" }),
      aCandidate({ country: "EG" }),
      preferences(),
    );

    expect(result.eligibility).toBe("ELIGIBLE");
    expect(result.score).toBe(100);
  });

  it("rules out an EU-only remote role for a candidate in Egypt", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteType: "REMOTE", remoteScope: "REMOTE_EU_ONLY" }),
      aCandidate({ country: "EG" }),
      preferences(),
    );
    expect(result.eligibility).toBe("INELIGIBLE");
  });

  it("allows a global remote role from anywhere", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteScope: "REMOTE_GLOBAL" }),
      aCandidate({ country: "EG" }),
      preferences(),
    );
    expect(result.eligibility).toBe("ELIGIBLE");
  });

  it("respects an explicit country allowlist", () => {
    const opportunity = anOpportunity({
      remoteScope: "REMOTE_SPECIFIC_COUNTRIES",
      remoteCountries: ["PL", "DE", "EG"],
    });
    expect(
      evaluateEligibility(opportunity, aCandidate({ country: "EG" }), preferences())
        .eligibility,
    ).toBe("ELIGIBLE");
    expect(
      evaluateEligibility(opportunity, aCandidate({ country: "GB" }), preferences())
        .eligibility,
    ).toBe("INELIGIBLE");
  });

  it("surfaces an unstated remote scope as unclear rather than hiding it", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteScope: "REMOTE_UNKNOWN" }),
      aCandidate(),
      preferences(),
    );
    expect(result.eligibility).toBe("UNCLEAR");
    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThan(100);
  });

  it("honours the candidate switching remote roles off", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteScope: "REMOTE_GLOBAL" }),
      aCandidate(),
      preferences({ remoteJobsEnabled: false }),
    );
    expect(result.eligibility).toBe("INELIGIBLE");
  });
});

describe("onsite and relocation", () => {
  it("treats a role in the candidate's own country as fully eligible", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteType: "ONSITE", country: "EG", city: "Cairo" }),
      aCandidate({ country: "EG" }),
      preferences(),
    );
    expect(result.eligibility).toBe("ELIGIBLE");
    expect(result.requiresRelocation).toBe(false);
    expect(result.score).toBe(100);
  });

  it("treats a Gulf onsite role as fully eligible, without demanding an explicit sponsorship line", () => {
    // Sponsorship is the regional norm in the GCC, so postings routinely omit
    // it. Penalising that silence would down-rank the most winnable roles.
    const result = evaluateEligibility(
      anOpportunity({ remoteType: "ONSITE", country: "AE", city: "Dubai" }),
      aCandidate({ country: "EG" }),
      preferences({ willingToRelocate: true }),
    );

    expect(result.eligibility).toBe("ELIGIBLE");
    expect(result.score).toBe(100);
    expect(result.requiresRelocation).toBe(true);
    expect(result.reason).toMatch(/relocation/i);
  });

  it("rules out a foreign onsite role when the candidate will not relocate", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteType: "ONSITE", country: "AE" }),
      aCandidate({ country: "EG" }),
      preferences({ willingToRelocate: false }),
    );
    expect(result.eligibility).toBe("INELIGIBLE");
  });

  it("is unclear about a country the candidate has not targeted", () => {
    const result = evaluateEligibility(
      anOpportunity({ remoteType: "ONSITE", country: "JP" }),
      aCandidate({ country: "EG" }),
      preferences({ willingToRelocate: true, desiredCountries: ["AE"] }),
    );
    expect(result.eligibility).toBe("UNCLEAR");
  });
});

describe("classifyRemoteScope", () => {
  it("reads US-only phrasing", () => {
    expect(
      classifyRemoteScope("This position is remote, US only.").scope,
    ).toBe("REMOTE_US_ONLY");
    expect(
      classifyRemoteScope("You must be located in the United States.").scope,
    ).toBe("REMOTE_US_ONLY");
  });

  it("reads EU-only phrasing without mistaking it for EMEA", () => {
    expect(
      classifyRemoteScope("Remote but EU only — you must reside in the European Union.")
        .scope,
    ).toBe("REMOTE_EU_ONLY");
  });

  it("reads EMEA", () => {
    expect(classifyRemoteScope("Fully remote within EMEA.").scope).toBe(
      "REMOTE_EMEA",
    );
  });

  it("reads worldwide phrasing", () => {
    expect(
      classifyRemoteScope("We work from anywhere in the world.").scope,
    ).toBe("REMOTE_GLOBAL");
  });

  it("returns UNKNOWN rather than guessing", () => {
    expect(
      classifyRemoteScope("We are a remote team and love async work.").scope,
    ).toBe("REMOTE_UNKNOWN");
  });

  it("prefers the specific restriction over the generic remote phrasing", () => {
    // "fully remote" and "US only" in one posting must resolve to US only.
    expect(
      classifyRemoteScope(
        "This is a fully remote position. Remote — US only. Work from anywhere in the country.",
      ).scope,
    ).toBe("REMOTE_US_ONLY");
  });
});

describe("eligibility labels as live boards actually write them", () => {
  /**
   * Every one of these classified UNKNOWN before, which is why 1,604 of 1,641
   * live postings told an Egypt-based candidate "eligibility unclear". The
   * strings are taken verbatim from Remotive and Himalayas responses.
   */
  const CASES: Array<[string, string]> = [
    ["Worldwide", "REMOTE_GLOBAL"],
    ["Anywhere in the World", "REMOTE_GLOBAL"],
    ["Europe", "REMOTE_EU_ONLY"],
    ["USA", "REMOTE_US_ONLY"],
    ["USA, Canada, USA timezones", "REMOTE_US_ONLY"],
    ["Europe, EMEA, UK, Germany, France, European timezones", "REMOTE_EMEA"],
    ["LATAM, Europe, USA, Canada, APAC", "REMOTE_SPECIFIC_COUNTRIES"],
    ["Sweden", "REMOTE_SPECIFIC_COUNTRIES"],
  ];

  it.each(CASES)("%s is %s", (label, expected) => {
    expect(classifyRemoteScope(label).scope).toBe(expected);
  });

  it("keeps reading a restriction written in words, not as a country list", () => {
    // "Remote (US only)" is short enough to be a label, but the "only" is the
    // whole meaning — dropping to a one-item allowlist would lose it.
    expect(classifyRemoteScope("Remote (US only)").scope).toBe(
      "REMOTE_US_ONLY",
    );
  });

  it("does not read a sentence about a market as an eligibility rule", () => {
    // "Europe" alone means the role is open in Europe. In a paragraph it
    // usually means the company sells there, and treating that as a rule
    // would wrongly exclude everyone outside it.
    expect(
      classifyRemoteScope(
        "We serve customers across Europe and are growing fast. Our team is fully distributed.",
      ).scope,
    ).toBe("REMOTE_UNKNOWN");
  });

  it("names the countries rather than picking one as the scope", () => {
    expect(
      classifyRemoteScope("LATAM, Europe, USA, Canada, APAC").countries,
    ).toEqual(expect.arrayContaining(["US", "CA"]));
  });
});
