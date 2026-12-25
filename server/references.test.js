import test from "node:test";
import assert from "node:assert/strict";
import {
  bibliographyEntries,
  DEFAULT_CITATION_STYLE,
  splitReferences,
  extractIdentifiers,
  crossrefToReference,
  formatCitation,
  formatReference,
  parseCreators,
  recordsFromSpreadsheet,
  exportReferences,
  prepareReferencesForVerification,
  verificationReasons,
} from "./references.js";

test("splits numbered bibliography entries", () => {
  const references = splitReferences(
    "1. Smith, J. (2022). A useful paper. https://doi.org/10.1000/xyz123\n2. Schön, D. (1983). The Reflective Practitioner.",
  );
  assert.equal(references.length, 2);
  assert.equal(references[0].doi, "10.1000/xyz123");
  assert.equal(references[1].year, "1983");
});

test("extracts common identifiers", () => {
  const reference = extractIdentifiers(
    "Book title. ISBN 978-0-465-06878-4. PMID: 12345678",
  );
  assert.equal(reference.isbn, "9780465068784");
  assert.equal(reference.pmid, "12345678");
});

test("formats and exports without fabricating stored fields", () => {
  const reference = {
    authors: "Smith, Jane",
    year: 2024,
    title: "Evidence",
    publication: "Research Journal",
    doi: "10.1/a",
  };
  assert.match(formatReference(reference, "Harvard"), /Smith/);
  assert.match(exportReferences([reference], "bibtex"), /@article/);
});

test("preserves every creator and formats two- and three-author Harvard citations", () => {
  const creators = parseCreators("Laura Bisaillon, Janet Rankin");
  assert.deepEqual(creators.map(({ given, family }) => ({ given, family })), [
    { given: "Laura", family: "Bisaillon" },
    { given: "Janet", family: "Rankin" },
  ]);
  const source = {
    creators,
    year: "2013",
    title: "Navigating the Politics of Fieldwork Using Institutional Ethnography: Strategies for Practice",
    type: "Journal Article",
    publication: "Forum Qualitative Sozialforschung / Forum: Qualitative Social Research",
    volume: "14",
    issue: "1",
    doi: "10.17169/fqs-14.1.1829",
    accessed: "2026-07-18",
  };
  assert.equal(formatCitation([source], [{ locator: "24" }], "Harvard"), "(Bisaillon and Rankin, 2013, p. 24)");
  const reference = formatReference(source, "Harvard");
  assert.match(reference, /^Bisaillon, L\. and Rankin, J\. 2013\./);
  assert.match(reference, /14\(1\)/);
  assert.match(reference, /https:\/\/doi\.org\/10\.17169\/fqs-14\.1\.1829/);
  const third = { given: "Alex", family: "Smith" };
  assert.equal(formatCitation([{ ...source, creators: [...creators, third] }], [{}], "Harvard"), "(Bisaillon et al., 2013)");
  assert.match(formatReference({ ...source, creators: [...creators, third] }, "Harvard"), /Bisaillon, L\., Rankin, J\. and Smith, A\./);
});

test("uses Cite Them Right Harvard by default", () => {
  const source = {
    id: 1,
    authors: "Bisaillon, Laura; Rankin, Janet; Smith, Alex",
    year: "2013",
    title: "Navigating fieldwork",
    type: "Journal Article",
    publication: "Research Journal",
    volume: "14",
    issue: "1",
    pages: "1-20",
    doi: "https://doi.org/10.17169/fqs-14.1.1829",
  };
  assert.equal(DEFAULT_CITATION_STYLE, "Cite Them Right Harvard");
  assert.equal(
    formatCitation([source], [{ locator: "24-25" }]),
    "(Bisaillon, Rankin and Smith, 2013, pp. 24-25)",
  );
  assert.equal(
    formatReference(source),
    "Bisaillon, L., Rankin, J. and Smith, A. (2013). 'Navigating fieldwork', Research Journal, 14(1), pp. 1-20. Available at: https://doi.org/10.17169/fqs-14.1.1829.",
  );
});

test("deduplicates references and assigns matching author-year suffixes", () => {
  const alpha = {
    id: 10,
    authors: "Smith, Jane",
    year: "2024",
    title: "Alpha study",
    type: "Journal Article",
    publication: "Research Journal",
    doi: "10.1000/alpha",
  };
  const zulu = { ...alpha, id: 11, title: "Zulu study", doi: "10.1000/zulu" };
  const duplicate = { ...alpha, id: 12, doi: "https://doi.org/10.1000/alpha" };
  const entries = bibliographyEntries([zulu, duplicate, alpha], DEFAULT_CITATION_STYLE);
  assert.equal(entries.length, 2);
  assert.match(entries[0].text, /\(2024a\)/);
  assert.match(entries[1].text, /\(2024b\)/);
  assert.equal(
    formatCitation([zulu], [{}], DEFAULT_CITATION_STYLE, {
      contextSources: [alpha, zulu],
    }),
    "(Smith, 2024b)",
  );
});

test("Crossref and spreadsheet imports retain structured creators and journal fields", () => {
  const matched = crossrefToReference({
    title: ["Fieldwork"], author: [{ given: "Laura", family: "Bisaillon" }, { given: "Janet", family: "Rankin" }],
    published: { "date-parts": [[2013, 1, 1]] }, "container-title": ["FQS"], volume: "14", issue: "1", page: "1-20", DOI: "10.1/example", ISSN: ["1234-5678"], type: "journal-article",
  }, "original");
  assert.equal(matched.creators.length, 2);
  assert.equal(matched.authors, "Bisaillon, Laura; Rankin, Janet");
  assert.equal(matched.volume, "14");
  const [sheet] = recordsFromSpreadsheet([{ "ResearchFlow ID": "rfid:shared-source-1", Title: "Fieldwork", Authors: "Laura Bisaillon, Janet Rankin", Year: "2013", Journal: "FQS", DOI: "10.1/example" }]);
  assert.equal(sheet.creators.length, 2);
  assert.equal(sheet.publication, "FQS");
  assert.equal(sheet.globalId, "rfid:shared-source-1");
  assert.match(exportReferences([sheet], "csv"), /^ResearchFlowID,/);
  assert.match(exportReferences([sheet], "csv"), /rfid:shared-source-1/);
});

test("verifies selected references and preserves the full allowed batch", () => {
  const references = [
    { id: "1", selected: true },
    { id: "2", selected: false },
    { id: "3" },
  ];
  assert.deepEqual(
    prepareReferencesForVerification(references).map(({ id }) => id),
    ["1", "3"],
  );
});

test("explains a missing Crossref match", () => {
  const notes = verificationReasons(
    { original: "An incomplete citation", selected: true },
    null,
    0,
    "no-match",
  );
  assert.ok(notes.some(({ code }) => code === "no-persistent-id"));
  assert.ok(notes.some(({ code }) => code === "no-record"));
  assert.ok(notes.some(({ code }) => code === "missing-imported-year"));
});

test("distinguishes a verification outage from an invalid DOI", () => {
  const notes = verificationReasons(
    { doi: "10.1000/example" },
    null,
    0,
    "service-unavailable",
  );
  assert.ok(notes.some(({ code }) => code === "service-unavailable"));
  assert.ok(notes.some(({ code }) => code === "doi-unchecked"));
  assert.ok(!notes.some(({ code }) => code === "doi-not-found"));
});

test("explains exact, partial, and conflicting matches", () => {
  const exact = verificationReasons(
    { doi: "10.1000/example", year: "2024" },
    {
      doi: "10.1000/example",
      title: "Evidence",
      authors: "Smith, Jane",
      year: "2024",
      publication: "Research Journal",
    },
    100,
  );
  assert.ok(exact.some(({ code }) => code === "exact-doi"));

  const conflicting = verificationReasons(
    { original: "Evidence (2022)", year: "2022" },
    {
      title: "Evidence revised",
      authors: "Smith, Jane",
      year: "2024",
      publication: "Research Journal",
    },
    62,
  );
  assert.ok(conflicting.some(({ code }) => code === "partial-match"));
  assert.ok(conflicting.some(({ code }) => code === "year-mismatch"));
});
