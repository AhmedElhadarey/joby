"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Separator,
  Spinner,
} from "@/components/ui";
import { WatchlistCard } from "@/components/watchlist";
import { KNOWN_INDUSTRIES } from "@/config/industries";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

type Preferences = NonNullable<
  ReturnType<typeof usePreferencesQuery>["data"]
>;

function usePreferencesQuery() {
  const trpc = useTRPC();
  return useQuery(trpc.profile.preferences.queryOptions());
}

export default function SettingsPage() {
  const preferences = usePreferencesQuery();

  if (preferences.isLoading) {
    return (
      <div className="flex items-center gap-3 py-20 text-muted-foreground">
        <Spinner /> Loading settings…
      </div>
    );
  }

  if (!preferences.data) {
    return (
      <p className="py-20 text-sm text-muted-foreground">
        No preferences found. Run `pnpm db:seed` to initialise the database.
      </p>
    );
  }

  // Keyed on the row's last update, so a change from elsewhere reseeds the form
  // by remounting it — which is what state derived from a query should do,
  // rather than syncing with an effect.
  return (
    <SettingsForm
      key={preferences.data.updatedAt.toISOString()}
      preferences={preferences.data}
    />
  );
}

function SettingsForm({ preferences: data }: { preferences: Preferences }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [form, setForm] = useState({
    country: data.country,
    city: data.city ?? "",
    desiredRoles: data.desiredRoles.join(", "),
    desiredCountries: data.desiredCountries.join(", "),
    localJobsEnabled: data.localJobsEnabled,
    remoteJobsEnabled: data.remoteJobsEnabled,
    hybridJobsEnabled: data.hybridJobsEnabled,
    willingToRelocate: data.willingToRelocate,
    requiresVisaSponsorship: data.requiresVisaSponsorship,
    minSalary: data.minSalary?.toString() ?? "",
    salaryCurrency: data.salaryCurrency,
    industriesToAvoid: data.industriesToAvoid.join(", "),
    displayThreshold: data.displayThreshold,
  });
  const [saved, setSaved] = useState(false);

  const update = useMutation(
    trpc.profile.updatePreferences.mutationOptions({
      onSuccess: async () => {
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
        await queryClient.invalidateQueries();
      },
    }),
  );

  const splitList = (value: string): string[] =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

  function submit(): void {
    update.mutate({
      country: form.country.toUpperCase().slice(0, 2),
      city: form.city || null,
      desiredRoles: splitList(form.desiredRoles),
      desiredCountries: splitList(form.desiredCountries).map((c) =>
        c.toUpperCase().slice(0, 2),
      ),
      localJobsEnabled: form.localJobsEnabled,
      remoteJobsEnabled: form.remoteJobsEnabled,
      hybridJobsEnabled: form.hybridJobsEnabled,
      willingToRelocate: form.willingToRelocate,
      requiresVisaSponsorship: form.requiresVisaSponsorship,
      minSalary: form.minSalary ? Number(form.minSalary) : null,
      salaryCurrency: form.salaryCurrency.toUpperCase().slice(0, 3),
      industriesToAvoid: splitList(form.industriesToAvoid),
      displayThreshold: form.displayThreshold,
    });
  }

  return (
    <div className="animate-in max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          What you want, held separately from what your CV says you have done.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Where you are</CardTitle>
        </CardHeader>
        <CardBody className="grid gap-4 pt-0 sm:grid-cols-2">
          <Field
            label="Country"
            hint="Two-letter code. Every remote-eligibility decision is made against this."
          >
            <Input
              value={form.country}
              maxLength={2}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
              placeholder="EG"
            />
          </Field>
          <Field label="City">
            <Input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder="Cairo"
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What you are looking for</CardTitle>
        </CardHeader>
        <CardBody className="space-y-4 pt-0">
          <Field
            label="Target roles"
            hint="Comma separated. These drive the search queries and the relevance ranking."
          >
            <Input
              value={form.desiredRoles}
              onChange={(e) => setForm({ ...form, desiredRoles: e.target.value })}
              placeholder="Senior QA Automation Engineer, SDET"
            />
          </Field>
          <Field
            label="Countries you would work in"
            hint="Two-letter codes, comma separated. Gulf states are treated as fully eligible when you are willing to relocate."
          >
            <Input
              value={form.desiredCountries}
              onChange={(e) =>
                setForm({ ...form, desiredCountries: e.target.value })
              }
              placeholder="EG, AE, SA, QA"
            />
          </Field>

          <div className="flex flex-wrap gap-2">
            <Toggle
              label="Remote"
              value={form.remoteJobsEnabled}
              onChange={(v) => setForm({ ...form, remoteJobsEnabled: v })}
            />
            <Toggle
              label="Onsite"
              value={form.localJobsEnabled}
              onChange={(v) => setForm({ ...form, localJobsEnabled: v })}
            />
            <Toggle
              label="Hybrid"
              value={form.hybridJobsEnabled}
              onChange={(v) => setForm({ ...form, hybridJobsEnabled: v })}
            />
            <Toggle
              label="Open to relocating"
              value={form.willingToRelocate}
              onChange={(v) => setForm({ ...form, willingToRelocate: v })}
            />
            <Toggle
              label="Need visa sponsorship"
              value={form.requiresVisaSponsorship}
              onChange={(v) => setForm({ ...form, requiresVisaSponsorship: v })}
            />
          </div>

          <Separator />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Minimum salary" hint="Leave blank to ignore salary.">
              <Input
                type="number"
                value={form.minSalary}
                onChange={(e) => setForm({ ...form, minSalary: e.target.value })}
                placeholder="45000"
              />
            </Field>
            <Field
              label="Currency"
              hint="Salary is only compared within one currency — no exchange rates are guessed."
            >
              <Input
                value={form.salaryCurrency}
                maxLength={3}
                onChange={(e) =>
                  setForm({ ...form, salaryCurrency: e.target.value })
                }
              />
            </Field>
          </div>

          <Field
            label="Industries to avoid"
            hint={`Comma separated. Roles in these score zero on the domain component. Recognised: ${KNOWN_INDUSTRIES.join(", ")}.`}
          >
            <Input
              value={form.industriesToAvoid}
              onChange={(e) =>
                setForm({ ...form, industriesToAvoid: e.target.value })
              }
              placeholder="gambling, defence"
            />
          </Field>
        </CardBody>
      </Card>

      <WatchlistCard />

      <Card>
        <CardHeader>
          <CardTitle>Feed threshold</CardTitle>
        </CardHeader>
        <CardBody className="pt-0">
          <div className="flex items-center gap-4">
            <input
              type="range"
              min={0}
              max={95}
              step={5}
              value={form.displayThreshold}
              onChange={(e) =>
                setForm({ ...form, displayThreshold: Number(e.target.value) })
              }
              className="h-1.5 flex-1 accent-[var(--accent)]"
              aria-label="Minimum score to display"
            />
            <span className="tabular w-10 text-right text-sm font-medium">
              {form.displayThreshold}
            </span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-subtle-foreground">
            Opportunities scoring below this are hidden from the feed. The
            default of 60 is where a role stops being a realistic application —
            raising it shows only the strongest matches.
          </p>
        </CardBody>
      </Card>

      {data.companiesToAvoid.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Companies you have rejected</CardTitle>
          </CardHeader>
          <CardBody className="pt-0">
            <div className="flex flex-wrap gap-1.5">
              {data.companiesToAvoid.map((company) => (
                <Badge key={company}>{company}</Badge>
              ))}
            </div>
            <p className="mt-3 text-xs text-subtle-foreground">
              Added when you reject a role for the company. This is a
              preference, not a fact about you — it never touches your profile.
            </p>
          </CardBody>
        </Card>
      ) : null}

      <div className="flex items-center gap-3">
        <Button variant="primary" onClick={submit} disabled={update.isPending}>
          {update.isPending ? <Spinner /> : null}
          Save preferences
        </Button>
        {saved ? (
          <span className="text-sm text-eligible">Saved.</span>
        ) : null}
        {update.error ? (
          <span className="text-sm text-ineligible">{update.error.message}</span>
        ) : null}
      </div>

      <p className="text-xs leading-relaxed text-subtle-foreground">
        Changing preferences does not rescore existing matches. Run a search from
        the dashboard to apply them.
      </p>
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={cn(
        "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
        value
          ? "border-transparent bg-accent-soft font-medium text-accent"
          : "border-border-strong text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}
