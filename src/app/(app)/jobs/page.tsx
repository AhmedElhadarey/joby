"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import {
  EligibilityBadge,
  RecommendationBadge,
  ScoreRing,
} from "@/components/score";
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  Input,
  Spinner,
} from "@/components/ui";
import {
  cn,
  formatRelativeDate,
  formatSalary,
  locationLabel,
  remoteScopeLabel,
} from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

type Filter = "all" | "eligible" | "saved" | "strong";

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "strong", label: "Strong or better" },
  { id: "eligible", label: "Eligible only" },
  { id: "saved", label: "Saved" },
];

export default function JobsPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const feed = useQuery(
    trpc.jobs.feed.queryOptions({
      limit: 100,
      includeRejected: false,
      savedOnly: filter === "saved",
      eligibleOnly: filter === "eligible",
      recommendations:
        filter === "strong"
          ? ["EXCEPTIONAL_MATCH", "STRONG_MATCH"]
          : undefined,
      search: search.trim() || undefined,
    }),
  );

  const invalidate = () => queryClient.invalidateQueries();
  const save = useMutation(trpc.jobs.save.mutationOptions({ onSuccess: invalidate }));
  const unsave = useMutation(trpc.jobs.unsave.mutationOptions({ onSuccess: invalidate }));
  const reject = useMutation(trpc.jobs.reject.mutationOptions({ onSuccess: invalidate }));

  const items = feed.data?.items ?? [];

  return (
    <div className="animate-in space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ranked by how well each role fits your profile. Anything scoring below{" "}
          <span className="tabular font-medium">{feed.data?.threshold ?? 60}</span>{" "}
          is hidden — you can change that in settings.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-md border border-border p-0.5">
          {FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setFilter(option.id)}
              aria-pressed={filter === option.id}
              className={cn(
                "rounded-[5px] px-3 py-1.5 text-sm transition-colors",
                filter === option.id
                  ? "bg-surface-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Filter by title, company, or location…"
          className="max-w-64"
          aria-label="Filter jobs"
        />
        {feed.isFetching ? <Spinner className="text-muted-foreground" /> : null}
      </div>

      {items.length > 0 && items.every((item) => item.isSample) ? (
        <div className="rounded-md border border-unclear/40 bg-unclear/10 px-3 py-2 text-sm text-muted-foreground">
          <strong className="text-foreground">These are sample postings.</strong>{" "}
          Every role below comes from the built-in test corpus — the companies
          and their apply links are invented. The scoring against your CV is
          real; the jobs are not. Live sources are not connected yet.
        </div>
      ) : null}

      {feed.isLoading ? (
        <div className="flex items-center gap-3 py-16 text-muted-foreground">
          <Spinner /> Loading jobs…
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="Nothing to show"
          description={
            filter === "all"
              ? "No opportunities are above your display threshold. Run a search from the dashboard, or lower the threshold in settings."
              : "No opportunities match this filter."
          }
          action={
            filter !== "all" ? (
              <Button onClick={() => setFilter("all")}>Clear filter</Button>
            ) : null
          }
        />
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const salary = formatSalary(
              item.salaryMin,
              item.salaryMax,
              item.salaryCurrency,
              item.salaryPeriod,
            );
            return (
              <li key={item.opportunityId}>
                <Card className="transition-colors hover:border-border-strong">
                  <CardBody className="pt-5">
                    <div className="flex gap-5">
                      <ScoreRing score={item.overallScore} />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                          <div className="min-w-0">
                            <Link
                              href={`/jobs/${item.opportunityId}`}
                              className="text-base font-semibold hover:text-accent"
                            >
                              {item.title}
                            </Link>
                            <p className="flex items-center gap-2 text-sm text-muted-foreground">
                              {item.company}
                              {item.isSample ? (
                                <Badge tone="unclear">Sample</Badge>
                              ) : null}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <RecommendationBadge value={item.recommendation} />
                            <EligibilityBadge eligibility={item.eligibility} />
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                          <span>{locationLabel(item.city, item.country)}</span>
                          <span aria-hidden>·</span>
                          <span>
                            {item.remoteType === "REMOTE"
                              ? remoteScopeLabel(item.remoteScope)
                              : item.remoteType === "HYBRID"
                                ? "Hybrid"
                                : "Onsite"}
                          </span>
                          {salary ? (
                            <>
                              <span aria-hidden>·</span>
                              <span className="tabular">{salary}</span>
                            </>
                          ) : null}
                          <span aria-hidden>·</span>
                          <span>{formatRelativeDate(item.postedAt)}</span>
                          {item.sourceCount > 1 ? (
                            <>
                              <span aria-hidden>·</span>
                              <span>found in {item.sourceCount} places</span>
                            </>
                          ) : null}
                        </div>

                        {item.strongMatches.length > 0 ? (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {item.strongMatches.slice(0, 6).map((skill) => (
                              <Badge key={skill} tone="accent">
                                {skill}
                              </Badge>
                            ))}
                            {item.missingRequirements
                              .slice(0, 2)
                              .map((missing) => (
                                <Badge key={missing} tone="outline">
                                  missing: {missing}
                                </Badge>
                              ))}
                          </div>
                        ) : null}

                        {item.requiresRelocation ? (
                          <p className="mt-3 text-xs text-unclear">
                            Requires relocating to {item.country}.
                          </p>
                        ) : null}

                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          <Button size="sm" asChild>
                            <Link href={`/jobs/${item.opportunityId}`}>
                              View analysis
                            </Link>
                          </Button>
                          <Button
                            size="sm"
                            variant={item.isSaved ? "primary" : "secondary"}
                            onClick={() =>
                              item.isSaved
                                ? unsave.mutate({ opportunityId: item.opportunityId })
                                : save.mutate({ opportunityId: item.opportunityId })
                            }
                          >
                            {item.isSaved ? "Saved" : "Save"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              reject.mutate({ opportunityId: item.opportunityId })
                            }
                          >
                            Not interested
                          </Button>
                          <a
                            href={item.canonicalUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="ml-auto text-xs font-medium text-accent hover:underline"
                          >
                            Open original ↗
                          </a>
                        </div>
                      </div>
                    </div>
                  </CardBody>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
