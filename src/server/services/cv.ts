import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { eq } from "drizzle-orm";

import { getAIProvider } from "@/server/ai";
import { db, schema } from "@/server/db/client";
import { ensureSkills } from "@/server/db/repository";
import { env } from "@/server/env";
import { analyzeCv } from "@/server/cv/analyze";
import {
  ACCEPTED_MIME_TYPES,
  CvExtractionError,
  extractCv,
  sanitizeStoredFilename,
  sniffMimeType,
  type CvMimeType,
} from "@/server/cv/extract";
import type { CandidateProfileData } from "@/server/cv/schema";
import { expandSkillPhrase } from "@/server/matching/skills";

export interface CvIngestResult {
  cvId: string;
  profileId: string;
  fullName: string | null;
  currentRole: string | null;
  seniority: string;
  skillCount: number;
  diagnostics: {
    characterCount: number;
    wordCount: number;
    replacementCharRatio: number;
  };
}

export class CvUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CvUploadError";
  }
}

/**
 * Upload → extract → analyse → persist.
 *
 * The file is validated by its bytes, not its declared type, stored outside the
 * web root, and never served back. Its text is sent to the model but never
 * written to a log.
 */
export async function ingestCv(
  userId: string,
  file: { bytes: Uint8Array; filename: string; declaredMimeType: string },
): Promise<CvIngestResult> {
  if (file.bytes.byteLength === 0) {
    throw new CvUploadError("That file is empty.");
  }
  if (file.bytes.byteLength > env.MAX_UPLOAD_BYTES) {
    throw new CvUploadError(
      `That file is ${(file.bytes.byteLength / 1024 / 1024).toFixed(1)} MB. The limit is ${(env.MAX_UPLOAD_BYTES / 1024 / 1024).toFixed(0)} MB.`,
    );
  }

  // The browser's content type is a claim, not evidence.
  const sniffed = sniffMimeType(file.bytes);
  if (!sniffed || !ACCEPTED_MIME_TYPES.includes(sniffed)) {
    throw new CvUploadError(
      "That file is not a PDF or a DOCX. Please upload one of those.",
    );
  }

  let extracted;
  try {
    extracted = await extractCv(file.bytes, sniffed as CvMimeType);
  } catch (error) {
    throw new CvUploadError(
      error instanceof CvExtractionError
        ? error.message
        : "That file could not be read.",
    );
  }

  // UPLOAD_DIR is deliberately configurable, so this path cannot be static.
  // Without the ignore, Turbopack traces the entire project into the server
  // bundle on the assumption that any file might be read at runtime.
  const uploadDir = resolve(/* turbopackIgnore: true */ process.cwd(), env.UPLOAD_DIR);
  await mkdir(uploadDir, { recursive: true });
  const storedName = sanitizeStoredFilename(file.filename);
  const storagePath = join(uploadDir, storedName);
  await writeFile(storagePath, file.bytes, { mode: 0o600 });

  const [cvRow] = await db
    .insert(schema.cvs)
    .values({
      userId,
      storagePath,
      originalFilename: file.filename,
      mimeType: sniffed,
      byteSize: file.bytes.byteLength,
      extractedText: extracted.text,
      contentHash: extracted.contentHash,
      isOriginal: true,
    })
    .returning({ id: schema.cvs.id });

  const analysis = await analyzeCv(extracted.text, getAIProvider());
  const profileId = await persistProfile(userId, cvRow.id, analysis.profile);

  return {
    cvId: cvRow.id,
    profileId,
    fullName: analysis.profile.fullName,
    currentRole: analysis.profile.currentRole,
    seniority: analysis.profile.currentSeniority,
    skillCount: analysis.profile.skills.length,
    diagnostics: extracted.diagnostics,
  };
}

/** Writes an analysed profile and its child rows in one transaction. */
export async function persistProfile(
  userId: string,
  cvId: string,
  profile: CandidateProfileData,
): Promise<string> {
  // A model-authored phrase can name several canonical skills at once, so the
  // profile's skills are expanded before they are stored.
  const expanded = profile.skills.map((s) => ({
    level: s.level,
    yearsOfExperience: s.yearsOfExperience,
    canonical: expandSkillPhrase(s.name),
  }));

  const skillIds = await ensureSkills(expanded.flatMap((s) => s.canonical));

  return db.transaction(async (tx) => {
    // One profile per CV: re-analysing replaces rather than accumulates.
    await tx
      .delete(schema.candidateProfiles)
      .where(eq(schema.candidateProfiles.cvId, cvId));

    const [row] = await tx
      .insert(schema.candidateProfiles)
      .values({
        userId,
        cvId,
        fullName: profile.fullName,
        nameClaimStatus: profile.nameClaimStatus,
        summary: profile.summary,
        totalYearsExperience: profile.totalYearsExperience,
        currentSeniority: profile.currentSeniority,
        currentRole: profile.currentRole,
        locationCity: profile.locationCity,
        locationCountry: profile.locationCountry?.toUpperCase() ?? null,
        leadershipExperience: profile.leadershipExperience,
        managementExperience: profile.managementExperience,
        suggestedRoles: profile.suggestedRoles,
        languages: profile.languages,
        industries: profile.industries,
        projects: profile.projects,
        achievements: profile.achievements,
        strengths: profile.strengths,
        weaknesses: profile.weaknesses,
        atsKeywords: profile.possibleATSKeywords,
        missingInformation: profile.missingInformation,
      })
      .returning({ id: schema.candidateProfiles.id });

    const profileId = row.id;

    // A skill reached through several phrases keeps its strongest level.
    const bySkillId = new Map<
      string,
      { level: "PRIMARY" | "SECONDARY"; yearsOfExperience: number | null }
    >();
    for (const entry of expanded) {
      for (const canonical of entry.canonical) {
        const skillId = skillIds.get(canonical);
        if (!skillId) continue;
        const existing = bySkillId.get(skillId);
        bySkillId.set(skillId, {
          level:
            existing?.level === "PRIMARY" || entry.level === "PRIMARY"
              ? "PRIMARY"
              : "SECONDARY",
          yearsOfExperience:
            existing?.yearsOfExperience ?? entry.yearsOfExperience,
        });
      }
    }

    if (bySkillId.size > 0) {
      await tx
        .insert(schema.candidateSkills)
        .values(
          [...bySkillId].map(([skillId, value]) => ({
            profileId,
            skillId,
            ...value,
          })),
        )
        .onConflictDoNothing();
    }

    if (profile.workExperiences.length > 0) {
      await tx.insert(schema.workExperiences).values(
        profile.workExperiences.map((w, index) => ({
          profileId,
          companyName: w.companyName,
          title: w.title,
          seniority: w.seniority,
          startDate: w.startDate,
          endDate: w.endDate,
          isCurrent: w.isCurrent,
          location: w.location,
          bullets: w.bullets,
          technologies: w.technologies,
          sortOrder: index,
        })),
      );
    }

    if (profile.education.length > 0) {
      await tx.insert(schema.education).values(
        profile.education.map((e) => ({ profileId, ...e })),
      );
    }

    if (profile.certifications.length > 0) {
      await tx.insert(schema.certifications).values(
        profile.certifications.map((c) => ({ profileId, ...c })),
      );
    }

    return profileId;
  });
}
