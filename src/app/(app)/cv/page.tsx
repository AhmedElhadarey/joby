"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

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
import { seniorityLabel } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

export default function CvPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const profile = useQuery(trpc.profile.get.queryOptions());

  async function upload(file: File): Promise<void> {
    setUploading(true);
    setError(null);
    setNotice(null);

    const body = new FormData();
    body.append("file", file);

    try {
      const response = await fetch("/api/cv/upload", { method: "POST", body });
      const payload: unknown = await response.json();

      if (!response.ok) {
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "The upload failed.";
        setError(message);
        return;
      }

      const result = payload as { skillCount: number; diagnostics: { wordCount: number } };
      setNotice(
        `Read ${result.diagnostics.wordCount} words and identified ${result.skillCount} skills. Run a search to score jobs against the new profile.`,
      );
      await queryClient.invalidateQueries();
    } catch {
      setError("The upload could not be sent. Is the server still running?");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const data = profile.data;

  return (
    <div className="animate-in space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your CV</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Everything the system knows about you comes from this document.
            Nothing here is invented.
          </p>
        </div>
        <div>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            id="cv-upload"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <Button
            variant="primary"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? <Spinner /> : null}
            {uploading ? "Analysing…" : data ? "Replace CV" : "Upload a CV"}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-ineligible/40 bg-ineligible/8 px-4 py-3 text-sm text-ineligible">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="rounded-md border border-eligible/40 bg-eligible/8 px-4 py-3 text-sm text-eligible">
          {notice}
        </div>
      ) : null}
      {uploading ? (
        <p className="text-sm text-muted-foreground">
          Reading the document and building your profile. This usually takes
          two to three minutes — the model reads the whole CV and writes a full
          structured profile. Leave the tab open.
        </p>
      ) : null}

      {profile.isLoading ? (
        <div className="flex items-center gap-3 py-16 text-muted-foreground">
          <Spinner /> Loading profile…
        </div>
      ) : !data ? (
        <EmptyState
          title="No CV yet"
          description="Upload a PDF or DOCX and it will be parsed into a structured profile. The original file is stored on this machine and never overwritten."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Profile</CardTitle>
              </CardHeader>
              <CardBody className="pt-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-semibold">
                    {data.fullName ?? "Name not found in the document"}
                  </span>
                  {data.nameClaimStatus !== "KNOWN" ? (
                    <Badge tone="unclear">Name not stated in the CV body</Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {data.currentRole ?? "Current role not stated"} ·{" "}
                  {seniorityLabel(data.currentSeniority)}
                  {data.totalYearsExperience
                    ? ` · about ${data.totalYearsExperience} years`
                    : ""}
                </p>
                <Separator className="my-4" />
                <p className="text-sm leading-relaxed">{data.summary}</p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Experience</CardTitle>
              </CardHeader>
              <CardBody className="space-y-5 pt-0">
                {data.workExperiences.map((role, index) => (
                  <div key={`${role.companyName}-${index}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-medium">{role.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {role.startDate ?? "?"} –{" "}
                        {role.isCurrent ? "present" : (role.endDate ?? "?")}
                      </p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {role.companyName}
                      {role.location ? ` · ${role.location}` : ""}
                    </p>
                    {role.bullets.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {role.bullets.map((bullet, bulletIndex) => (
                          <li
                            key={bulletIndex}
                            className="text-sm leading-relaxed text-muted-foreground"
                          >
                            • {bullet}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ))}
              </CardBody>
            </Card>
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Skills</CardTitle>
              </CardHeader>
              <CardBody className="pt-0">
                <p className="text-xs font-medium text-subtle-foreground">
                  Core
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {data.skills
                    .filter((s) => s.level === "PRIMARY")
                    .map((s) => (
                      <Badge key={s.name} tone="accent">
                        {s.name}
                        {s.yearsOfExperience ? ` · ${s.yearsOfExperience}y` : ""}
                      </Badge>
                    ))}
                </div>
                <p className="mt-4 text-xs font-medium text-subtle-foreground">
                  Also listed
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {data.skills
                    .filter((s) => s.level === "SECONDARY")
                    .map((s) => (
                      <Badge key={s.name}>{s.name}</Badge>
                    ))}
                </div>
              </CardBody>
            </Card>

            {data.missingInformation.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>What your CV does not say</CardTitle>
                </CardHeader>
                <CardBody className="pt-0">
                  <ul className="space-y-2">
                    {data.missingInformation.map((item) => (
                      <li
                        key={item}
                        className="text-sm leading-relaxed text-muted-foreground"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs leading-relaxed text-subtle-foreground">
                    These are questions, not gaps in your experience. The system
                    asks rather than filling them in — nothing is added to your
                    CV that you did not write.
                  </p>
                </CardBody>
              </Card>
            ) : null}

            {data.weaknesses.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Where the CV is weaker</CardTitle>
                </CardHeader>
                <CardBody className="pt-0">
                  <ul className="space-y-2">
                    {data.weaknesses.map((item) => (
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
                <CardTitle>Source document</CardTitle>
              </CardHeader>
              <CardBody className="space-y-1.5 pt-0 text-sm">
                <p className="font-medium">{data.cv.originalFilename}</p>
                <p className="text-xs text-muted-foreground">
                  {data.cv.byteSize > 0
                    ? `${(data.cv.byteSize / 1024).toFixed(0)} KB · stored locally, never uploaded anywhere`
                    : "Seeded profile — upload a real CV to replace it"}
                </p>
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
