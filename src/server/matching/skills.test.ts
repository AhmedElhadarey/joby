import { describe, expect, it } from "vitest";

import {
  displaySkill,
  expandSkillPhrase,
  expandTitle,
  isKnownSkill,
  normalizeSkill,
  normalizeTitleText,
} from "./skills";

describe("normalizeSkill", () => {
  it("collapses aliases onto a canonical form", () => {
    expect(normalizeSkill("K8s")).toBe("kubernetes");
    expect(normalizeSkill("NodeJS")).toBe("node.js");
    expect(normalizeSkill("Postgres")).toBe("postgresql");
    expect(normalizeSkill("QA Automation")).toBe("test automation");
  });

  it("preserves punctuation that carries meaning", () => {
    expect(normalizeSkill("C++")).toBe("c++");
    expect(normalizeSkill("C#")).toBe("c#");
    expect(normalizeSkill(".NET")).toBe(".net");
    // "c" and "c++" are different skills and must not collide.
    expect(normalizeSkill("C")).not.toBe(normalizeSkill("C++"));
  });
});

describe("expandSkillPhrase", () => {
  // A model reading a CV writes phrases as the candidate wrote them, while
  // postings are matched on canonical names. Without expansion, a candidate's
  // strongest skills were reported as missing from their own CV.

  it("splits a compound phrase into every canonical skill it names", () => {
    expect(expandSkillPhrase("Salesforce Sales Cloud testing")).toContain(
      "salesforce",
    );
    expect(expandSkillPhrase("Salesforce Sales Cloud testing")).toContain(
      "sales cloud",
    );
  });

  it("recovers a canonical skill from a longer description of it", () => {
    expect(expandSkillPhrase("API integration testing")).toContain("api testing");
    expect(expandSkillPhrase("Test automation / automation frameworks")).toContain(
      "test automation",
    );
  });

  it("passes a canonical name through unchanged", () => {
    expect(expandSkillPhrase("Playwright")).toEqual(["playwright"]);
    expect(expandSkillPhrase("Kubernetes")).toEqual(["kubernetes"]);
  });

  it("keeps a genuinely novel skill rather than discarding it", () => {
    expect(expandSkillPhrase("Requirements and design document review")).toEqual([
      "requirements and design document review",
    ]);
  });

  it("does not invent a skill the phrase never mentions", () => {
    // "quality assurance/software testing" is a field. It must not become
    // "manual testing" or any other specific tool.
    const result = expandSkillPhrase("Quality assurance / software testing");
    expect(result).not.toContain("manual testing");
    expect(result).not.toContain("test automation");
  });
});

describe("isKnownSkill", () => {
  it("distinguishes a named technology from a general field", () => {
    expect(isKnownSkill("Kotlin")).toBe(true);
    expect(isKnownSkill("Playwright")).toBe(true);
    // The distinction that stopped a general experience requirement being
    // scored as a missing technology.
    expect(isKnownSkill("software quality assurance")).toBe(false);
  });
});

describe("expandTitle", () => {
  it("expands abbreviations so titles compare", () => {
    expect(expandTitle("Senior QA Engineer")).toMatch(/quality assurance/i);
    expect(expandTitle("SDET")).toMatch(/software development engineer in test/i);
  });
});

describe("normalizeTitleText", () => {
  it("folds the spellings of one role into one search string", () => {
    // The feed search used raw substrings, so searching "fullstack" missed
    // "Full Stack" and "Full-Stack" and made the feed look nearly empty.
    expect(normalizeTitleText("Fullstack Developer")).toBe("full stack developer");
    expect(normalizeTitleText("Full Stack Developer")).toBe("full stack developer");
    expect(normalizeTitleText("Full-Stack Developer")).toBe("full stack developer");
    expect(normalizeTitleText("Frontend Engineer")).toBe("front end engineer");
  });
});

describe("displaySkill", () => {
  it("uses the conventional spelling of a technology", () => {
    expect(displaySkill("javascript")).toBe("JavaScript");
    expect(displaySkill("ci/cd")).toBe("CI/CD");
    expect(displaySkill("postgresql")).toBe("PostgreSQL");
  });
});
