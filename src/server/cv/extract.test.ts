import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  extractCv,
  hashText,
  sanitizeStoredFilename,
  sniffMimeType,
} from "./extract";

const PDF_MAGIC = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const ZIP_MAGIC = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);

describe("sniffMimeType", () => {
  it("recognises a PDF by its bytes, not its extension", () => {
    expect(sniffMimeType(PDF_MAGIC)).toBe("application/pdf");
  });

  it("recognises a DOCX container", () => {
    expect(sniffMimeType(ZIP_MAGIC)).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
  });

  it("rejects anything else, whatever the browser claimed", () => {
    expect(sniffMimeType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    expect(sniffMimeType(new TextEncoder().encode("<?php system($_GET"))).toBeNull();
  });
});

describe("sanitizeStoredFilename", () => {
  it("strips path traversal and shell-significant characters", () => {
    const safe = sanitizeStoredFilename("../../etc/passwd; rm -rf /");
    expect(safe).not.toContain("/");
    expect(safe).not.toContain("..");
    expect(safe).not.toContain(";");
  });
});

describe("hashText", () => {
  it("is stable for identical text", () => {
    expect(hashText("abc")).toBe(hashText("abc"));
    expect(hashText("abc")).not.toBe(hashText("abd"));
  });
});

/**
 * Runs against a real CV when one is present in cv/.
 *
 * That directory is gitignored — it holds personal data — so this suite skips
 * cleanly on a machine without one. It exists because synthetic CVs never
 * reproduce the two-column layouts, ligatures and embedded fonts that break
 * text extraction in practice.
 */
const cvDir = join(process.cwd(), "cv");
const realCvs = (() => {
  try {
    return readdirSync(cvDir).filter((f) => /\.(pdf|docx)$/i.test(f));
  } catch {
    return [];
  }
})();

describe.skipIf(realCvs.length === 0)("extraction against a real CV", () => {
  it.each(realCvs)("reads usable text from %s", async (filename) => {
    const bytes = new Uint8Array(readFileSync(join(cvDir, filename)));
    const mimeType = sniffMimeType(bytes);
    expect(mimeType).not.toBeNull();

    const result = await extractCv(bytes, mimeType!);

    expect(result.diagnostics.wordCount).toBeGreaterThan(150);
    // A broken text layer shows up as replacement characters, not as an error.
    expect(result.diagnostics.replacementCharRatio).toBeLessThan(0.01);
    expect(result.contentHash).toHaveLength(64);
    // Bullets are normalised to a single form so downstream parsing sees one.
    expect(result.text).not.toContain("»»");
  });
});

describe.skipIf(realCvs.length === 0)(
  "reconstructs the page's line structure",
  () => {
    it("keeps a date range on the same line as the role it belongs to", async () => {
      // pdf.js emits a two-column CV as one whole date column followed by the
      // job blocks, in a different order — which attached every date to the
      // wrong employer, and made the analysis report a role held in 2020 as
      // the candidate's current one. Lines are now rebuilt from glyph
      // coordinates, so a date sits beside the role it belongs to.
      const bytes = new Uint8Array(readFileSync(join(cvDir, realCvs[0])));
      const { text } = await extractCv(bytes, sniffMimeType(bytes)!);

      const roleLines = text
        .split("\n")
        .filter((line) => /\b(engineer|developer|analyst|manager)\b/i.test(line));

      expect(roleLines.length).toBeGreaterThan(0);
      // At least one role line must carry its own year, rather than every date
      // being stranded in a block of its own.
      expect(roleLines.some((line) => /\b(19|20)\d{2}\b/.test(line))).toBe(true);
    });
  },
);

describe.skipIf(realCvs.length === 0)("extractCv leaves the caller's bytes intact", () => {
  it("does not detach the input buffer", async () => {
    // pdf.js takes ownership of the buffer it is given. When that was the
    // caller's array, storing the original file after extraction failed with
    // "Cannot perform Construct on a detached ArrayBuffer".
    const bytes = new Uint8Array(readFileSync(join(cvDir, realCvs[0])));
    const sizeBefore = bytes.byteLength;

    await extractCv(bytes, sniffMimeType(bytes)!);

    expect(bytes.byteLength).toBe(sizeBefore);
    expect(() => Buffer.from(bytes)).not.toThrow();
  });
});

describe("extractCv rejects unusable input", () => {
  it("explains that a scanned image needs converting rather than failing opaquely", async () => {
    // A valid but text-free PDF: the case a scanned CV actually produces.
    const emptyPdf = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF",
    );
    await expect(extractCv(emptyPdf, "application/pdf")).rejects.toThrow(
      /scanned image|could not be read/i,
    );
  });
});
