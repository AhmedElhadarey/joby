import { describe, expect, it } from "vitest";

import { formatSalary } from "@/lib/utils";

describe("formatSalary", () => {
  it("says which period a rate is quoted in", () => {
    // "23.52–32.46 USD" on its own reads as a yearly salary of twenty-three
    // dollars. The unit is the point.
    expect(formatSalary(23.52, 32.46, "USD", "HOUR")).toBe(
      "23.52–32.46 USD an hour",
    );
  });

  it("rounds a yearly figure but keeps the cents on a rate", () => {
    expect(formatSalary(85_000, 100_000, "USD", "YEAR")).toBe(
      "85k–100k USD a year",
    );
    expect(formatSalary(6, null, "USD", "HOUR")).toBe("6 USD an hour");
  });

  it("says nothing about the period when the source did not", () => {
    expect(formatSalary(85_000, 100_000, "USD", null)).toBe("85k–100k USD");
  });

  it("collapses a range that is not a range", () => {
    expect(formatSalary(55, 55, "USD", "HOUR")).toBe("55 USD an hour");
  });

  it("is null when there is no salary", () => {
    expect(formatSalary(null, null, "USD", "YEAR")).toBeNull();
  });
});
