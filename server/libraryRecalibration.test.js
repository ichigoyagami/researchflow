import test from "node:test";
import assert from "node:assert/strict";
import { createLibraryRecalibrationManager, metadataMatchScore, refreshedSource, selectBestCandidate } from "./libraryRecalibration.js";

const source = { id: 1, title: "Human Centered Artificial Intelligence", authors: "Shneiderman, Ben", year: "2022", doi: "10.1000/wrong" };

test("selects a uniquely strong bibliographic candidate when the saved DOI is wrong", () => {
  const best = selectBestCandidate(source, [
    { title: "Human-Centered Artificial Intelligence", authors: "Shneiderman, Ben", year: "2022", doi: "10.1093/example" },
    { title: "Artificial Intelligence in Medicine", authors: "Jones, Alex", year: "2020", doi: "10.1000/other" },
  ]);
  assert.equal(best.candidate.doi, "10.1093/example");
  assert.ok(best.score >= 90);
});

test("rejects an ambiguous title search instead of silently changing a DOI", () => {
  const candidates = [
    { title: source.title, authors: source.authors, year: source.year, doi: "10.1/a" },
    { title: source.title, authors: source.authors, year: source.year, doi: "10.1/b" },
  ];
  assert.equal(selectBestCandidate(source, candidates), null);
});

test("refresh preserves user abstract while replacing authoritative bibliographic fields", () => {
  const updated = refreshedSource(
    { ...source, abstract: "My saved abstract" },
    { title: "Human-Centered AI", authors: "Shneiderman, Ben", year: "2022", doi: "10.1093/EXAMPLE", publication: "OUP" },
    "corrected",
  );
  assert.equal(updated.doi, "10.1093/example");
  assert.equal(updated.abstract, "My saved abstract");
  assert.match(updated.verificationNotes[0].label, /corrected/i);
  assert.ok(metadataMatchScore(source, updated) > 60);
});

test("background recalibration corrects a mismatched DOI and exposes progress safely", async () => {
  const saved = [];
  const manager = createLibraryRecalibrationManager({
    listSources: () => [source],
    fetchByDoi: async () => ({ title: "Unrelated paper", authors: "Other, A", year: "2019", doi: source.doi }),
    searchCandidates: async () => [{ title: source.title, authors: source.authors, year: source.year, doi: "10.1093/correct" }],
    saveSource: async (update) => saved.push(update),
  });
  const started = manager.start().job;
  let job = started;
  for (let attempt = 0; attempt < 20 && job.status === "running"; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    job = manager.get(started.id);
  }
  assert.equal(job.status, "complete");
  assert.equal(job.summary.correctedDoi, 1);
  assert.equal(saved[0].doi, "10.1093/correct");
});
