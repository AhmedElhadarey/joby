import { NextResponse } from "next/server";

import { db, schema } from "@/server/db/client";
import { env } from "@/server/env";
import { CvUploadError, ingestCv } from "@/server/services/cv";

export const maxDuration = 600;

/**
 * CV upload.
 *
 * A route handler rather than a tRPC procedure because this takes multipart
 * form data. Validation lives in the service, so the same rules apply wherever
 * a CV enters the system.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const [user] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .limit(1);

  if (!user) {
    return NextResponse.json(
      { error: "No user found. Run `pnpm db:seed` first." },
      { status: 412 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected a multipart form upload." },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file was attached." }, { status: 400 });
  }

  // Checked before reading the body into memory as well as inside the service.
  if (file.size > env.MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      {
        error: `That file is larger than the ${(env.MAX_UPLOAD_BYTES / 1024 / 1024).toFixed(0)} MB limit.`,
      },
      { status: 413 },
    );
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await ingestCv(user.id, {
      bytes,
      filename: file.name,
      declaredMimeType: file.type,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof CvUploadError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    // Never echo the underlying error: it can contain CV text.
    console.error(
      "CV ingest failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      {
        error:
          "The CV could not be analysed. Check that the AI provider is configured and try again.",
      },
      { status: 500 },
    );
  }
}
