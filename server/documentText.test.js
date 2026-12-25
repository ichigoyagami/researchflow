import test from "node:test";
import assert from "node:assert/strict";
import { extractDocumentText, stripRtf } from "./documentText.js";

test("plain-text documents are extracted without being stored", async () => {
  const result = await extractDocumentText({
    buffer: Buffer.from("A research proposal with readable evidence and a clear analytical purpose."),
    fileName: "proposal.txt",
  });
  assert.match(result.text, /research proposal/);
  assert.equal(result.truncated, false);
  assert.ok(result.wordCount >= 9);
  assert.equal(result.sourceWordCount, result.wordCount);
  assert.equal(result.sourceCharacterCount, result.characterCount);
});

test("basic RTF formatting is removed for review", async () => {
  const raw = "{\\rtf1\\ansi A clear claim.\\par Supporting evidence follows.}";
  assert.match(stripRtf(raw), /A clear claim/);
  const result = await extractDocumentText({ buffer: Buffer.from(raw), fileName: "essay.rtf" });
  assert.match(result.text, /Supporting evidence follows/);
  assert.doesNotMatch(result.text, /\\rtf/);
});

test("unsupported document types are rejected explicitly", async () => {
  await assert.rejects(
    () => extractDocumentText({ buffer: Buffer.from("content"), fileName: "legacy.doc" }),
    /PDF, DOCX, RTF, TXT or Markdown/,
  );
});
