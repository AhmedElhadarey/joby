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
  Spinner,
} from "@/components/ui";
import { useTRPC } from "@/trpc/client";

const PROVIDERS = ["greenhouse", "lever", "ashby"] as const;
type Provider = (typeof PROVIDERS)[number];

function isProvider(value: string): value is Provider {
  return (PROVIDERS as readonly string[]).includes(value);
}

interface Board {
  provider: Provider;
  boardToken: string;
  companyName: string;
}

/**
 * Parses `greenhouse:stripe, lever:spotify` into boards.
 *
 * A company name is optional after a second colon; without one the token is
 * shown, which is usually the company name anyway.
 */
function parseBoards(value: string): { boards: Board[]; errors: string[] } {
  const boards: Board[] = [];
  const errors: string[] = [];

  for (const entry of value.split(",").map((e) => e.trim()).filter(Boolean)) {
    const [providerRaw, tokenRaw, nameRaw] = entry.split(":").map((p) => p?.trim());
    const provider = providerRaw?.toLowerCase() ?? "";

    if (!isProvider(provider)) {
      errors.push(`"${entry}" — start with ${PROVIDERS.join(", ")}`);
      continue;
    }
    if (!tokenRaw || !/^[A-Za-z0-9._-]+$/.test(tokenRaw)) {
      errors.push(`"${entry}" — needs a board token, as in ${provider}:acme`);
      continue;
    }
    boards.push({
      provider,
      boardToken: tokenRaw,
      companyName: nameRaw || tokenRaw,
    });
  }
  return { boards, errors };
}

function format(boards: Board[]): string {
  return boards
    .map((b) =>
      b.companyName && b.companyName !== b.boardToken
        ? `${b.provider}:${b.boardToken}:${b.companyName}`
        : `${b.provider}:${b.boardToken}`,
    )
    .join(", ");
}

export function WatchlistCard() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const query = useQuery(trpc.profile.watchlist.queryOptions());

  if (query.isLoading) {
    return (
      <Card>
        <CardBody className="flex items-center gap-3 text-muted-foreground">
          <Spinner /> Loading company boards…
        </CardBody>
      </Card>
    );
  }

  // The column is a plain string, so a row written before a provider existed —
  // or by hand — is dropped here rather than crashing the form.
  const boards: Board[] = (query.data ?? []).flatMap((row) =>
    isProvider(row.provider)
      ? [{ ...row, provider: row.provider }]
      : [],
  );

  return (
    <WatchlistForm
      key={format(boards)}
      initial={boards}
      onSaved={() => queryClient.invalidateQueries()}
    />
  );
}

function WatchlistForm({
  initial,
  onSaved,
}: {
  initial: Board[];
  onSaved: () => void;
}) {
  const trpc = useTRPC();
  const [value, setValue] = useState(format(initial));
  const [saved, setSaved] = useState(false);

  const update = useMutation(
    trpc.profile.updateWatchlist.mutationOptions({
      onSuccess: () => {
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
        onSaved();
      },
    }),
  );

  const { boards, errors } = parseBoards(value);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Company job boards</CardTitle>
      </CardHeader>
      <CardBody className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Greenhouse, Lever and Ashby have no search across companies — every
          lookup needs a board token you already know. Name the companies you
          want watched and their boards are polled on every search. The token is
          the name in the board&rsquo;s own URL:{" "}
          <code className="rounded bg-surface-muted px-1">
            job-boards.greenhouse.io/<strong>stripe</strong>
          </code>
          .
        </p>

        <Field
          label="Boards"
          hint="Comma separated, as provider:token or provider:token:Company Name."
        >
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="greenhouse:stripe, lever:spotify, ashby:ramp"
          />
        </Field>

        {errors.length > 0 ? (
          <ul className="space-y-1 text-sm text-ineligible">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : null}

        {boards.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {boards.map((board) => (
              <Badge key={`${board.provider}:${board.boardToken}`}>
                {board.provider} · {board.companyName}
              </Badge>
            ))}
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <Button
            onClick={() => update.mutate({ boards })}
            disabled={update.isPending || errors.length > 0}
          >
            {update.isPending ? "Saving…" : "Save boards"}
          </Button>
          {saved ? (
            <span className="text-sm text-eligible">Saved</span>
          ) : null}
          {update.isError ? (
            <span className="text-sm text-ineligible">
              {update.error.message}
            </span>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}
