"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ScoreRing } from "@/components/score";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  Spinner,
} from "@/components/ui";
import { formatRelativeDate } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

export default function DashboardPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [runError, setRunError] = useState<string | null>(null);

  const dashboard = useQuery(trpc.jobs.dashboard.queryOptions());
  const feed = useQuery(trpc.jobs.feed.queryOptions({ limit: 5 }));

  const runSearch = useMutation(
    trpc.jobs.runSearch.mutationOptions({
      onSuccess: async () => {
        setRunError(null);
        await queryClient.invalidateQueries();
      },
      onError: (error) => setRunError(error.message),
    }),
  );

  if (dashboard.isLoading) {
    return (
      <div className="flex items-center gap-3 py-20 text-muted-foreground">
        <Spinner /> Loading your dashboard…
      </div>
    );
  }

  if (dashboard.error) {
    return (
      <EmptyState
        title="The database is not ready"
        description={dashboard.error.message}
      />
    );
  }

  const data = dashboard.data;
  const top = feed.data?.items ?? [];

  return (
    <div className="animate-in space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data?.lastRun
              ? `Last search ${formatRelativeDate(data.lastRun.startedAt)} — ${data.lastRun.postingsDiscovered} postings, ${data.lastRun.duplicatesMerged} duplicate${data.lastRun.duplicatesMerged === 1 ? "" : "s"} merged.`
              : "No search has run yet."}
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => runSearch.mutate()}
          disabled={runSearch.isPending}
        >
          {runSearch.isPending ? <Spinner /> : null}
          {runSearch.isPending ? "Searching…" : "Run a search"}
        </Button>
      </div>

      {runError ? (
        <div className="rounded-md border border-ineligible/40 bg-ineligible/8 px-4 py-3 text-sm text-ineligible">
          {runError}
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Opportunities scored"
          value={data?.total ?? 0}
          hint={`${data?.eligible ?? 0} you are eligible for`}
        />
        <Stat
          label="Strong or better"
          value={(data?.exceptional ?? 0) + (data?.strong ?? 0)}
          hint={`${data?.worthApplying ?? 0} more worth applying to`}
          emphasis
        />
        <Stat
          label="Average score"
          value={data?.averageScore ?? 0}
          hint="Across everything scored"
        />
        <Stat
          label="In your pipeline"
          value={(data?.saved ?? 0) + (data?.applied ?? 0)}
          hint={`${data?.saved ?? 0} saved · ${data?.applied ?? 0} applied`}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader className="flex items-center justify-between">
            <CardTitle>Best matches</CardTitle>
            <Link
              href="/jobs"
              className="text-xs font-medium text-accent hover:underline"
            >
              See all{feed.data ? ` ${feed.data.totalBeforeFilters}` : ""}
            </Link>
          </CardHeader>
          <CardBody className="pt-0">
            {top.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Nothing above your threshold yet. Run a search to populate the
                feed.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {top.map((item) => (
                  <li key={item.opportunityId}>
                    <Link
                      href={`/jobs/${item.opportunityId}`}
                      className="-mx-2 flex items-center gap-4 rounded-md px-2 py-3 transition-colors hover:bg-surface-muted"
                    >
                      <ScoreRing score={item.overallScore} size={44} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {item.title}
                        </p>
                        <p className="truncate text-sm text-muted-foreground">
                          {item.company}
                        </p>
                      </div>
                      {item.eligibility !== "ELIGIBLE" ? (
                        <Badge tone="unclear">Check eligibility</Badge>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Most common gaps</CardTitle>
          </CardHeader>
          <CardBody className="pt-0">
            {data && data.topGaps.length > 0 ? (
              <>
                <ul className="space-y-3">
                  {data.topGaps.map((gap) => (
                    <li key={gap.skill}>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-medium">{gap.skill}</span>
                        <span className="tabular text-xs text-muted-foreground">
                          {gap.percentage}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.max(4, gap.percentage)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-xs leading-relaxed text-subtle-foreground">
                  Share of the {data.analyzedOpportunities} roles you are
                  eligible for that ask for something your CV does not mention.
                  Computed only from postings actually collected.
                </p>
              </>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No gaps identified yet.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      {data?.lastRun?.sourceResults?.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Last search run</CardTitle>
          </CardHeader>
          <CardBody className="pt-0">
            <ul className="space-y-2">
              {data.lastRun.sourceResults.map((source) => (
                <li
                  key={source.sourceId}
                  className="flex items-center justify-between gap-4 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className={
                        source.ok
                          ? "size-1.5 rounded-full bg-eligible"
                          : "size-1.5 rounded-full bg-ineligible"
                      }
                    />
                    <span className="font-mono text-xs">{source.sourceId}</span>
                  </span>
                  <span className="tabular text-xs text-muted-foreground">
                    {source.ok
                      ? `${source.count} postings · ${source.durationMs}ms`
                      : (source.error ?? "failed")}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-subtle-foreground">
              {data.lastRun.deeplyAnalyzed} opportunit
              {data.lastRun.deeplyAnalyzed === 1 ? "y" : "ies"} sent to the model
              for explanation. Everything else was decided by deterministic
              rules, which cost nothing.
            </p>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  emphasis = false,
}: {
  label: string;
  value: number;
  hint: string;
  emphasis?: boolean;
}) {
  return (
    <Card>
      <CardBody className="pt-5">
        <p className="text-xs font-medium uppercase tracking-[0.06em] text-subtle-foreground">
          {label}
        </p>
        <p
          className={
            emphasis
              ? "tabular mt-2 text-3xl font-semibold text-accent"
              : "tabular mt-2 text-3xl font-semibold"
          }
        >
          {value}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardBody>
    </Card>
  );
}
