import { describe, expect, it } from "vitest";

import { aCandidate, anOpportunity, preferences, skill } from "@/test/builders";

import {
  detectHardRequirements,
  evaluateHardRequirements,
} from "./hard-requirements";

describe("detectHardRequirements", () => {
  it("detects US citizenship", () => {
    const found = detectHardRequirements(
      "US citizenship is required for this position.",
    );
    expect(found).toHaveLength(1);
    expect(found[0].kind).toBe("CITIZENSHIP");
    expect(found[0].parameters.country).toBe("US");
  });

  it("detects a security clearance", () => {
    const found = detectHardRequirements(
      "An active security clearance is required at the Secret level.",
    );
    expect(found.map((r) => r.kind)).toContain("SECURITY_CLEARANCE");
  });

  it("detects a location restriction", () => {
    const found = detectHardRequirements(
      "Must be located in the United States to be considered.",
    );
    expect(found[0].kind).toBe("LOCATION");
    expect(found[0].parameters.country).toBe("US");
  });

  it("detects a years-with-a-named-technology requirement", () => {
    const found = detectHardRequirements(
      "10+ years experience with Kotlin is required. This is a hard requirement.",
    );
    const years = found.find((r) => r.kind === "YEARS_OF_EXPERIENCE");
    expect(years).toBeDefined();
    expect(years?.parameters.years).toBe(10);
    expect(String(years?.parameters.skill)).toMatch(/kotlin/i);
  });

  it("detects a native-language requirement", () => {
    const found = detectHardRequirements(
      "Native German is required for this role, as you will work with German-speaking clients.",
    );
    const language = found.find((r) => r.kind === "LANGUAGE");
    expect(language?.parameters.language).toBe("german");
    expect(language?.parameters.native).toBe(true);
  });

  it("ignores a desirable phrased as a preference", () => {
    // "Nice to have" is not a hard requirement, and treating it as one would
    // wrongly exclude jobs.
    const found = detectHardRequirements(
      "Nice to have: some experience with Kubernetes would be a plus.",
    );
    expect(found).toHaveLength(0);
  });
});

describe("evaluateHardRequirements", () => {
  it("excludes a role requiring citizenship the candidate does not have", () => {
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements("US citizenship is required."),
      }),
      aCandidate({ country: "EG" }),
      preferences(),
    );

    expect(result.excluded).toBe(true);
    expect(result.criticalMissing).toHaveLength(1);
  });

  it("excludes a role requiring a security clearance", () => {
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements(
          "An active security clearance is required.",
        ),
      }),
      aCandidate(),
      preferences(),
    );
    expect(result.excluded).toBe(true);
  });

  it("penalises but does not exclude a missing mandatory technology", () => {
    // The spec's own case: the candidate has one stack and the job mandates
    // another. That is a heavy penalty, not a legal impossibility.
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements(
          "10+ years experience with Kotlin is required.",
        ),
      }),
      aCandidate(),
      preferences(),
    );

    expect(result.excluded).toBe(false);
    expect(result.penalty).toBeGreaterThan(0);
    expect(result.missing).toHaveLength(1);
  });

  it("passes a years requirement the candidate meets", () => {
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements(
          "3+ years experience with Selenium is required.",
        ),
      }),
      aCandidate({ skills: [skill("Selenium", "PRIMARY", 5)] }),
      preferences(),
    );

    expect(result.excluded).toBe(false);
    expect(result.penalty).toBe(0);
  });

  it("treats an unstated duration as unknown, not as failure", () => {
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements(
          "5+ years experience with Playwright is required.",
        ),
      }),
      // Skill held, duration not stated on the CV.
      aCandidate({ skills: [skill("Playwright", "PRIMARY")] }),
      preferences(),
    );

    expect(result.verdicts[0].met).toBeNull();
    expect(result.excluded).toBe(false);
    // Nudged, not punished.
    expect(result.penalty).toBeLessThan(10);
  });

  it("fails a native-language requirement the candidate does not meet", () => {
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements("Native German is required."),
      }),
      aCandidate(),
      preferences(),
    );
    expect(result.penalty).toBeGreaterThan(0);
    expect(result.excluded).toBe(false);
  });

  it("does not exclude a no-sponsorship role from a candidate who needs no sponsorship", () => {
    // Found on a live full-stack feed: "We do not provide visa assistance"
    // names no country, so the old rule compared the candidate's country with
    // an empty string and excluded everyone, including candidates who are
    // already authorised and need nothing.
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements(
          "We do not provide visa assistance, and our cooperation model does not include benefits.",
        ),
      }),
      aCandidate({ country: "EG" }),
      preferences({ requiresVisaSponsorship: false }),
    );

    expect(result.excluded).toBe(false);
    expect(result.verdicts[0].met).toBe(true);
  });

  it("excludes a no-sponsorship role from a candidate who needs sponsorship", () => {
    const result = evaluateHardRequirements(
      anOpportunity({
        requirements: detectHardRequirements(
          "We do not offer visa sponsorship or assistance.",
        ),
      }),
      aCandidate({ country: "EG" }),
      preferences({ requiresVisaSponsorship: true }),
    );

    expect(result.excluded).toBe(true);
    expect(result.verdicts[0].met).toBe(false);
  });
});
