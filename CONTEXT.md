# JobHunter

A single-user job-search agent. It interprets a CV, discovers openings from
several sources, and judges how well each one fits the candidate — honestly,
including when the answer is "it doesn't".

## Language

### The opening

**Posting**:
One advertisement for a role, as fetched from one source. Carries the source,
the URL it came from, the source's own identifier for it, and the raw
description text.
_Avoid_: listing, ad, job post

**Opportunity**:
The actual open role in the world. One Opportunity may be advertised by many
Postings across different sources.
_Avoid_: job, position, vacancy, opening

**Company**:
The organisation that would employ the candidate. Distinct from the source the
Posting came from — a role found on Arbeitnow is still a role at Stripe.

**Canonical URL**:
The single link shown to the candidate for an Opportunity, chosen by source
precedence: the company's own ATS board wins over an aggregator.

**Content hash**:
A digest of a Posting's normalized description, used to recognise that a
re-fetched Posting is unchanged and its analysis can be reused.

> "Job" is not a term in this model. It survives only in user-facing copy
> ("new jobs found"), where it reads naturally and the distinction doesn't
> matter. In code and conversation, say Posting or Opportunity.

### The candidate

**CandidateProfile**:
The structured interpretation of a CV — seniority, experience, skills,
education, achievements. Derived from a CV; never edited to make the candidate
look better.
_Avoid_: resume data, user profile, candidate

**CV**:
The document the candidate uploaded, and its extracted text. The original file
is never overwritten.
_Avoid_: resume (in code; fine in UI copy for US-facing text)

**Preferences**:
What the candidate wants — target roles, countries, salary floor, employment
type, industries to avoid. Held separately from the CandidateProfile, because
wanting something is not the same as having done it.

**Claim status**:
Whether a statement about the candidate is `KNOWN` (stated in the CV),
`INFERRED` (reasonably deduced from it), or `UNKNOWN`. Only `KNOWN` claims may
ever appear as fact in CV output.

### The judgement

**Match**:
The assessment of one Opportunity against one CandidateProfile: a score, its
components, the reasoning, and the gaps.
_Avoid_: score, result, recommendation (each names only a part of it)

**Hard requirement**:
A stated condition that a candidate either meets or does not, where failing it
makes the application futile regardless of fit — citizenship, clearance,
mandatory years in a named technology, a location the candidate cannot be in.
Evaluated before scoring, and able to exclude an Opportunity outright.
_Avoid_: dealbreaker, blocker, filter

**Remote eligibility**:
Whether the candidate may actually hold a remote role given where they live.
"Remote" alone says nothing about this.

**Recommendation**:
The band a Match falls into: `EXCEPTIONAL_MATCH`, `STRONG_MATCH`,
`WORTH_APPLYING`, `STRETCH`, `SKIP`.

**Interview probability**:
A qualitative estimate — `VERY_HIGH` to `LOW` — of the chance of reaching an
interview. Deliberately not a percentage: the data to justify one does not
exist.

**Market gap**:
A requirement that appears frequently across the Opportunities found for this
candidate and is absent from their CandidateProfile. Grounded in collected
postings only, never in general advice.

### Discovery

**Sample source** — a Job source whose postings are invented, used for
development and tests. Its companies and apply URLs do not exist, so the UI
labels its roles and never offers them as something to apply to.

**Job source**:
An origin of Postings, behind one interface. A fixture corpus, an aggregator
feed, and a company's ATS board are all job sources.

**Watchlist**:
Companies the candidate has named, whose ATS boards are polled directly. The
part of discovery no aggregator can replace.

**Search run**:
One execution of the discovery pipeline, recording what each source returned,
what survived each filter, and what it cost.
