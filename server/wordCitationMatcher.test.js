import test from "node:test";
import assert from "node:assert/strict";
import {
  citationMatchSummary,
  detectWordCitationCandidates,
  matchCitationPart,
  parseCitationPart,
  scoreCitationPart,
} from "./wordCitationMatcher.js";

const sources = [
  {
    id: 1,
    title: "Institutional ethnography in practice",
    creators: [
      { given: "Laura", family: "Bisaillon", role: "author" },
      { given: "Janet", family: "Rankin", role: "author" },
    ],
    authors: "Laura Bisaillon; Janet Rankin",
    year: "2013",
    publication: "Forum Qualitative Sozialforschung",
  },
  {
    id: 2,
    title: "A different article",
    creators: [{ given: "Laura", family: "Bisaillon", role: "author" }],
    authors: "Laura Bisaillon",
    year: "2018",
  },
  {
    id: 3,
    title: "Human-centered AI",
    creators: [{ given: "Ben", family: "Shneiderman", role: "author" }],
    authors: "Ben Shneiderman",
    year: "2022",
  },
];

test("parses Harvard creator, year, prefix, and locator", () => {
  const part = parseCitationPart("see Bisaillon and Rankin, 2013, pp. 44–46");
  assert.equal(part.authorText, "Bisaillon and Rankin");
  assert.equal(part.year, "2013");
  assert.equal(part.locator, "44–46");
  assert.equal(part.prefix.toLowerCase(), "see");
});

test("full, semi, and partial matches are distinguished", () => {
  const full = scoreCitationPart(parseCitationPart("Bisaillon and Rankin, 2013"), sources[0]);
  const semi = scoreCitationPart(parseCitationPart("Bisaillon, 2013"), sources[0]);
  const partial = scoreCitationPart(parseCitationPart("Bisaillon, 2019"), sources[0]);
  assert.equal(full.level, "full");
  assert.equal(semi.level, "semi");
  assert.equal(partial.level, "partial");
});

test("APA ampersands preserve a full two-creator match", () => {
  const part = parseCitationPart("Bisaillon & Rankin, 2013");
  const matched = matchCitationPart(part, sources);
  assert.equal(matched.level, "full");
  assert.equal(matched.selectedSourceId, 1);
});

test("finds grouped plain-text citations and proposes library sources", () => {
  const text = "Prior work (Bisaillon and Rankin, 2013; Shneiderman, 2022, p. 8) supports this claim.";
  const candidates = detectWordCitationCandidates(text, sources);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].parts.length, 2);
  assert.deepEqual(
    candidates[0].parts.map((part) => part.selectedSourceId),
    [1, 3],
  );
  assert.equal(candidates[0].level, "full");
  assert.equal(text.slice(candidates[0].start, candidates[0].end), candidates[0].text);
});

test("plain years and prose parentheses are not treated as citations", () => {
  const candidates = detectWordCitationCandidates(
    "The study began (2020) and ended (published in 2021).",
    sources,
  );
  assert.equal(candidates.length, 0);
});

test("summary reports every confidence class", () => {
  const summary = citationMatchSummary([
    { level: "full" },
    { level: "semi" },
    { level: "partial" },
    { level: "unmatched" },
  ]);
  assert.deepEqual(summary, { total: 4, full: 1, semi: 1, partial: 1, unmatched: 1 });
});
