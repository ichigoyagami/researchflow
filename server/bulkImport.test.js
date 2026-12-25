import test from "node:test";
import assert from "node:assert/strict";
import { importSourcesIndividually } from "./bulkImport.js";

function importer(existing = []) {
  const saved = [...existing];
  let nextId = 100;
  return {
    saved,
    run(items) {
      return importSourcesIndividually(items, {
        getExistingSources: () => saved,
        insertSource: (item) => {
          if (!String(item.title || item.original || "").trim()) {
            const error = new Error("A source title or original reference is required");
            error.code = "SOURCE_TITLE_REQUIRED";
            throw error;
          }
          const source = { ...item, id: nextId++ };
          saved.push(source);
          return source;
        },
      });
    },
  };
}

test("bulk import adds valid records while reporting an existing DOI duplicate", () => {
  const harness = importer([
    { id: 7, title: "Already saved", doi: "10.1000/ABC" },
  ]);
  const result = harness.run([
    { importId: "first", title: "Duplicate", doi: "https://doi.org/10.1000/abc" },
    { importId: "second", title: "New source", doi: "10.1000/new" },
  ]);
  assert.deepEqual(result.summary, { received: 2, added: 1, duplicates: 1, trashedDuplicates: 0, failed: 0 });
  assert.equal(result.results[0].status, "duplicate");
  assert.equal(result.results[0].existing.id, 7);
  assert.match(result.results[0].message, /Already saved/);
  assert.equal(result.results[1].status, "added");
});

test("bulk import reports duplicates inside the same batch without rolling back", () => {
  const harness = importer();
  const result = harness.run([
    { importId: 1, title: "First", doi: "10.2000/same" },
    { importId: 2, title: "Second", doi: "DOI: 10.2000/SAME" },
  ]);
  assert.equal(result.summary.added, 1);
  assert.equal(result.summary.duplicates, 1);
  assert.equal(result.results[1].existing.title, "First");
});

test("bulk import normalizes ISBNs and identifies the conflicting record", () => {
  const harness = importer([{ id: 8, title: "Book", isbn: "978-0-12-345678-9" }]);
  const result = harness.run([{ importId: 3, title: "Copy", isbn: "9780123456789" }]);
  assert.equal(result.results[0].reason, "duplicate-isbn");
  assert.equal(result.results[0].existing.id, 8);
});

test("a missing title is a per-record failure and later records are still added", () => {
  const harness = importer();
  const result = harness.run([
    { importId: "bad", doi: "10.3000/no-title" },
    { importId: "good", title: "Good record" },
  ]);
  assert.deepEqual(result.summary, { received: 2, added: 1, duplicates: 0, trashedDuplicates: 0, failed: 1 });
  assert.equal(result.results[0].reason, "missing-title");
  assert.equal(result.results[1].status, "added");
});

test("re-importing RDF-style metadata without DOI or ISBN is reported as a duplicate", () => {
  const harness = importer([
    { id: 9, title: "A Human-Centred Framework", authors: "Rahman, Zaman", year: "2026" },
  ]);
  const result = harness.run([
    { importId: "rdf-1", title: "A Human-Centred Framework", authors: "Rahman, Zaman", year: "2026" },
  ]);
  assert.equal(result.summary.added, 0);
  assert.equal(result.summary.duplicates, 1);
  assert.equal(result.results[0].reason, "duplicate-metadata");
});

test("a matching source in Trash blocks import and is identified clearly", () => {
  const harness = importer([
    { id: 10, title: "Trashed research", doi: "10.4000/trashed", deleted_at: "2026-08-13" },
  ]);
  const result = harness.run([
    { importId: "rdf-2", title: "Trashed research copy", doi: "10.4000/trashed" },
  ]);
  assert.equal(result.summary.trashedDuplicates, 1);
  assert.equal(result.results[0].reason, "duplicate-trash-doi");
  assert.equal(result.results[0].existing.trashed, true);
  assert.match(result.results[0].message, /in Trash/);
});

test("a ResearchFlow RDF global id prevents a second copy even when metadata changed", () => {
  const harness = importer([
    { id: 11, globalId: "rfid:shared-record-11", title: "Original title", year: "2025" },
  ]);
  const result = harness.run([
    { importId: "rdf-3", globalId: "rfid:shared-record-11", title: "Edited title", year: "2026" },
  ]);
  assert.equal(result.summary.added, 0);
  assert.equal(result.results[0].reason, "duplicate-researchflow-id");
  assert.equal(result.results[0].existing.id, 11);
});
