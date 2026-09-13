# Split Posting from Opportunity

The same open role is routinely advertised in several places at once — our own
source list guarantees it, since Arbeitnow aggregates from Greenhouse and
SmartRecruiters while we also poll those boards directly. A single `Job` entity
carrying `source`, `sourceUrl` and `externalId` cannot represent one role found
four times, so we model the advertisement (**Posting**) separately from the role
(**Opportunity**), with many Postings per Opportunity.

## Consequences

Matching, scoring and the feed operate on Opportunity, so expensive LLM analysis
runs once per role rather than once per place we found it — cost control becomes
a property of the schema instead of a cache someone has to remember to check.
Deduplication is the act of attaching a Posting to an existing Opportunity, which
makes "same role, two URLs, one entry" directly assertable in a test.

The cost is a second table, a merge step, and the loss of "job" as an unqualified
word in the codebase. The rejected alternative — one table with a
self-referential `canonicalJobId` — was cheaper to build but leaves every listing
query one forgotten `WHERE canonical_id IS NULL` away from silently showing
duplicates, and gives no structural answer to which fields are per-source and
which are per-role.
