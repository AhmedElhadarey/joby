import { describe, expect, it } from "vitest";

import { SCORING_WEIGHTS, TOTAL_WEIGHT } from "@/config/scoring";
import { aCandidate, anOpportunity, preferences, skill } from "@/test/builders";

import { detectHardRequirements } from "./hard-requirements";
import { scoreOpportunity } from "./scorer";

describe("scoring model", () => {
  it("uses weights that total 100", () => {
    // An "overall score out of 100" is meaningless if they do not.
    expect(TOTAL_WEIGHT).toBe(100);
    expect(Object.values(SCORING_WEIGHTS).every((w) => w > 0)).toBe(true);
  });

  it("scores a well-matched, eligible role highly", () => {
    const result = scoreOpportunity(
      anOpportunity({
        remoteScope: "REMOTE_EMEA",
        requiredSkills: ["playwright", "api testing", "jira", "selenium"],
        preferredSkills: ["ci/cd"],
        minimumYearsExperience: 5,
        seniority: "SENIOR",
      }),
      aCandidate(),
      preferences(),
    );

    expect(result.overallScore).toBeGreaterThanOrEqual(70);
    expect(result.eligibility).toBe("ELIGIBLE");
    expect(["EXCEPTIONAL_MATCH", "STRONG_MATCH", "WORTH_APPLYING"]).toContain(
      result.recommendation,
    );
  });

  it("caps an ineligible role well below the display threshold", () => {
    // A technically perfect role the candidate cannot legally hold must not
    // outrank a merely good one they can.
    const result = scoreOpportunity(
      anOpportunity({
        remoteScope: "REMOTE_US_ONLY",
        requiredSkills: ["playwright", "api testing", "jira"],
      }),
      aCandidate({ country: "EG" }),
      preferences(),
    );

    expect(result.eligibility).toBe("INELIGIBLE");
    expect(result.overallScore).toBeLessThanOrEqual(25);
    expect(result.recommendation).toBe("SKIP");
    expect(result.interviewProbability).toBe("LOW");
  });

  it("applies a significant penalty when a mandatory technology is absent", () => {
    // The spec's scenario, stated in its own terms: the candidate has one
    // stack, the job mandates another.
    const base = anOpportunity({
      requiredSkills: ["playwright", "api testing"],
      minimumYearsExperience: 5,
    });
    const withMandate = anOpportunity({
      requiredSkills: ["playwright", "api testing"],
      minimumYearsExperience: 5,
      requirements: detectHardRequirements(
        "10+ years experience with Kotlin is required.",
      ),
    });

    const without = scoreOpportunity(base, aCandidate(), preferences());
    const with_ = scoreOpportunity(withMandate, aCandidate(), preferences());

    expect(with_.overallScore).toBeLessThan(without.overallScore);
    expect(without.overallScore - with_.overallScore).toBeGreaterThanOrEqual(15);
  });

  it("excludes a role behind a security clearance regardless of skill fit", () => {
    const result = scoreOpportunity(
      anOpportunity({
        requiredSkills: ["playwright", "api testing", "jira"],
        requirements: detectHardRequirements(
          "An active security clearance is required.",
        ),
      }),
      aCandidate(),
      preferences(),
    );

    expect(result.excludedByHardRequirement).toBe(true);
    expect(result.recommendation).toBe("SKIP");
    expect(result.criticalMissingRequirements.length).toBeGreaterThan(0);
  });

  it("penalises a role far below the candidate's level", () => {
    const junior = scoreOpportunity(
      anOpportunity({ seniority: "JUNIOR", minimumYearsExperience: 1 }),
      aCandidate({ seniority: "SENIOR" }),
      preferences(),
    );
    const peer = scoreOpportunity(
      anOpportunity({ seniority: "SENIOR", minimumYearsExperience: 5 }),
      aCandidate({ seniority: "SENIOR" }),
      preferences(),
    );

    expect(junior.components.seniority).toBeLessThan(peer.components.seniority);
    expect(junior.components.careerGrowth).toBeLessThan(peer.components.careerGrowth);
    expect(junior.concerns.join(" ")).toMatch(/junior|below/i);
  });

  it("rewards a modest step up more than a lateral move", () => {
    const stepUp = scoreOpportunity(
      anOpportunity({ seniority: "LEAD" }),
      aCandidate({ seniority: "SENIOR" }),
      preferences(),
    );
    const lateral = scoreOpportunity(
      anOpportunity({ seniority: "SENIOR" }),
      aCandidate({ seniority: "SENIOR" }),
      preferences(),
    );

    expect(stepUp.components.careerGrowth).toBeGreaterThan(
      lateral.components.careerGrowth,
    );
  });

  it("reports missing required skills by name", () => {
    const result = scoreOpportunity(
      anOpportunity({ requiredSkills: ["playwright", "kubernetes", "kafka"] }),
      aCandidate(),
      preferences(),
    );

    expect(result.missingRequirements).toContain("Kubernetes");
    expect(result.strongMatches).toContain("Playwright");
  });

  it("zeroes the domain score for an industry the candidate has excluded", () => {
    const result = scoreOpportunity(
      anOpportunity({ industries: ["gambling"] }),
      aCandidate(),
      preferences({ industriesToAvoid: ["gambling"] }),
    );
    expect(result.components.domain).toBe(0);
  });

  it("caps a job from another profession, however senior it sounds", () => {
    // Straight from a live feed: these scored 64-67 against a QA engineer
    // because seven "we don't know" component defaults sum to a stretch.
    for (const title of [
      "Chief Steward",
      "Construction Estimator",
      "English Teacher",
      "Driver",
    ]) {
      const result = scoreOpportunity(
        anOpportunity({
          title,
          normalizedTitle: title.toLowerCase(),
          description: "An unrelated role.",
          requiredSkills: [],
          preferredSkills: [],
        }),
        aCandidate(),
        preferences(),
      );
      expect(result.overallScore, title).toBeLessThanOrEqual(40);
      expect(result.recommendation, title).toBe("SKIP");
      expect(result.interviewProbability, title).toBe("LOW");
    }
  });

  it("ranks one incidental skill far below a real title match", () => {
    // The live-feed failure the gate alone did not catch: a Stripe fraud
    // investigator matching only "SQL" scored within a point of a genuine QA
    // role matching six skills, because coverage rewards postings that list
    // few requirements. Relevance weighs the whole score, so a shared tool in
    // another profession cannot rival the candidate's own field.
    const shared = {
      description: "You will work with data and stakeholders.",
      requiredSkills: ["sql"],
      preferredSkills: [],
    };
    const offField = scoreOpportunity(
      anOpportunity({
        ...shared,
        title: "Payments Fraud Investigator",
        normalizedTitle: "payments fraud investigator",
      }),
      aCandidate(),
      preferences(),
    );
    const onField = scoreOpportunity(
      anOpportunity({
        ...shared,
        title: "QA Engineer",
        normalizedTitle: "qa engineer",
      }),
      aCandidate(),
      preferences(),
    );

    expect(offField.overallScore).toBeLessThan(onField.overallScore - 15);
    // Still on the feed as a long shot, not excluded: the overlap is real.
    expect(offField.overallScore).toBeGreaterThan(0);
  });

  it("caps a posting whose only shared word is a generic one", () => {
    // A junk entry in a real feed, titled just "Test". "test" is a word in
    // every QA title, so overlap on it alone must not count as evidence.
    const result = scoreOpportunity(
      anOpportunity({
        title: "Test",
        normalizedTitle: "test",
        description: "Test.",
        requiredSkills: [],
        preferredSkills: [],
      }),
      aCandidate(),
      preferences(),
    );
    expect(result.overallScore).toBeLessThanOrEqual(40);
  });

  it("does not cap a relevant role that simply lists no skills", () => {
    // A thin QA posting is uninformative, not irrelevant. The gate must not
    // punish a short description.
    const result = scoreOpportunity(
      anOpportunity({
        title: "QA Automation Engineer",
        normalizedTitle: "qa automation engineer",
        description: "We need a QA engineer.",
        requiredSkills: [],
        preferredSkills: [],
      }),
      aCandidate(),
      preferences(),
    );
    expect(result.overallScore).toBeGreaterThan(40);
  });

  it("zeroes the domain score for a company the candidate has excluded", () => {
    // Rejecting a role "because of the company" writes the name here. If the
    // scorer ignores it, the feedback loop collects a signal and discards it.
    const result = scoreOpportunity(
      anOpportunity({ companyName: "Northwind Software" }),
      aCandidate(),
      preferences({ companiesToAvoid: ["northwind software"] }),
    );
    expect(result.components.domain).toBe(0);
  });

  it("flags a range below the candidate's salary floor", () => {
    const result = scoreOpportunity(
      anOpportunity({ salaryMin: 20000, salaryMax: 28000, salaryCurrency: "USD" }),
      aCandidate(),
      preferences({ minSalary: 45000, salaryCurrency: "USD" }),
    );
    expect(result.concerns.join(" ")).toMatch(/minimum/i);
  });

  it("stays quiet about salary when the currencies are not comparable", () => {
    // Converting with exchange rates we do not have would be worse than silence.
    const result = scoreOpportunity(
      anOpportunity({ salaryMin: 20000, salaryMax: 28000, salaryCurrency: "AED" }),
      aCandidate(),
      preferences({ minSalary: 45000, salaryCurrency: "USD" }),
    );
    expect(result.concerns.join(" ")).not.toMatch(/minimum/i);
  });

  it("scores a Gulf onsite role as fully eligible for a relocating candidate", () => {
    const result = scoreOpportunity(
      anOpportunity({
        remoteType: "ONSITE",
        country: "AE",
        city: "Dubai",
        requiredSkills: ["selenium", "api testing"],
        seniority: "LEAD",
        minimumYearsExperience: 6,
      }),
      aCandidate({ country: "EG" }),
      preferences({ willingToRelocate: true }),
    );

    expect(result.components.location).toBe(100);
    expect(result.requiresRelocation).toBe(true);
    expect(result.concerns.join(" ")).toMatch(/relocat/i);
  });

  it("treats a skill-less posting as neutral rather than perfect", () => {
    const result = scoreOpportunity(
      anOpportunity({ requiredSkills: [], preferredSkills: [] }),
      aCandidate(),
      preferences(),
    );
    expect(result.components.skills).toBe(50);
  });

  it("is deterministic", () => {
    // Ranking must not move between runs on identical input.
    const args = [anOpportunity(), aCandidate(), preferences()] as const;
    const a = scoreOpportunity(...args);
    const b = scoreOpportunity(...args);
    expect(a.overallScore).toBe(b.overallScore);
    expect(a.components).toEqual(b.components);
  });
});

describe("ranking calibration", () => {
  // These three cases were all real defects found by running the pipeline over
  // the corpus: the best match in the set ranked below a vague posting.

  it("does not penalise a general-field experience requirement as a missing skill", () => {
    // "5+ years of experience in software quality assurance" names a field, not
    // a technology. Reading it as a missing skill cost a qualified candidate 20
    // points on the single best-matching role in the corpus.
    const result = scoreOpportunity(
      anOpportunity({
        requirements: detectHardRequirements(
          "5+ years of experience in software quality assurance is required.",
        ),
      }),
      aCandidate({ totalYearsExperience: 7 }),
      preferences(),
    );

    expect(result.hardRequirements.penalty).toBe(0);
    expect(result.missingRequirements).toHaveLength(0);
  });

  it("matches abbreviated and expanded job titles", () => {
    // "QA Automation Engineer" and "Quality Assurance Engineer" share no raw
    // tokens, which scored zero similarity before titles were expanded.
    const abbreviated = scoreOpportunity(
      anOpportunity({ title: "Senior QA Automation Engineer", minimumYearsExperience: null }),
      aCandidate({ currentRole: "Senior Quality Assurance Engineer" }),
      preferences(),
    );
    const unrelated = scoreOpportunity(
      anOpportunity({ title: "Senior Landscape Architect", minimumYearsExperience: null }),
      aCandidate({ currentRole: "Senior Quality Assurance Engineer" }),
      preferences(),
    );

    expect(abbreviated.components.experience).toBeGreaterThan(
      unrelated.components.experience,
    );
  });

  it("ranks a detailed posting the candidate largely meets above a vague one", () => {
    // Coverage alone rewards thin postings: 2 of 2 beats 7 of 11, which is
    // backwards as evidence of fit.
    const detailed = scoreOpportunity(
      anOpportunity({
        requiredSkills: [
          "selenium", "playwright", "postman", "api testing", "jira",
          "salesforce", "sales cloud", "javascript", "typescript",
          "qmetry", "zephyr",
        ],
        preferredSkills: ["ci/cd", "jmeter", "istqb"],
      }),
      aCandidate(),
      preferences(),
    );
    const vague = scoreOpportunity(
      anOpportunity({ requiredSkills: ["playwright", "api testing"], preferredSkills: [] }),
      aCandidate(),
      preferences(),
    );

    expect(detailed.components.skills).toBeGreaterThan(vague.components.skills);
  });

  it("treats Fullstack, Full Stack and Full-Stack as one title", () => {
    // The user's own CV says "Full Stack Engineer"; live feeds write
    // "Fullstack Developer". A token that never matches is a match that never
    // happens, and every one of these roles scored as if the candidate were in
    // a different profession.
    const candidate = aCandidate({
      currentRole: "Senior Full Stack Engineer",
      pastTitles: ["Full Stack Developer"],
      skills: [
        skill("React", "PRIMARY", 6),
        skill("Node.js", "PRIMARY", 6),
        skill("TypeScript", "PRIMARY", 5),
      ],
    });

    const scores = ["Senior Fullstack Developer", "Senior Full Stack Developer", "Senior Full-Stack Developer"].map(
      (title) =>
        scoreOpportunity(
          anOpportunity({
            title,
            normalizedTitle: title.toLowerCase(),
            requiredSkills: ["react", "node.js", "typescript"],
            preferredSkills: [],
          }),
          candidate,
          preferences({ desiredRoles: ["Full Stack Engineer"] }),
        ),
    );

    expect(scores[0].components.experience).toBe(scores[1].components.experience);
    expect(scores[2].components.experience).toBe(scores[1].components.experience);
    expect(scores.every((score) => score.overallScore === scores[1].overallScore)).toBe(true);
  });

  it("matches React.js in a title to a React skill", () => {
    const result = scoreOpportunity(
      anOpportunity({
        title: "Frontend Engineer (React.js / Node.js)",
        normalizedTitle: "frontend engineer",
        description: "Build things.",
        requiredSkills: [],
        preferredSkills: [],
      }),
      aCandidate({
        currentRole: "Senior Full Stack Engineer",
        pastTitles: ["Full Stack Developer"],
        skills: [skill("React", "PRIMARY", 6), skill("Node.js", "PRIMARY", 6)],
      }),
      preferences({ desiredRoles: ["Full Stack Engineer"] }),
    );

    // The title names a skill the candidate holds, so the role is not treated
    // as a different profession just because "react.js" and "react" differ.
    expect(result.overallScore).toBeGreaterThan(40);
  });

  it("does not cap a bare Software Engineer or Tech Lead title as another profession", () => {
    const candidate = aCandidate({
      currentRole: "Senior Full Stack Engineer",
      pastTitles: ["Full Stack Developer"],
      skills: [skill("React", "PRIMARY", 6), skill("Node.js", "PRIMARY", 6)],
    });
    const prefs = preferences({ desiredRoles: ["Full Stack Engineer", "Tech Lead"] });

    for (const title of ["Software Engineer", "Tech Lead"]) {
      const result = scoreOpportunity(
        anOpportunity({
          title,
          normalizedTitle: title.toLowerCase(),
          description: "A software role.",
          requiredSkills: [],
          preferredSkills: [],
        }),
        candidate,
        prefs,
      );

      expect(result.overallScore, title).toBeGreaterThan(40);
    }
  });

  it("does not let a listing of every peripheral technology erase a core match", () => {
    // Live full-stack postings list the whole landscape, including stacks the
    // candidate was never expected to know together. Matching the core three
    // of five must not read as a 27-point skills fit.
    const candidate = aCandidate({
      currentRole: "Senior Full Stack Engineer",
      pastTitles: ["Full Stack Developer"],
      skills: [
        skill("React", "PRIMARY", 6),
        skill("Node.js", "PRIMARY", 6),
        skill("SQL", "PRIMARY", 6),
        skill("TypeScript", "PRIMARY", 5),
        skill("Next.js", "PRIMARY", 5),
        skill("JavaScript", "PRIMARY", 6),
        skill("REST API", "PRIMARY", 6),
      ],
    });

    const core = scoreOpportunity(
      anOpportunity({
        title: "Senior Full Stack Developer",
        requiredSkills: ["react", "node.js", "sql", "mongodb", "microservices"],
        preferredSkills: [],
      }),
      candidate,
      preferences({ desiredRoles: ["Full Stack Engineer"] }),
    );
    const dump = scoreOpportunity(
      anOpportunity({
        title: "Senior Full Stack Developer",
        requiredSkills: [
          "react", "node.js", "sql", "typescript", "next.js", "javascript",
          "rest api", "go", "java", "python", "ruby", "rust", "kotlin",
          "swift", "php", "angular", "vue.js", "docker", "kubernetes", "aws",
          "gcp", "azure",
        ],
        preferredSkills: [],
      }),
      candidate,
      preferences({ desiredRoles: ["Full Stack Engineer"] }),
    );

    expect(core.components.skills).toBeGreaterThanOrEqual(40);
    expect(dump.components.skills).toBeGreaterThanOrEqual(45);
  });
});
