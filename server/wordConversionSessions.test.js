import test from "node:test";
import assert from "node:assert/strict";
import {
  acknowledgeWordConversionSession,
  cancelWordConversionSession,
  clearWordConversionSessions,
  completeWordConversionSession,
  consumeWordConversionSession,
  createWordConversionSession,
  focusWordConversionCandidate,
  publicWordConversionSession,
  wordConversionDiagnostics,
} from "./wordConversionSessions.js";

const sources = [
  {
    id: 11,
    title: "Human-centered AI",
    creators: [{ given: "Ben", family: "Shneiderman", role: "author" }],
    authors: "Ben Shneiderman",
    year: "2022",
  },
];

test.beforeEach(() => clearWordConversionSessions());

test("creates, reviews, delivers, and acknowledges a Word conversion", () => {
  const session = createWordConversionSession(
    "Harvard\nResearch supports this (Shneiderman, 2022, p. 8).",
    sources,
  );
  assert.equal(session.candidates.length, 1);
  assert.equal(publicWordConversionSession().id, session.id);
  const candidate = session.candidates[0];
  const completed = completeWordConversionSession(
    session.id,
    {
      style: "APA 7th",
      candidates: [
        {
          id: candidate.id,
          approved: true,
          parts: [
            {
              id: candidate.parts[0].id,
              sourceId: 11,
              locator: "8",
            },
          ],
        },
      ],
    },
    new Set([11]),
  );
  assert.equal(completed.status, "complete");
  const result = consumeWordConversionSession(session.id);
  assert.match(result, /^COMPLETE\nAPA 7th\nC\t/);
  assert.match(result, /\nI\t11\t8\t\t/);
  assert.equal(acknowledgeWordConversionSession(session.id), true);
  assert.equal(publicWordConversionSession(), null);
});

test("a detected citation can be selected in Word without ending review", () => {
  const session = createWordConversionSession(
    "Harvard\nEvidence (Banks, 2017) matters.",
    sources,
  );
  const candidate = session.candidates[0];
  const focus = focusWordConversionCandidate(session.id, candidate.id);
  assert.equal(focus.id, candidate.id);
  assert.equal(
    consumeWordConversionSession(session.id),
    ["FOCUS", candidate.start, candidate.end, candidate.text].join("\n"),
  );
  assert.equal(consumeWordConversionSession(session.id), "PENDING");
  assert.equal(publicWordConversionSession().id, session.id);
});

test("does not replace a partially reviewed grouped citation", () => {
  const second = { ...sources[0], id: 12, title: "Later study", year: "2023" };
  const session = createWordConversionSession(
    "Harvard\n(Shneiderman, 2022; Shneiderman, 2023)",
    [...sources, second],
  );
  const candidate = session.candidates[0];
  const result = completeWordConversionSession(
    session.id,
    {
      candidates: [
        {
          id: candidate.id,
          approved: true,
          parts: [{ id: candidate.parts[0].id, sourceId: 11 }],
        },
      ],
    },
    new Set([11, 12]),
  );
  assert.equal(result, false);
});

test("a cancelled conversion cannot be completed later", () => {
  const session = createWordConversionSession(
    "Harvard\n(Shneiderman, 2022)",
    sources,
  );
  assert.equal(cancelWordConversionSession(session.id), true);
  assert.equal(consumeWordConversionSession(session.id), "CANCELLED");
  assert.equal(
    completeWordConversionSession(session.id, {}, new Set([11])),
    null,
  );
  assert.equal(wordConversionDiagnostics().length, 0);
});
