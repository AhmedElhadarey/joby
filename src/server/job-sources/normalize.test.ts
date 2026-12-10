import { describe, expect, it } from "vitest";

import { FIXTURE_POSTINGS } from "./fixtures";
import {
  canonicalizeUrl,
  hashContent,
  normalizeCompanyName,
  normalizePosting,
  normalizeTitle,
  parseSalary,
  stripHtml,
} from "./normalize";

const byId = (id: string) =>
  FIXTURE_POSTINGS.find((p) => p.externalId === id)!;

describe("stripHtml", () => {
  it("turns markup into readable text with bullets preserved", () => {
    const text = stripHtml("<ul><li>First item</li><li>Second item</li></ul>");
    expect(text).toContain("• First item");
    expect(text).toContain("• Second item");
    expect(text).not.toContain("<");
  });

  it("drops scripts and styles entirely", () => {
    const text = stripHtml("<p>Real</p><script>alert('x')</script><style>p{}</style>");
    expect(text).toContain("Real");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("p{}");
  });

  it("decodes entities", () => {
    expect(stripHtml("R&amp;D &lt;team&gt;")).toBe("R&D <team>");
  });
});

describe("normalizeTitle", () => {
  it("collapses decorations that differ between sources", () => {
    expect(normalizeTitle("Senior QA Engineer (m/w/d)")).toBe(
      "senior qa engineer",
    );
    expect(normalizeTitle("QA Engineer — Remote")).toBe("qa engineer");
    expect(normalizeTitle("QA Engineer [Full-Time]")).toBe("qa engineer");
  });
});

describe("normalizeCompanyName", () => {
  it("makes legal suffixes irrelevant", () => {
    expect(normalizeCompanyName("Northwind Software Ltd.")).toBe(
      normalizeCompanyName("Northwind Software"),
    );
    expect(normalizeCompanyName("Lindwurm Digital GmbH")).toBe("lindwurm digital");
    // Staffing firms often arrive as "Proxify" on one feed and "Proxify AB"
    // on another; without the suffix they are two copies of the same role.
    expect(normalizeCompanyName("Proxify AB")).toBe(
      normalizeCompanyName("Proxify"),
    );
  });
});

describe("canonicalizeUrl", () => {
  it("removes tracking parameters and fragments", () => {
    expect(
      canonicalizeUrl("https://www.example.com/jobs/1?utm_source=x&id=7#apply"),
    ).toBe("https://example.com/jobs/1?id=7");
  });

  it("returns the input unchanged when it is not a URL", () => {
    expect(canonicalizeUrl("not a url")).toBe("not a url");
  });
});

describe("hashContent", () => {
  it("is stable across whitespace and title decoration", () => {
    expect(hashContent("QA Engineer (Remote)", "Body  text")).toBe(
      hashContent("QA Engineer", "Body text"),
    );
  });

  it("differs for different content", () => {
    expect(hashContent("A", "one")).not.toBe(hashContent("A", "two"));
  });
});

describe("parseSalary", () => {
  it("prefers structured figures when the source provides them", () => {
    const result = parseSalary(
      { salaryMin: 50000, salaryMax: 70000, salaryCurrency: "USD", salaryRaw: null },
      "",
    );
    expect(result).toMatchObject({ min: 50000, max: 70000, currency: "USD" });
  });

  it("reads a range out of prose", () => {
    const result = parseSalary(
      { salaryMin: null, salaryMax: null, salaryCurrency: null, salaryRaw: null },
      "The salary for this position is 60,000 - 80,000 EUR per year.",
    );
    expect(result.min).toBe(60000);
    expect(result.max).toBe(80000);
    expect(result.currency).toBe("EUR");
    expect(result.period).toBe("YEAR");
  });

  it("expands the k shorthand", () => {
    const result = parseSalary(
      { salaryMin: null, salaryMax: null, salaryCurrency: null, salaryRaw: "$90k - $120k" },
      "",
    );
    expect(result.min).toBe(90000);
    expect(result.max).toBe(120000);
    expect(result.currency).toBe("USD");
  });

  it("returns nulls rather than guessing when no figure is present", () => {
    const result = parseSalary(
      { salaryMin: null, salaryMax: null, salaryCurrency: null, salaryRaw: null },
      "We offer a competitive salary and generous benefits.",
    );
    expect(result.min).toBeNull();
    expect(result.max).toBeNull();
  });
});

describe("normalizePosting", () => {
  it("reads remote scope, seniority and skills from a real posting shape", () => {
    const posting = normalizePosting(byId("gh-northwind-4417"));

    expect(posting.remoteType).toBe("REMOTE");
    expect(posting.remoteScope).toBe("REMOTE_EMEA");
    expect(posting.seniority).toBe("SENIOR");
    expect(posting.minimumYearsExperience).toBe(5);
    expect(posting.requiredSkills).toContain("playwright");
    expect(posting.requiredSkills).toContain("salesforce");
  });

  it("separates nice-to-haves from requirements", () => {
    const posting = normalizePosting(byId("gh-northwind-4417"));
    // ISTQB and JMeter appear only under "Nice to have".
    expect(posting.preferredSkills).toContain("istqb");
    expect(posting.requiredSkills).not.toContain("istqb");
  });

  it("detects a hybrid arrangement over a bare onsite reading", () => {
    const posting = normalizePosting(byId("ashby-meridian-qa-lead"));
    expect(posting.remoteType).toBe("HYBRID");
    expect(posting.country).toBe("AE");
  });

  it("detects that sponsorship is offered", () => {
    const posting = normalizePosting(byId("ashby-meridian-qa-lead"));
    expect(posting.visaSponsorship).toBe(true);
  });

  it("detects that sponsorship is refused", () => {
    const posting = normalizePosting(byId("gh-atlasdefense-771"));
    expect(posting.requirements.map((r) => r.kind)).toContain("CITIZENSHIP");
  });

  it("classifies a US-only posting correctly despite the word remote", () => {
    const posting = normalizePosting(byId("wwr-77120"));
    expect(posting.remoteType).toBe("REMOTE");
    expect(posting.remoteScope).toBe("REMOTE_US_ONLY");
  });
});

describe("salary periods, as live feeds actually quote them", () => {
  /**
   * A real Himalayas posting — "$23.52 – $32.46 / hour" — crashed a whole
   * search run: the figure went into an integer column, and the period was
   * asserted to be YEAR regardless of what the source said.
   */
  const hourly = {
    salaryMin: 23.52,
    salaryMax: 32.46,
    salaryCurrency: "USD",
    salaryPeriodRaw: "hourly",
    salaryRaw: null,
  };

  it("keeps the cents on an hourly rate", () => {
    const salary = parseSalary(hourly, "");
    expect(salary.min).toBe(23.52);
    expect(salary.max).toBe(32.46);
  });

  it("believes the source about the period", () => {
    expect(parseSalary(hourly, "").period).toBe("HOUR");
    expect(
      parseSalary({ ...hourly, salaryPeriodRaw: "annual", salaryMin: 85000 }, "")
        .period,
    ).toBe("YEAR");
    expect(
      parseSalary({ ...hourly, salaryPeriodRaw: "weekly", salaryMin: 225 }, "")
        .period,
    ).toBe("WEEK");
  });

  it("falls back to magnitude only where it is unambiguous", () => {
    // Nobody earns 40 a year, and nobody earns 90,000 an hour.
    expect(
      parseSalary({ ...hourly, salaryPeriodRaw: null, salaryMin: 40 }, "").period,
    ).toBe("HOUR");
    expect(
      parseSalary({ ...hourly, salaryPeriodRaw: null, salaryMin: 90_000 }, "")
        .period,
    ).toBe("YEAR");
    // In between, admitting ignorance beats guessing: 3,000 could be a monthly
    // salary or a weekly contract rate.
    expect(
      parseSalary({ ...hourly, salaryPeriodRaw: null, salaryMin: 3_000 }, "")
        .period,
    ).toBeNull();
  });

  it("treats a zero salary as no salary", () => {
    // RemoteOK sends 0 rather than omitting the field, and "0 USD a year"
    // appeared on a live job card.
    const salary = parseSalary(
      { salaryMin: 0, salaryMax: 0, salaryCurrency: null, salaryRaw: null },
      "",
    );
    expect(salary.min).toBeNull();
    expect(salary.max).toBeNull();
  });

  it("reads a period out of prose when there is no structured field", () => {
    const salary = parseSalary(
      { salaryMin: null, salaryMax: null, salaryCurrency: null, salaryRaw: null },
      "Compensation: $55 an hour, depending on experience.",
    );
    expect(salary.period).toBe("HOUR");
  });
});

describe("detectSeniority", () => {
  it("does not take a colleague's title as the role's level", () => {
    // Verbatim from the posting that surfaced this: a part-time analyst role
    // came out MANAGER because of who it reports to, which inflates its
    // seniority score against every candidate.
    const posting = normalizePosting({
      sourceId: "himalayas",
      externalId: "x1",
      sourceUrl: "https://example.invalid/j",
      title: "School Finance Analyst- PART TIME",
      companyName: "EdOps",
      description:
        "The School Finance Analyst is a part-time role. Finance Analysts support schools in their day-to-day financial operations while receiving hands-on training and mentorship from experienced team members. Reports to a Finance Team Manager.",
    });
    expect(posting.seniority).not.toBe("MANAGER");
  });

  it("still reads the level out of the title", () => {
    const posting = normalizePosting({
      sourceId: "x",
      externalId: "x2",
      sourceUrl: "https://example.invalid/j",
      title: "Engineering Manager, Platform",
      companyName: "Acme",
      description: "Lead a team.",
    });
    expect(posting.seniority).toBe("MANAGER");
  });
});
