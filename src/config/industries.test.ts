import { describe, expect, it } from "vitest";

import {
  canonicalizeIndustries,
  classifyIndustries,
  KNOWN_INDUSTRIES,
} from "@/config/industries";

describe("classifyIndustries", () => {
  it("recognises an industry from posting prose", () => {
    expect(
      classifyIndustries("We are a payments platform serving merchants"),
    ).toContain("fintech");
  });

  it("returns nothing rather than guessing", () => {
    // A wrong industry suppresses jobs, so silence is the safe answer.
    expect(classifyIndustries("We build software for companies")).toEqual([]);
  });

  it("does not read soft-skill prose as an industry", () => {
    // An avoided industry scores zero, so "patient and detail-oriented" must
    // never tag a posting as healthcare.
    expect(classifyIndustries("You are patient and detail-oriented")).toEqual(
      [],
    );
  });

  it("does not match inside another word", () => {
    // German postings are in the corpus; "mehr" must not read as "ehr".
    expect(classifyIndustries("Wir bieten dir mehr als nur einen Job")).toEqual(
      [],
    );
  });

  it("does not read EEO boilerplate as defence work", () => {
    expect(
      classifyIndustries("Veterans and military spouses encouraged to apply"),
    ).toEqual([]);
  });
});

describe("canonicalizeIndustries", () => {
  it("maps free CV prose onto the same vocabulary a posting gets", () => {
    // The whole point: a CV saying this and a posting saying "payments
    // platform" must land on the same term or the preference never fires.
    expect(canonicalizeIndustries(["Financial Services / Payments"])).toContain(
      "fintech",
    );
  });

  it("keeps a term that is already canonical", () => {
    expect(canonicalizeIndustries(["Gambling"])).toEqual(["gambling"]);
  });

  it("keeps an unrecognised term verbatim instead of dropping it", () => {
    expect(canonicalizeIndustries(["Agritech"])).toEqual(["agritech"]);
  });
});

describe("KNOWN_INDUSTRIES", () => {
  it("is what the settings page offers the user", () => {
    expect(KNOWN_INDUSTRIES).toContain("fintech");
    expect(KNOWN_INDUSTRIES).toContain("gambling");
  });
});
