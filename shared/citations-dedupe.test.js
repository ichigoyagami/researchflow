import test from "node:test";
import assert from "node:assert/strict";
import { deduplicateSources, sourceIdentityKeys } from "./citations.js";

test("deduplicates the same work by canonical DOI even when local IDs differ", () => {
  const sources = deduplicateSources([
    { id: 1, title: "A paper", doi: "https://doi.org/10.1000/ABC" },
    { id: 2, title: "A paper", doi: "DOI: 10.1000/abc." },
  ]);
  assert.equal(sources.length, 1);
});

test("deduplicates DOI-free copies by a strict title, creator, and year fingerprint", () => {
  const sources = deduplicateSources([
    { id: 1, title: "Evidence in Practice", authors: "Smith, Jane", year: "2024" },
    { id: 2, title: "Evidence in Practice", authors: "Smith, J.", year: "2024", publication: "Methods" },
  ]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].publication, "Methods");
  assert.ok(sourceIdentityKeys(sources[0]).some((key) => key.startsWith("work:")));
});

test("does not merge works that only share a title", () => {
  assert.equal(deduplicateSources([
    { id: 1, title: "Editorial", authors: "Smith, Jane", year: "2024" },
    { id: 2, title: "Editorial", authors: "Jones, Alex", year: "2024" },
  ]).length, 2);
});
