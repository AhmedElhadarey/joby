import { XMLParser } from "fast-xml-parser";

import { fetchText } from "./http";
import type { JobSource, RawPosting, SearchCriteria } from "./types";

/** One feed covering every category; the per-category feeds are subsets. */
const FEED_URL = "https://weworkremotely.com/remote-jobs.rss";

interface WwrItem {
  title?: string;
  link?: string;
  guid?: string | { "#text"?: string };
  description?: string;
  /** Who may hold the role: "Anywhere in the World", "USA Only", … */
  region?: string;
  country?: string;
  category?: string;
  type?: string;
  pubDate?: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  // A single <item> must still arrive as a list, or a one-job feed parses to
  // an object and the map below silently yields nothing.
  isArray: (name) => name === "item",
});

/**
 * WWR titles are `"Company: Role"`.
 *
 * Splitting on the first colon only: "Acme: Senior Engineer, Payments" keeps
 * its comma, and "Acme" is not confused by a colon later in the role.
 */
function splitTitle(raw: string): { companyName: string; title: string } {
  const index = raw.indexOf(":");
  if (index === -1) return { companyName: "Unknown", title: raw.trim() };
  return {
    companyName: raw.slice(0, index).trim(),
    title: raw.slice(index + 1).trim(),
  };
}

export function parseWwr(xml: string): RawPosting[] {
  const parsed = parser.parse(xml) as {
    rss?: { channel?: { item?: WwrItem[] } };
  };
  const items = parsed.rss?.channel?.item ?? [];

  return items
    .filter((item) => item.title && (item.link || item.guid))
    .map((item) => {
      const { companyName, title } = splitTitle(String(item.title));
      const guid =
        typeof item.guid === "object" ? item.guid["#text"] : item.guid;
      const url = String(item.link ?? guid);
      const posted = item.pubDate ? new Date(item.pubDate) : null;

      return {
        sourceId: "wwr",
        externalId: String(guid ?? url),
        sourceUrl: url,
        title,
        description: String(item.description ?? ""),
        companyName,
        // `region` is the eligibility statement — "Anywhere in the World" vs
        // "USA Only" — which is exactly what the remote-scope classifier reads.
        // Passing the category or the country here instead would throw away
        // the only place WWR says who may actually hold the job.
        locationRaw:
          [item.region, item.country]
            .filter((v) => typeof v === "string" && v.trim().length > 0)
            .join(" · ") || null,
        employmentTypeRaw: item.type ? String(item.type) : null,
        remoteHint: true,
        postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : null,
      } satisfies RawPosting;
    });
}

/** We Work Remotely: one RSS feed, attribution required. */
export class WeWorkRemotelySource implements JobSource {
  readonly id = "wwr";
  readonly displayName = "We Work Remotely";
  readonly canonicalPriority = 20;
  readonly isSample = false;
  readonly attribution = {
    text: "Jobs from We Work Remotely",
    url: "https://weworkremotely.com",
  };

  async search(criteria: SearchCriteria): Promise<RawPosting[]> {
    if (!criteria.includeRemote) return [];

    let postings = parseWwr(await fetchText(FEED_URL));

    if (criteria.postedAfter) {
      const cutoff = criteria.postedAfter;
      postings = postings.filter((p) => !p.postedAt || p.postedAt >= cutoff);
    }
    return criteria.limit ? postings.slice(0, criteria.limit) : postings;
  }
}
