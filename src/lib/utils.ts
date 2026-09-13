import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Score → the token that colours it. Used for text, bars and rings alike. */
export function scoreTone(score: number): string {
  if (score >= 90) return "score-exceptional";
  if (score >= 80) return "score-strong";
  if (score >= 70) return "score-worth";
  if (score >= 60) return "score-stretch";
  return "score-skip";
}

const RECOMMENDATION_LABELS: Record<string, string> = {
  EXCEPTIONAL_MATCH: "Exceptional match",
  STRONG_MATCH: "Strong match",
  WORTH_APPLYING: "Worth applying",
  STRETCH: "Stretch",
  SKIP: "Skip",
};

export function recommendationLabel(value: string): string {
  return RECOMMENDATION_LABELS[value] ?? value;
}

const SENIORITY_LABELS: Record<string, string> = {
  INTERN: "Intern",
  JUNIOR: "Junior",
  MID: "Mid-level",
  SENIOR: "Senior",
  STAFF: "Staff",
  PRINCIPAL: "Principal",
  LEAD: "Lead",
  MANAGER: "Manager",
  DIRECTOR: "Director",
  UNKNOWN: "Not stated",
};

export function seniorityLabel(value: string): string {
  return SENIORITY_LABELS[value] ?? value;
}

const REMOTE_SCOPE_LABELS: Record<string, string> = {
  REMOTE_GLOBAL: "Remote worldwide",
  REMOTE_EMEA: "Remote in EMEA",
  REMOTE_EU_ONLY: "Remote in the EU only",
  REMOTE_US_ONLY: "Remote in the US only",
  REMOTE_SPECIFIC_COUNTRIES: "Remote in listed countries",
  REMOTE_UNKNOWN: "Remote scope unstated",
};

export function remoteScopeLabel(value: string): string {
  return REMOTE_SCOPE_LABELS[value] ?? value;
}

/** How a period reads on a card. Null means the source never said. */
const PERIOD_SUFFIX: Record<string, string> = {
  HOUR: "an hour",
  DAY: "a day",
  WEEK: "a week",
  MONTH: "a month",
  YEAR: "a year",
};

export function formatSalary(
  min: number | null,
  max: number | null,
  currency: string | null,
  period?: string | null,
): string | null {
  if (min == null && max == null) return null;
  const unit = currency ?? "";
  // A rate is quoted to the cent; a yearly figure reads better rounded to
  // thousands. Showing "23.52k" or a bare "23–32" both misinform.
  const format = (value: number): string =>
    value >= 10_000
      ? `${Math.round(value / 1000)}k`
      : Number.isInteger(value)
        ? String(value)
        : value.toFixed(2);

  const range =
    min != null && max != null && min !== max
      ? `${format(min)}–${format(max)}`
      : format((min ?? max)!);

  const suffix = period ? PERIOD_SUFFIX[period] : undefined;
  return [range, unit, suffix].filter(Boolean).join(" ").trim();
}

export function formatRelativeDate(date: Date | string | null): string {
  if (!date) return "date unknown";
  const then = typeof date === "string" ? new Date(date) : date;
  const days = Math.floor((Date.now() - then.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "a month ago" : `${months} months ago`;
}

export function locationLabel(
  city: string | null,
  country: string | null,
): string {
  return [city, country].filter(Boolean).join(", ") || "Location not stated";
}
