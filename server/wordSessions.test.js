import test from "node:test";
import assert from "node:assert/strict";
import {
  acknowledgeWordPickerSession,
  activeWordPickerSession,
  cancelWordPickerSession,
  clearWordPickerSessions,
  completeWordPickerSession,
  consumeWordPickerSession,
  createWordPickerSession,
  parseWordCitationData,
  pendingWordPickerSession,
  serializeWordCitationData,
  visibleWordPickerSession,
  wordSessionDiagnostics,
} from "./wordSessions.js";

test("parses and sanitizes live citation data", () => {
  const parsed = parseWordCitationData(
    "APA 7th\r\n12\t44-46\tsee\tfor context\r\n12\tduplicate\r\n7\t\tcompare",
  );
  assert.equal(parsed.style, "APA 7th");
  assert.deepEqual(
    parsed.items.map(({ id, locator, prefix }) => ({ id, locator, prefix })),
    [
      { id: 12, locator: "44-46", prefix: "see" },
      { id: 7, locator: "", prefix: "compare" },
    ],
  );
});

test("completes and consumes a Word picker session", () => {
  clearWordPickerSessions();
  const session = createWordPickerSession("Harvard\n2\t10");
  assert.equal(pendingWordPickerSession().id, session.id);
  assert.equal(consumeWordPickerSession(session.id), "PENDING");
  assert.ok(
    completeWordPickerSession(
      session.id,
      { style: "IEEE", items: [{ id: 4, locator: "22" }] },
      new Set([4]),
    ),
  );
  assert.equal(activeWordPickerSession().status, "complete");
  const result = "COMPLETE\nIEEE\n4\t22\t\t";
  assert.equal(consumeWordPickerSession(session.id), result);
  assert.equal(activeWordPickerSession().status, "delivered");
  assert.equal(visibleWordPickerSession(), null);
  assert.equal(consumeWordPickerSession(session.id), result);
  assert.equal(acknowledgeWordPickerSession(session.id), true);
  assert.equal(activeWordPickerSession(), null);
});

test("cancels a Word picker session", () => {
  clearWordPickerSessions();
  const session = createWordPickerSession(serializeWordCitationData("Harvard", []));
  assert.equal(activeWordPickerSession().id, session.id);
  assert.equal(cancelWordPickerSession(session.id), true);
  assert.equal(activeWordPickerSession(), null);
  assert.equal(consumeWordPickerSession(session.id), "CANCELLED");
  assert.equal(wordSessionDiagnostics().length, 0);
});

test("a new Word request cancels an abandoned picker session", () => {
  clearWordPickerSessions();
  const abandoned = createWordPickerSession("Harvard");
  const current = createWordPickerSession("APA 7th");
  assert.equal(consumeWordPickerSession(abandoned.id), "CANCELLED");
  assert.equal(pendingWordPickerSession().id, current.id);
});

test("two Word citations complete back-to-back without restarting the app", () => {
  clearWordPickerSessions();
  const first = createWordPickerSession("Harvard");
  assert.ok(
    completeWordPickerSession(
      first.id,
      { style: "Harvard", items: [{ id: 2, locator: "11" }] },
      new Set([2, 7]),
    ),
  );
  assert.equal(consumeWordPickerSession(first.id), "COMPLETE\nGeneric Harvard\n2\t11\t\t");
  assert.equal(acknowledgeWordPickerSession(first.id), true);

  const second = createWordPickerSession("APA 7th");
  assert.notEqual(second.id, first.id);
  assert.ok(
    completeWordPickerSession(
      second.id,
      { style: "APA 7th", items: [{ id: 7, locator: "24" }] },
      new Set([2, 7]),
    ),
  );
  assert.equal(consumeWordPickerSession(second.id), "COMPLETE\nAPA 7th\n7\t24\t\t");
  assert.equal(acknowledgeWordPickerSession(second.id), true);
  assert.equal(activeWordPickerSession(), null);
});
