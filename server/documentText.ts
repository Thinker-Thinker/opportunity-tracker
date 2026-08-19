import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";

const MAX_EXTRACTED_CHARACTERS = 60_000;

function normalizeText(value: string) {
  return value.replace(/\u0000/g, "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_EXTRACTED_CHARACTERS);
}

export async function extractDocumentText(buffer: Buffer, mimeType: string, filename: string): Promise<string | null> {
  const extension = filename.toLowerCase().split(".").pop() ?? "";
  const normalizedMime = mimeType.toLowerCase();

  if (normalizedMime === "application/pdf" || extension === "pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      return normalizeText((await parser.getText()).text);
    } finally {
      await parser.destroy();
    }
  }

  if (
    normalizedMime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    extension === "docx"
  ) {
    const result = await mammoth.extractRawText({ buffer });
    return normalizeText(result.value);
  }

  if (normalizedMime.startsWith("text/") || extension === "txt") {
    return normalizeText(buffer.toString("utf8"));
  }

  return null;
}

export async function extractDocumentTextSafely(
  buffer: Buffer,
  mimeType: string,
  filename: string,
  extractor: typeof extractDocumentText = extractDocumentText
) {
  try {
    return { text: await extractor(buffer, mimeType, filename), warning: null as string | null };
  } catch {
    return {
      text: null,
      warning: "The file is safely stored, but Atlas could not read its text. You can still add your CV details manually in Profile.",
    };
  }
}
