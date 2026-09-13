import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { alertJobsToPostings, parseLinkedInAlert } from "./parse";

/**
 * The fixture is a reconstruction of the alert template, not a captured email
 * — see the comment at the top of it. These tests pin the behaviour the parser
 * is supposed to have; they do not prove it survives the real thing.
 */
const html = readFileSync(
  join(__dirname, "sample-alert.html"),
  "utf8",
);

describe("parseLinkedInAlert", () => {
  const jobs = parseLinkedInAlert(html);

  it("finds each job once, not once per link", () => {
    // The logo, the title and the button all link to the same job.
    expect(jobs).toHaveLength(2);
    expect(new Set(jobs.map((j) => j.jobId)).size).toBe(2);
  });

  it("takes the job id as the identity", () => {
    expect(jobs.map((j) => j.jobId)).toEqual(["4463559125", "4471002233"]);
  });

  it("strips tracking parameters from the link", () => {
    for (const job of jobs) {
      expect(job.url).not.toContain("trackingId");
      expect(job.url).toMatch(/^https:\/\/www\.linkedin\.com\/jobs\/view\/\d+$/);
    }
  });

  it("reads title, company and location in order", () => {
    expect(jobs[0]).toMatchObject({
      title: "Senior QA Automation Engineer",
      companyName: "Northwind Software",
      locationRaw: "Cairo, Egypt (Hybrid)",
    });
  });

  it("decodes entities in a title", () => {
    expect(jobs[1].title).toBe("QA Lead & Test Manager");
  });

  it("does not mistake template chrome for a company", () => {
    // "Actively recruiting" and "Be an early applicant" sit exactly where a
    // company name would, and reading one as the employer would poison dedup.
    const companies = jobs.map((j) => j.companyName);
    expect(companies).not.toContain("Actively recruiting");
    expect(companies).not.toContain("Be an early applicant");
  });

  it("ignores a search link that is not a job", () => {
    expect(jobs.map((j) => j.url).join(" ")).not.toContain("/jobs/search");
  });

  it("returns nothing for an email with no jobs in it", () => {
    expect(parseLinkedInAlert("<html><body>Hello</body></html>")).toEqual([]);
  });
});

describe("alertJobsToPostings", () => {
  const received = new Date("2026-09-08T09:00:00Z");
  const postings = alertJobsToPostings(parseLinkedInAlert(html), received);

  it("marks a remote location as remote", () => {
    expect(postings[1].remoteHint).toBe(true);
    expect(postings[0].remoteHint).toBe(false);
  });

  it("carries no description, because the email has none", () => {
    // Worth asserting: an empty description must reach the scorer as "nothing
    // stated" rather than being filled with the email's boilerplate.
    expect(postings.every((p) => p.description === "")).toBe(true);
  });

  it("dates postings from the email", () => {
    expect(postings[0].postedAt).toEqual(received);
  });
});
