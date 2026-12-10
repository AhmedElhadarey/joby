import { env } from "@/server/env";

import { AdzunaSource, createAdzunaSource } from "./adzuna";
import { ArbeitnowSource } from "./arbeitnow";
import { AshbySource } from "./ashby";
import { createFixtureSources } from "./fixtures";
import { GreenhouseSource } from "./greenhouse";
import { HimalayasSource } from "./himalayas";
import { LeverSource } from "./lever";
import { createLinkedInAlertsSource } from "./linkedin-alerts";
import { RemoteOkSource } from "./remoteok";
import { RemotiveSource } from "./remotive";
import { WeWorkRemotelySource } from "./wwr";
import { WorkingNomadsSource } from "./workingnomads";
import type { JobSource } from "./types";

/** A company board to poll, as stored on the watchlist. */
export interface WatchlistBoard {
  provider: string;
  boardToken: string;
  companyName: string;
}

/** Providers a watchlist entry can name. */
export const ATS_PROVIDERS = ["greenhouse", "lever", "ashby"] as const;
export type AtsProvider = (typeof ATS_PROVIDERS)[number];

export function isAtsProvider(value: string): value is AtsProvider {
  return (ATS_PROVIDERS as readonly string[]).includes(value);
}

/**
 * Builds the sources named by `JOB_SOURCES`.
 *
 * Unknown names are reported rather than ignored — a typo in an env var that
 * silently halves your job coverage is the kind of failure nobody notices.
 * `watchlist` drives the three ATS sources: there is no cross-company search
 * on Greenhouse, Lever or Ashby, so without companies named there is nothing
 * for them to poll.
 */
export function createSources(watchlist: WatchlistBoard[] = []): JobSource[] {
  const wanted = new Set(env.JOB_SOURCES);
  const sources: JobSource[] = [];
  const unknown: string[] = [];
  const skipped: string[] = [];

  const boardsFor = (provider: AtsProvider) =>
    watchlist.filter((b) => b.provider === provider);

  for (const name of wanted) {
    switch (name) {
      case "fixture":
        sources.push(...createFixtureSources());
        break;
      case "remoteok":
        sources.push(new RemoteOkSource());
        break;
      case "arbeitnow":
        sources.push(new ArbeitnowSource());
        break;
      case "wwr":
        sources.push(new WeWorkRemotelySource());
        break;
      case "remotive":
        sources.push(new RemotiveSource());
        break;
      case "himalayas":
        sources.push(new HimalayasSource());
        break;
      case "workingnomads":
        sources.push(new WorkingNomadsSource());
        break;
      case "linkedin": {
        const linkedin = createLinkedInAlertsSource();
        if (linkedin) sources.push(linkedin);
        else
          skipped.push(
            "linkedin (set LINKEDIN_ALERTS_DIR, or the LINKEDIN_IMAP_* variables)",
          );
        break;
      }
      case "adzuna": {
        const adzuna = createAdzunaSource();
        if (adzuna) sources.push(adzuna);
        else skipped.push("adzuna (no ADZUNA_APP_ID / ADZUNA_APP_KEY)");
        break;
      }
      case "watchlist": {
        const greenhouse = boardsFor("greenhouse");
        const lever = boardsFor("lever");
        const ashby = boardsFor("ashby");
        if (greenhouse.length > 0) sources.push(new GreenhouseSource(greenhouse));
        if (lever.length > 0) sources.push(new LeverSource(lever));
        if (ashby.length > 0) sources.push(new AshbySource(ashby));
        if (watchlist.length === 0) {
          skipped.push("watchlist (no company boards saved in settings)");
        }
        break;
      }
      default:
        unknown.push(name);
    }
  }

  // Adzuna is opt-in through JOB_SOURCES, but having configured keys and no
  // mention of it is more likely an oversight than a decision.
  if (!wanted.has("adzuna") && env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY) {
    const adzuna = createAdzunaSource();
    if (adzuna instanceof AdzunaSource) sources.push(adzuna);
  }

  if (unknown.length > 0) {
    console.warn(
      `[job-sources] ignoring unknown JOB_SOURCES entries: ${unknown.join(", ")}`,
    );
  }
  if (skipped.length > 0) {
    console.warn(`[job-sources] not running: ${skipped.join("; ")}`);
  }
  return sources;
}
