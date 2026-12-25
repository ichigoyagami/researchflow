import test from "node:test";
import assert from "node:assert/strict";
import { doiResolverUrl, normalizeDoi } from "./doi.js";

test("normalizes DOI labels, legacy resolver URLs, encoding, and tracking parameters", () => {
  assert.equal(normalizeDoi(" DOI: 10.1000/XYZ.123. "), "10.1000/xyz.123");
  assert.equal(
    normalizeDoi("https://dx.doi.org/10.1000/Test%281%29?utm_source=mail"),
    "10.1000/test(1)",
  );
});

test("preserves balanced suffix punctuation and rejects non-DOIs", () => {
  assert.equal(normalizeDoi("10.1000/example(2024)"), "10.1000/example(2024)");
  assert.equal(normalizeDoi("https://example.org/article/123"), "");
});

test("builds a canonical resolver URL without letting suffix characters become URL syntax", () => {
  assert.equal(
    doiResolverUrl("doi:10.1000/a?b#c"),
    "https://doi.org/10.1000/a%3Fb%23c",
  );
});
