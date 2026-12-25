import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import path from "node:path";
import { cleanSoundnessText } from "./soundness.js";

const stripRtf = (value) =>
  String(value || "")
    .replace(/\\par[d]?\b/g, "\n")
    .replace(/\\'[0-9a-fA-F]{2}/g, " ")
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, "")
    .replace(/[{}]/g, "")
    .replace(/\r/g, "");

export async function extractDocumentText({ buffer, fileName }) {
  const extension = path.extname(fileName || "").toLowerCase();
  let text = "";
  let pageCount = null;
  if (extension === ".docx") {
    text = (await mammoth.extractRawText({ buffer })).value;
  } else if (extension === ".pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      text = result.text || "";
      pageCount = Number(result.total) || result.pages?.length || null;
    } finally {
      await parser.destroy().catch(() => {});
    }
  } else if (extension === ".rtf") {
    text = stripRtf(buffer.toString("utf8"));
  } else if ([".txt", ".md"].includes(extension)) {
    text = buffer.toString("utf8");
  } else {
    const error = new Error("Use a PDF, DOCX, RTF, TXT or Markdown document");
    error.code = "SOUNDNESS_FILE_TYPE";
    throw error;
  }
  const fullText = cleanSoundnessText(text, 400_000);
  if (!fullText) {
    const error = new Error(
      extension === ".pdf"
        ? "No readable text was found. This may be a scanned PDF and needs OCR first."
        : "No readable text was found in this document",
    );
    error.code = "SOUNDNESS_NO_TEXT";
    throw error;
  }
  const textLimit = 240_000;
  const output = fullText.slice(0, textLimit);
  const reviewedWordCount =
    output.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length || 0;
  const sourceWordCount =
    fullText.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length || 0;
  return {
    text: output,
    pageCount,
    truncated: fullText.length > textLimit,
    characterCount: output.length,
    sourceCharacterCount: fullText.length,
    wordCount: reviewedWordCount,
    sourceWordCount,
  };
}

export { stripRtf };
