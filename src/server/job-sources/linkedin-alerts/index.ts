import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

import { env } from "@/server/env";

import type { JobSource, RawPosting, SearchCriteria } from "../types";
import { alertJobsToPostings, parseLinkedInAlert } from "./parse";

/** One alert email, however it was obtained. */
interface AlertEmail {
  html: string;
  receivedAt: Date | null;
}

const DEFAULT_LOOKBACK_DAYS = 30;

/**
 * LinkedIn jobs, by way of the alerts LinkedIn sends you.
 *
 * LinkedIn's job-search API is not open to individual developers, and their
 * robots.txt disallows every agent, so there is no honest way to query the site
 * directly. A job alert is different: you asked LinkedIn to send you these, and
 * they arrive in your own mailbox. This reads them there.
 *
 * Set up alerts on LinkedIn for the roles and locations you want — that is
 * where the search terms live, not here — and this picks up whatever they send.
 */
export class LinkedInAlertsSource implements JobSource {
  readonly id = "linkedin";
  readonly displayName = "LinkedIn job alerts";
  // A LinkedIn link is a good canonical URL but a company's own ATS is better.
  readonly canonicalPriority = 30;
  readonly isSample = false;

  constructor(
    private readonly config: {
      imap?: {
        host: string;
        port: number;
        user: string;
        password: string;
        mailbox: string;
      };
      /** Folder of saved `.eml` files. Useful with no credentials at all. */
      directory?: string;
    },
  ) {}

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    const since =
      criteria.postedAfter ??
      new Date(Date.now() - DEFAULT_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

    const emails = [
      ...(this.config.directory
        ? await readFromDirectory(this.config.directory)
        : []),
      ...(this.config.imap
        ? await readFromImap(this.config.imap, since)
        : []),
    ];

    const postings: RawPosting[] = [];
    for (const email of emails) {
      postings.push(
        ...alertJobsToPostings(parseLinkedInAlert(email.html), email.receivedAt),
      );
    }

    // The same job appears in every alert until it is filled, so one run over a
    // month of email would otherwise return it thirty times.
    const seen = new Set<string>();
    const unique = postings.filter((posting) => {
      if (seen.has(posting.externalId)) return false;
      seen.add(posting.externalId);
      return true;
    });

    return criteria.limit ? unique.slice(0, criteria.limit) : unique;
  }
}

/** Reads `.eml` files from a folder — no credentials, easy to verify against. */
async function readFromDirectory(directory: string): Promise<AlertEmail[]> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    console.warn(`[linkedin] no such folder: ${directory}`);
    return [];
  }

  const emails: AlertEmail[] = [];
  for (const name of names.filter((n) => /\.(eml|html?)$/i.test(n))) {
    const raw = await readFile(join(directory, name), "utf8");
    if (/\.html?$/i.test(name)) {
      emails.push({ html: raw, receivedAt: null });
      continue;
    }
    const parsed = await simpleParser(raw);
    const html = typeof parsed.html === "string" ? parsed.html : parsed.textAsHtml;
    if (html) emails.push({ html, receivedAt: parsed.date ?? null });
  }
  return emails;
}

async function readFromImap(
  imap: NonNullable<LinkedInAlertsSource["config"]["imap"]>,
  since: Date,
): Promise<AlertEmail[]> {
  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: true,
    auth: { user: imap.user, pass: imap.password },
    // The library's own logging would put message contents in the console.
    logger: false,
  });

  const emails: AlertEmail[] = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock(imap.mailbox);
    try {
      // Matched on sender rather than subject: the subject wording is
      // localised and changes, the sending domain does not.
      const uids = await client.search({
        since,
        from: "jobs-noreply@linkedin.com",
      });
      if (!uids || uids.length === 0) return [];

      for await (const message of client.fetch(uids, { source: true })) {
        if (!message.source) continue;
        const parsed = await simpleParser(message.source);
        const html =
          typeof parsed.html === "string" ? parsed.html : parsed.textAsHtml;
        if (html) emails.push({ html, receivedAt: parsed.date ?? null });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
  return emails;
}

/** Absent configuration means the source is off, not that the app fails. */
export function createLinkedInAlertsSource(): LinkedInAlertsSource | null {
  const directory = env.LINKEDIN_ALERTS_DIR;
  const imap =
    env.LINKEDIN_IMAP_HOST && env.LINKEDIN_IMAP_USER && env.LINKEDIN_IMAP_PASSWORD
      ? {
          host: env.LINKEDIN_IMAP_HOST,
          port: env.LINKEDIN_IMAP_PORT,
          user: env.LINKEDIN_IMAP_USER,
          password: env.LINKEDIN_IMAP_PASSWORD,
          mailbox: env.LINKEDIN_IMAP_MAILBOX,
        }
      : undefined;

  if (!directory && !imap) return null;
  return new LinkedInAlertsSource({ directory, imap });
}

export { parseLinkedInAlert } from "./parse";
