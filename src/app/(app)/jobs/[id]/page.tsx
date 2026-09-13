"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { use, useState } from "react";

import {
  EligibilityBadge,
  InterviewProbability,
  RecommendationBadge,
  ScoreBreakdown,
  ScoreRing,
} from "@/components/score";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  Separator,
  Spinner,
} from "@/components/ui";
import {
  formatRelativeDate,
  formatSalary,
  locationLabel,
  remoteScopeLabel,
  seniorityLabel,
} from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

const REJECTION_REASONS = [
  { value: "SALARY", label: "Salary" },
  { value: "INDUSTRY", label: "Industry" },
  { value: "LOCATION", label: "Location" },
  { value: "COMPANY", label: "Company" },
  { value: "TECHNOLOGY", label: "Technology" },
  { value: "SENIORITY", label: "Seniority" },
  { value: "NOT_INTERESTED", label: "Just not interested" },
] as const;

export default function JobDetailPage({
  params,
}: PageProps<"/jobs/[id]">) {
  const { id } = use(params);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [showReasons, setShowReasons] = useState(false);

  const query = useQuery(
    trpc.jobs.byId.queryOptions({ opportunityId: id }),
  );

  const invalidate = () => queryClient.invalidateQueries();
  const save = useMutation(trpc.jobs.save.mutationOptions({ onSuccess: invalidate }));
  const unsave = useMutation(trpc.jobs.unsave.mutationOptions({ onSuccess: invalidate }));
  const reject = useMutation(
    trpc.jobs.reject.mutationOptions({
      onSuccess: () => {
        setShowReasons(false);
        return invalidate();
      },
    }),
  );
  const markApplied = useMutation(
    trpc.jobs.markApplied.mutationOptions({ onSuccess: invalidate }),
  );

  if (query.isLoading) {
    return (
      <div className="flex items-center gap-3 py-20 text-muted-foreground">
        <Spinner /> Loading analysis…
      </div>
    );
  }

  if (!query.data) {
    return (
      <EmptyState
        title="Not found"
        description="This opportunity has not been scored, or no longer exists."
        action={
          <Button asChild>
            <Link href="/jobs">Back to jobs</Link>
          </Button>
        }
      />
    );
  }

  const { match, opportunity, interactions } = query.data;
  const isSaved = interactions.some((i) => i.type === "SAVED");
  const isApplied = interactions.some((i) => i.type === "APPLIED");
  const salary = formatSalary(
    opportunity.salaryMin,
    opportunity.salaryMax,
    opportunity.salaryCurrency,
    opportunity.salaryPeriod,
  );

  return (
    <div className="animate-in space-y-6">
      <Link
        href="/jobs"
        className="inline-flex text-sm text-muted-foreground hover:text-foreground"
      >
        ← Back to jobs
      </Link>

      <div className="flex flex-wrap items-start gap-6">
        <ScoreRing score={match.overallScore} size={88} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {opportunity.title}
          </h1>
          <p className="mt-1 text-base text-muted-foreground">
            {opportunity.company}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <RecommendationBadge value={match.recommendation} />
            <EligibilityBadge
              eligibility={match.eligibility}
              reason={match.eligibilityReason}
            />
            {opportunity.seniority !== "UNKNOWN" ? (
              <Badge>{seniorityLabel(opportunity.seniority)}</Badge>
            ) : null}
            {opportunity.visaSponsorship === true ? (
              <Badge tone="eligible">Sponsorship offered</Badge>
            ) : null}
          </div>
        </div>
      </div>

      {opportunity.isSample ? (
        <div className="rounded-md border border-unclear/40 bg-unclear/10 px-3 py-2 text-sm text-muted-foreground">
          <strong className="text-foreground">Sample posting.</strong> This role comes
          from the built-in test corpus, not a live job board. The company and
          its apply link are invented, so there is nothing to open. Upload your
          CV and the scoring is real; the listings are not.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {opportunity.isSample ? (
          <Button variant="primary" disabled>
            No posting to open
          </Button>
        ) : (
          <Button variant="primary" asChild>
            <a
              href={opportunity.canonicalUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              Open the original posting ↗
            </a>
          </Button>
        )}
        <Button
          variant={isSaved ? "primary" : "secondary"}
          onClick={() =>
            isSaved
              ? unsave.mutate({ opportunityId: id })
              : save.mutate({ opportunityId: id })
          }
        >
          {isSaved ? "Saved" : "Save"}
        </Button>
        <Button
          variant="secondary"
          onClick={() => markApplied.mutate({ opportunityId: id })}
          disabled={isApplied}
        >
          {isApplied ? "Marked as applied" : "I applied"}
        </Button>
        <Button variant="ghost" onClick={() => setShowReasons((v) => !v)}>
          Not interested
        </Button>
      </div>

      {showReasons ? (
        <Card>
          <CardBody className="pt-5">
            <p className="text-sm font-medium">
              Why not? This is optional, and it tunes future results.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Your answer is stored as a preference. It never changes your CV or
              your profile.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {REJECTION_REASONS.map((reason) => (
                <Button
                  key={reason.value}
                  size="sm"
                  onClick={() =>
                    reject.mutate({ opportunityId: id, reason: reason.value })
                  }
                >
                  {reason.label}
                </Button>
              ))}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => reject.mutate({ opportunityId: id })}
              >
                Skip, no reason
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Why this matches</CardTitle>
            </CardHeader>
            <CardBody className="pt-0">
              <p className="text-sm leading-relaxed text-foreground">
                {match.explanation}
              </p>

              {match.strongMatches.length > 0 ? (
                <>
                  <Separator className="my-4" />
                  <p className="text-xs font-semibold uppercase tracking-[0.06em] text-subtle-foreground">
                    Your strongest overlaps
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {match.strongMatches.map((skill) => (
                      <Badge key={skill} tone="accent">
                        {skill}
                      </Badge>
                    ))}
                  </div>
                </>
              ) : null}

              {match.partialMatches.length > 0 ? (
                <>
                  <p className="mt-4 text-xs font-semibold uppercase tracking-[0.06em] text-subtle-foreground">
                    Also relevant
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {match.partialMatches.map((skill) => (
                      <Badge key={skill}>{skill}</Badge>
                    ))}
                  </div>
                </>
              ) : null}
            </CardBody>
          </Card>

          {match.criticalMissingRequirements.length > 0 ||
          match.missingRequirements.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Gaps</CardTitle>
              </CardHeader>
              <CardBody className="pt-0 space-y-4">
                {match.criticalMissingRequirements.length > 0 ? (
                  <div>
                    <p className="text-sm font-medium text-ineligible">
                      Critical — these rule the role out
                    </p>
                    <ul className="mt-2 space-y-1.5">
                      {match.criticalMissingRequirements.map((item) => (
                        <li
                          key={item}
                          className="text-sm leading-relaxed text-muted-foreground"
                        >
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {match.missingRequirements.length > 0 ? (
                  <div>
                    <p className="text-sm font-medium">
                      Nice to have — worth addressing
                    </p>
                    <ul className="mt-2 space-y-1.5">
                      {match.missingRequirements.map((item) => (
                        <li
                          key={item}
                          className="text-sm leading-relaxed text-muted-foreground"
                        >
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {match.concerns.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Worth knowing</CardTitle>
              </CardHeader>
              <CardBody className="pt-0">
                <ul className="space-y-2">
                  {match.concerns.map((item) => (
                    <li
                      key={item}
                      className="text-sm leading-relaxed text-muted-foreground"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>The original posting</CardTitle>
            </CardHeader>
            <CardBody className="pt-0">
              <div className="max-h-[32rem] overflow-y-auto rounded-md border border-border bg-surface-muted p-4">
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-muted-foreground">
                  {opportunity.description}
                </pre>
              </div>
              <p className="mt-3 text-xs text-subtle-foreground">
                Shown as plain text. Posting content is treated strictly as data
                and is never given to the model as an instruction.
              </p>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Score breakdown</CardTitle>
            </CardHeader>
            <CardBody className="pt-0">
              <ScoreBreakdown components={match.components} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Interview likelihood</CardTitle>
            </CardHeader>
            <CardBody className="pt-0">
              <InterviewProbability
                value={match.interviewProbability}
                reason={match.interviewProbabilityReason}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Eligibility</CardTitle>
            </CardHeader>
            <CardBody className="pt-0">
              <EligibilityBadge eligibility={match.eligibility} />
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {match.eligibilityReason}
              </p>
              {opportunity.remoteCountries.length > 0 ? (
                <p className="mt-2 text-xs text-subtle-foreground">
                  Listed countries: {opportunity.remoteCountries.join(", ")}
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardBody className="space-y-2.5 pt-0 text-sm">
              <Detail
                label="Location"
                value={locationLabel(opportunity.city, opportunity.country)}
              />
              <Detail
                label="Arrangement"
                value={
                  opportunity.remoteType === "REMOTE"
                    ? remoteScopeLabel(opportunity.remoteScope)
                    : opportunity.remoteType === "HYBRID"
                      ? "Hybrid"
                      : "Onsite"
                }
              />
              {salary ? <Detail label="Salary" value={salary} /> : null}
              {opportunity.minimumYearsExperience ? (
                <Detail
                  label="Experience asked for"
                  value={`${opportunity.minimumYearsExperience}+ years`}
                />
              ) : null}
              <Detail
                label="Posted"
                value={formatRelativeDate(opportunity.postedAt)}
              />
            </CardBody>
          </Card>

          {opportunity.postings.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  Found in {opportunity.postings.length} place
                  {opportunity.postings.length === 1 ? "" : "s"}
                </CardTitle>
              </CardHeader>
              <CardBody className="pt-0">
                <ul className="space-y-3">
                  {opportunity.postings.map((posting) => (
                    <li key={posting.url}>
                      <a
                        href={posting.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-sm text-accent hover:underline"
                      >
                        {posting.sourceName} ↗
                      </a>
                      {/* Several sources require attribution in their terms. */}
                      {posting.attributionText ? (
                        <p className="mt-1 text-xs leading-relaxed text-subtle-foreground">
                          {posting.attributionText}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
