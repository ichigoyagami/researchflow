import test from "node:test";
import assert from "node:assert/strict";
import {
  resolvePortableCitationItems,
  parseSourceDocumentIdentityToken,
  sourceDocumentIdentityToken,
  sourceGlobalId,
  sourcePortableAliases,
  sourcePortableKey,
} from "./portableCitations.js";

const importedSources = [
  {
    id: 91,
    title: "Human-Centered Artificial Intelligence: Reliable, Safe & Trustworthy",
    authors: "Shneiderman, Ben",
    creators: [{ family: "Shneiderman", given: "Ben", role: "author" }],
    year: "2022",
    doi: "10.1093/oso/9780192845290.001.0001",
  },
  {
    id: 92,
    title: "Designing responsible artificial intelligence",
    authors: "Banks, Jaime",
    creators: [{ family: "Banks", given: "Jaime", role: "author" }],
    year: "2017",
  },
];

test("portable citation keys survive different local database ids", () => {
  const portableKey = sourcePortableKey(importedSources[0]);
  assert.equal(portableKey, "doi:10.1093/oso/9780192845290.001.0001");
  const result = resolvePortableCitationItems(
    [{ id: 4, locator: "18", portableKey }],
    importedSources,
    "(Shneiderman, 2022)",
  );
  assert.equal(result.complete, true);
  assert.equal(result.items[0].id, 91);
  assert.equal(result.items[0].method, "portable");
  assert.equal(result.relinkSuggested, true);
});

test("portable DOI aliases normalize DOI labels and URLs", () => {
  assert.equal(
    sourcePortableKey({ title: "Evidence", doi: "DOI: 10.1000/ABC" }),
    "doi:10.1000/abc",
  );
  assert.equal(
    sourcePortableKey({ title: "Evidence", doi: "https://doi.org/10.1000/ABC" }),
    "doi:10.1000/abc",
  );
});

test("document identities carry a global id, aliases, and an embedded source snapshot", () => {
  const token = sourceDocumentIdentityToken(importedSources[0]);
  const identity = parseSourceDocumentIdentityToken(token);
  assert.match(sourceGlobalId(importedSources[0]), /^rfid:doi:/);
  assert.equal(identity.globalId, sourceGlobalId(importedSources[0]));
  assert.equal(identity.source.title, importedSources[0].title);
  assert.ok(identity.aliases.includes(sourcePortableKey(importedSources[0])));

  const result = resolvePortableCitationItems(
    [{ id: 4, portableKey: sourcePortableKey(importedSources[0]), identityToken: token }],
    importedSources,
  );
  assert.equal(result.complete, true);
  assert.equal(result.items[0].method, "global");
  assert.equal(result.items[0].id, 91);
});

test("an embedded snapshot keeps a shared citation renderable before manual replacement", () => {
  const token = sourceDocumentIdentityToken(importedSources[1]);
  const result = resolvePortableCitationItems(
    [{ id: 8, portableKey: sourcePortableKey(importedSources[1]), identityToken: token }],
    [],
  );
  assert.equal(result.complete, false);
  assert.equal(result.renderable, true);
  assert.equal(result.renderItems[0].method, "embedded");
  assert.equal(result.renderItems[0].source.title, importedSources[1].title);
});

test("legacy citations propose a safe author-year relink after library import", () => {
  const result = resolvePortableCitationItems(
    [{ id: 4, locator: "" }],
    importedSources,
    "(Banks, 2017)",
  );
  assert.equal(result.complete, true);
  assert.equal(result.relinkSuggested, true);
  assert.equal(result.items[0].id, 92);
  assert.equal(result.items[0].method, "text-match");
});

test("fingerprint aliases are available when a source has no DOI or ISBN", () => {
  const aliases = sourcePortableAliases(importedSources[1]);
  assert.ok(aliases.some((key) => key.startsWith("fp:")));
});
