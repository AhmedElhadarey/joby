import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { ATS_PROVIDERS } from "@/server/job-sources";
import { loadWatchlist, saveWatchlist } from "@/server/db/repository";

import { schema } from "@/server/db/client";

import { router, userProcedure } from "../init";

export const profileRouter = router({
  /** The candidate profile as derived from the most recent CV. */
  get: userProcedure.query(async ({ ctx }) => {
    const profile = await ctx.db.query.candidateProfiles.findFirst({
      where: eq(schema.candidateProfiles.userId, ctx.userId),
      orderBy: desc(schema.candidateProfiles.createdAt),
      with: {
        cv: true,
        skills: { with: { skill: true } },
        workExperiences: true,
        education: true,
        certifications: true,
      },
    });
    if (!profile) return null;

    return {
      id: profile.id,
      fullName: profile.fullName,
      nameClaimStatus: profile.nameClaimStatus,
      summary: profile.summary,
      totalYearsExperience: profile.totalYearsExperience,
      currentSeniority: profile.currentSeniority,
      currentRole: profile.currentRole,
      suggestedRoles: profile.suggestedRoles,
      locationCity: profile.locationCity,
      locationCountry: profile.locationCountry,
      leadershipExperience: profile.leadershipExperience,
      managementExperience: profile.managementExperience,
      languages: profile.languages,
      industries: profile.industries,
      achievements: profile.achievements,
      strengths: profile.strengths,
      weaknesses: profile.weaknesses,
      atsKeywords: profile.atsKeywords,
      missingInformation: profile.missingInformation,
      createdAt: profile.createdAt,
      cv: {
        originalFilename: profile.cv.originalFilename,
        byteSize: profile.cv.byteSize,
        createdAt: profile.cv.createdAt,
      },
      skills: profile.skills
        .map((s) => ({
          name: s.skill.displayName,
          level: s.level,
          yearsOfExperience: s.yearsOfExperience,
        }))
        .sort((a, b) => (a.level === b.level ? 0 : a.level === "PRIMARY" ? -1 : 1)),
      workExperiences: [...profile.workExperiences]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((w) => ({
          companyName: w.companyName,
          title: w.title,
          seniority: w.seniority,
          startDate: w.startDate,
          endDate: w.endDate,
          isCurrent: w.isCurrent,
          location: w.location,
          bullets: w.bullets,
          technologies: w.technologies,
        })),
      education: profile.education,
      certifications: profile.certifications,
    };
  }),

  preferences: userProcedure.query(async ({ ctx }) => {
    const row = await ctx.db.query.candidatePreferences.findFirst({
      where: eq(schema.candidatePreferences.userId, ctx.userId),
    });
    return row ?? null;
  }),

  updatePreferences: userProcedure
    .input(
      z.object({
        country: z.string().length(2).optional(),
        city: z.string().max(120).nullable().optional(),
        desiredRoles: z.array(z.string().max(120)).max(12).optional(),
        desiredCountries: z.array(z.string().length(2)).max(20).optional(),
        localJobsEnabled: z.boolean().optional(),
        remoteJobsEnabled: z.boolean().optional(),
        hybridJobsEnabled: z.boolean().optional(),
        willingToRelocate: z.boolean().optional(),
        requiresVisaSponsorship: z.boolean().optional(),
        minSalary: z.number().int().min(0).max(10_000_000).nullable().optional(),
        salaryCurrency: z.string().max(3).optional(),
        industriesOfInterest: z.array(z.string().max(80)).max(20).optional(),
        industriesToAvoid: z.array(z.string().max(80)).max(20).optional(),
        companiesToAvoid: z.array(z.string().max(120)).max(100).optional(),
        displayThreshold: z.number().int().min(0).max(100).optional(),
        notifyThreshold: z.number().int().min(0).max(100).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const country = input.country?.toUpperCase();
      await ctx.db
        .update(schema.candidatePreferences)
        .set({
          ...input,
          ...(country ? { country } : {}),
          ...(input.desiredCountries
            ? {
                desiredCountries: input.desiredCountries.map((c) =>
                  c.toUpperCase(),
                ),
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.candidatePreferences.userId, ctx.userId));
      return { ok: true };
    }),
  /** Company ATS boards to poll. See `loadWatchlist`. */
  watchlist: userProcedure.query(async () => {
    return await loadWatchlist();
  }),

  updateWatchlist: userProcedure
    .input(
      z.object({
        boards: z
          .array(
            z.object({
              provider: z.enum(ATS_PROVIDERS),
              boardToken: z
                .string()
                .min(1)
                .max(120)
                // Board tokens appear verbatim in a URL path.
                .regex(
                  /^[A-Za-z0-9._-]+$/,
                  "A board token is the name in the board URL: letters, digits, dot, dash or underscore",
                ),
              companyName: z.string().min(1).max(160),
            }),
          )
          .max(50),
      }),
    )
    .mutation(async ({ input }) => {
      await saveWatchlist(input.boards);
      return { ok: true };
    }),
});