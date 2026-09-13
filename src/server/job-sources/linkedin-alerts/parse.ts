import { decodeHtmlEntities } from "../normalize";
import type { RawPosting } from "../types";

/**
 * A job as it appears in a LinkedIn job-alert email.
 *
 * The emails are HTML tables built from one block per job, each anchored on a
 * link to `/jobs/view/<id>`. That id is the only field LinkedIn guarantees, so
 * it is the identity; everything else is read from the text around the link and
 * may be missing.
 */
export interface AlertJob {
  jobId: string;
  url: string;
  title: string;
  companyName: string;
  locationRaw: string | null;
}

/** `/jobs/view/<id>` and the `/comm/` tracking variant the emails actually use. */
const JOB_LINK =
  /https?:\/\/[^"'\s>]*linkedin\.com\/(?:comm\/)?jobs\/view\/(\d+)[^"'\s>]*/gi;

/** Tags whose content is never job text. */
const NOISE = /<(script|style|head)[\s\S]*?<\/\1>/gi;

function textOf(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(NOISE, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(td|tr|p|div|h[1-6]|li)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** Strips LinkedIn's tracking parameters so the link is the job, not the click. */
function cleanUrl(raw: string): string {
  return raw
    .split("?")[0]
    .replace("/comm/jobs/view/", "/jobs/view/")
    .replace(/\/+$/, "");
}

/**
 * Lines that are chrome rather than job detail.
 *
 * The template repeats these around every card, so without dropping them the
 * company of a job becomes "Actively recruiting" or "See all jobs".
 */
const CHROME =
  /^(see all|view job|apply|actively recruiting|easy apply|be an early applicant|promoted|new|your job alert|unsubscribe|linkedin|this email|©|get the app|\d+ (school|connection|alumni))/i;

function usefulLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 1 && line.length < 160 && !CHROME.test(line));
}

/**
 * Pulls the jobs out of one alert email.
 *
 * Works on the block of HTML between one job link and the next rather than on
 * the document structure, because the table markup differs between LinkedIn's
 * templates while the ordering — title, company, location — does not.
 */
export function parseLinkedInAlert(html: string): AlertJob[] {
  const anchors: Array<{ index: number; jobId: string; url: string }> = [];

  for (const match of html.matchAll(JOB_LINK)) {
    const matchStart = match.index ?? 0;
    // The match lands inside an href attribute, so the card's text begins
    // after the tag closes. Slicing from the match itself put the rest of the
    // URL — and the stray `">` — in as the job title.
    const tagEnd = html.indexOf(">", matchStart + match[0].length);
    anchors.push({
      index: tagEnd === -1 ? matchStart + match[0].length : tagEnd + 1,
      jobId: match[1],
      url: cleanUrl(match[0]),
    });
  }
  if (anchors.length === 0) return [];

  const seen = new Set<string>();
  const jobs: AlertJob[] = [];

  for (const anchor of anchors) {
    // The same job is linked more than once per card (image, title, button).
    if (seen.has(anchor.jobId)) continue;

    // Everything from this link up to the next job's link is this job's card.
    const next = anchors.find(
      (a) => a.index > anchor.index && a.jobId !== anchor.jobId,
    );
    const block = html.slice(anchor.index, next?.index ?? html.length);
    const lines = usefulLines(textOf(block));
    if (lines.length === 0) continue;

    seen.add(anchor.jobId);
    jobs.push({
      jobId: anchor.jobId,
      url: anchor.url,
      title: lines[0],
      companyName: lines[1] ?? "Unknown",
      locationRaw: lines[2] ?? null,
    });
  }

  return jobs;
}

/** Turns parsed cards into Postings. */
export function alertJobsToPostings(
  jobs: AlertJob[],
  receivedAt: Date | null,
): RawPosting[] {
  return jobs
    .filter((job) => job.title.length > 0)
    .map((job) => ({
      sourceId: "linkedin",
      externalId: job.jobId,
      sourceUrl: job.url,
      title: job.title,
      // An alert email carries no description. The normalizer and the scorer
      // both read an empty one correctly — a role with no stated requirements
      // is uninformative, not a bad match — and the link goes to the full text.
      description: "",
      companyName: job.companyName,
      locationRaw: job.locationRaw,
      remoteHint: job.locationRaw ? /\bremote\b/i.test(job.locationRaw) : null,
      // The email's date, which is when LinkedIn surfaced the role rather than
      // when it was posted. Close enough to keep freshness filtering useful.
      postedAt: receivedAt,
    }));
}
