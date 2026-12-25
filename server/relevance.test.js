import test from "node:test";
import assert from "node:assert/strict";
import {
  assessCitationRelevance,
  localRelevanceAssessment,
} from "./relevance.js";

const source = {
  id: 7,
  title: "Administrative burden and access to public services",
  abstract:
    "Administrative processes and compliance costs can reduce access to public services.",
  evidence: [],
  tags: ["administrative burden", "access"],
};

test("local relevance is transparent about its evidence basis", () => {
  const result = localRelevanceAssessment({
    source,
    question: "How does administrative burden reduce access to services?",
    context: "",
  });
  assert.ok(result.score >= 45);
  assert.equal(result.basis, "abstract");
  assert.equal(result.stance, "unclear");
  assert.match(result.limitation, /abstract and metadata/);
});

test("relevance assessment falls back locally without an API key", async () => {
  const result = await assessCitationRelevance({
    sources: [source],
    question: "",
    context: "Administrative burden can restrict service access.",
    apiKey: "",
  });
  assert.equal(result.provider, "Local comparison");
  assert.equal(result.results.length, 1);
  assert.match(result.warning, /No OpenAI API key/);
});

test("relevance assessment requires a claim or research question", async () => {
  await assert.rejects(
    () =>
      assessCitationRelevance({
        sources: [source],
        question: "",
        context: "",
        apiKey: "",
      }),
    /research question/,
  );
});

