import { describe, expect, it } from "vitest";
import { extractDocumentText, extractDocumentTextSafely } from "./documentText";

describe("extractDocumentText", () => {
  it("normalizes plaintext CV content and caps unsupported binary formats", async () => {
    const extracted = await extractDocumentText(Buffer.from("Ada Lovelace\r\n\r\n\r\nEngineering student\u0000"), "text/plain", "cv.txt");
    expect(extracted).toBe("Ada Lovelace\n\nEngineering student");

    const unsupported = await extractDocumentText(Buffer.from([0, 1, 2]), "image/png", "photo.png");
    expect(unsupported).toBeNull();
  });

  it("returns a non-blocking warning when an underlying PDF or DOCX parser fails", async () => {
    const result = await extractDocumentTextSafely(
      Buffer.from("malformed document"),
      "application/pdf",
      "cv.pdf",
      async () => {
        throw new Error("Malformed PDF");
      }
    );
    expect(result.text).toBeNull();
    expect(result.warning).toContain("safely stored");
  });
});
