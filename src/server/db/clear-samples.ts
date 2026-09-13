import { inArray } from "drizzle-orm";

import { db, schema } from "./client";

/**
 * Removes everything that came from a sample source.
 *
 * Once live sources are connected the seeded corpus is no longer illustrative,
 * it is noise at the top of the feed. Deliberately a separate command rather
 * than something a search does on its own: deleting a user's feed is not a
 * side effect any other action should have.
 */
async function main(): Promise<void> {
  const sampleSources = await db
    .select({ id: schema.jobSources.id })
    .from(schema.jobSources)
    .where(inArray(schema.jobSources.isSample, [true]));

  const ids = sampleSources.map((s) => s.id);
  if (ids.length === 0) {
    console.log("No sample sources registered — nothing to remove.");
    process.exit(0);
  }

  const postings = await db
    .select({ opportunityId: schema.postings.opportunityId })
    .from(schema.postings)
    .where(inArray(schema.postings.sourceId, ids));

  const opportunityIds = [...new Set(postings.map((p) => p.opportunityId))];
  if (opportunityIds.length === 0) {
    console.log("No sample postings stored — nothing to remove.");
    process.exit(0);
  }

  // Matches and postings both cascade from the opportunity.
  await db
    .delete(schema.opportunities)
    .where(inArray(schema.opportunities.id, opportunityIds));

  console.log(
    `Removed ${opportunityIds.length} sample opportunities from ${ids.join(", ")}.`,
  );
  process.exit(0);
}

void main();
