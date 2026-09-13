import { cn, recommendationLabel, scoreTone } from "@/lib/utils";

import { Badge } from "./ui";

/**
 * Match score visualisation.
 *
 * The score is the primary signal in this product, so it gets a dedicated
 * visual language: one ring for the headline, one bar per component. Both read
 * the same colour scale, so a glance at either communicates the same thing.
 */

export function ScoreRing({
  score,
  size = 64,
  showLabel = true,
}: {
  score: number;
  size?: number;
  showLabel?: boolean;
}) {
  const tone = scoreTone(score);
  const radius = (size - 6) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, score)) / 100) * circumference;

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Match score ${Math.round(score)} out of 100`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={3}
          className="stroke-border"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference}`}
          className={cn("transition-[stroke-dasharray] duration-500", {
            "stroke-score-exceptional": tone === "score-exceptional",
            "stroke-score-strong": tone === "score-strong",
            "stroke-score-worth": tone === "score-worth",
            "stroke-score-stretch": tone === "score-stretch",
            "stroke-score-skip": tone === "score-skip",
          })}
        />
      </svg>
      {showLabel ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className={cn("tabular font-semibold", {
              "text-score-exceptional": tone === "score-exceptional",
              "text-score-strong": tone === "score-strong",
              "text-score-worth": tone === "score-worth",
              "text-score-stretch": tone === "score-stretch",
              "text-score-skip": tone === "score-skip",
            })}
            style={{ fontSize: size * 0.3 }}
          >
            {Math.round(score)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function RecommendationBadge({ value }: { value: string }) {
  const tone =
    value === "EXCEPTIONAL_MATCH" || value === "STRONG_MATCH"
      ? "eligible"
      : value === "SKIP"
        ? "neutral"
        : "outline";
  return <Badge tone={tone}>{recommendationLabel(value)}</Badge>;
}

export function EligibilityBadge({
  eligibility,
  reason,
}: {
  eligibility: string;
  reason?: string | null;
}) {
  const config = {
    ELIGIBLE: { tone: "eligible" as const, icon: "✓", label: "Eligible" },
    UNCLEAR: { tone: "unclear" as const, icon: "!", label: "Eligibility unclear" },
    INELIGIBLE: { tone: "ineligible" as const, icon: "×", label: "Not eligible" },
  }[eligibility] ?? {
    tone: "neutral" as const,
    icon: "?",
    label: eligibility,
  };

  return (
    <Badge tone={config.tone} title={reason ?? undefined}>
      <span aria-hidden className="font-semibold">
        {config.icon}
      </span>
      {config.label}
    </Badge>
  );
}

const COMPONENT_LABELS: Array<{ key: string; label: string; weight: number }> = [
  { key: "skills", label: "Technical skills", weight: 25 },
  { key: "experience", label: "Relevant experience", weight: 20 },
  { key: "seniority", label: "Seniority", weight: 15 },
  { key: "domain", label: "Industry / domain", weight: 10 },
  { key: "leadership", label: "Leadership", weight: 10 },
  { key: "location", label: "Location & eligibility", weight: 10 },
  { key: "careerGrowth", label: "Career growth", weight: 10 },
];

export function ScoreBreakdown({
  components,
}: {
  components: Record<string, number>;
}) {
  return (
    <dl className="space-y-3">
      {COMPONENT_LABELS.map(({ key, label, weight }) => {
        const value = components[key] ?? 0;
        const tone = scoreTone(value);
        return (
          <div key={key} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
            <dt className="text-sm text-foreground">
              {label}
              <span className="ml-2 text-xs text-subtle-foreground">
                weight {weight}
              </span>
            </dt>
            <dd className="tabular text-sm font-medium text-foreground">
              {Math.round(value)}%
            </dd>
            <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-surface-muted">
              <div
                className={cn("h-full rounded-full transition-all duration-500", {
                  "bg-score-exceptional": tone === "score-exceptional",
                  "bg-score-strong": tone === "score-strong",
                  "bg-score-worth": tone === "score-worth",
                  "bg-score-stretch": tone === "score-stretch",
                  "bg-score-skip": tone === "score-skip",
                })}
                style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
              />
            </div>
          </div>
        );
      })}
    </dl>
  );
}

const PROBABILITY_COPY: Record<string, string> = {
  VERY_HIGH: "Very likely to reach an interview",
  HIGH: "Likely to reach an interview",
  MEDIUM: "Could reach an interview",
  LOW: "Unlikely to reach an interview",
};

export function InterviewProbability({
  value,
  reason,
}: {
  value: string;
  reason?: string | null;
}) {
  const filled = { VERY_HIGH: 4, HIGH: 3, MEDIUM: 2, LOW: 1 }[value] ?? 0;
  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="flex gap-1" aria-hidden>
          {[1, 2, 3, 4].map((step) => (
            <span
              key={step}
              className={cn(
                "h-1.5 w-8 rounded-full",
                step <= filled ? "bg-accent" : "bg-surface-muted",
              )}
            />
          ))}
        </div>
        <span className="text-sm font-medium text-foreground">
          {PROBABILITY_COPY[value] ?? value}
        </span>
      </div>
      {reason ? (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {reason}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-subtle-foreground">
        A qualitative estimate from the requirements this posting states — not a
        statistical probability.
      </p>
    </div>
  );
}
