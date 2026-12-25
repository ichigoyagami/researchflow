import test from "node:test";
import assert from "node:assert/strict";
import {
  acknowledgeWordUsageChange,
  cancelWordUsageSession,
  clearWordUsageSessions,
  consumeWordUsageSession,
  createWordUsageSession,
  focusWordUsageOccurrence,
  publicWordUsageSession,
  relinkWordUsageOccurrences,
  replaceWordUsageOccurrence,
  wordUsageDiagnostics,
} from "./wordUsageSessions.js";

const sources = [
  {
    id: 11,
    title: "Human-centered AI",
    authors: "Shneiderman, Ben",
    year: "2022",
    publication: "Oxford University Press",
  },
];

test.beforeEach(() => clearWordUsageSessions());

test("lists and locates live Word citation occurrences without closing review", () => {
  const data = "Harvard%0A11%098%09%09";
  const session = createWordUsageSession(
    `Harvard\nU\tcitation-key\t25\t45\t(Shneiderman, 2022)\tThis claim uses AI research.%0D\t${data}`,
    sources,
  );
  assert.equal(session.occurrences.length, 1);
  assert.equal(session.occurrences[0].sourceIds[0], 11);
  assert.equal(session.occurrences[0].context, "This claim uses AI research.");
  const occurrence = session.occurrences[0];
  assert.equal(
    focusWordUsageOccurrence(session.id, occurrence.id).id,
    occurrence.id,
  );
  assert.equal(
    consumeWordUsageSession(session.id),
    ["FOCUS", 25, 45, "(Shneiderman, 2022)"].join("\n"),
  );
  assert.equal(consumeWordUsageSession(session.id), "PENDING");
  assert.equal(publicWordUsageSession().id, session.id);
});

test("closing citation usage releases Word", () => {
  const session = createWordUsageSession(
    "Harvard\nU\tkey\t1\t10\t(Test)\tContext\tHarvard%0A11%09%09%09",
    sources,
  );
  assert.equal(cancelWordUsageSession(session.id), true);
  assert.equal(consumeWordUsageSession(session.id), "CANCELLED");
  assert.equal(publicWordUsageSession(), null);
  assert.equal(wordUsageDiagnostics().length, 0);
});

test("relinks an older shared citation to the imported Library", () => {
  const session = createWordUsageSession(
    "Harvard\nU\tshared-key\t1\t20\t(Shneiderman, 2022)\tContext\tHarvard%0A4%09%09%09",
    sources,
  );
  assert.equal(session.occurrences[0].connectionStatus, "relink");
  assert.equal(relinkWordUsageOccurrences(session.id, session.occurrences[0].id), 1);
  const response = consumeWordUsageSession(session.id);
  assert.match(response, /^RELINK\nusage-1\nshared-key\n1\n20\n/);
  assert.match(response, /11%09%09%09fp%3A|11%09%09%09/);
  assert.equal(response.split("\n").length, 8);
  assert.match(response.split("\n")[7], /Shneiderman/);
});

test("manually replaces an unmatched shared citation with a fresh Library source", () => {
  const session = createWordUsageSession(
    "Harvard\nU\tshared-key\t1\t20\t(Unknown, 2020)\tContext\tHarvard%0A99%09%09%09",
    sources,
  );
  assert.equal(session.occurrences[0].connectionStatus, "missing");
  assert.equal(
    replaceWordUsageOccurrence(
      session.id,
      session.occurrences[0].id,
      [{ id: 11 }],
      new Map([[11, sources[0]]]),
    ),
    1,
  );
  assert.equal(session.occurrences[0].connectionStatus, "replacing");
  const response = consumeWordUsageSession(session.id);
  assert.match(response, /^REPLACE\nusage-1\nshared-key\n1\n20\n/);
  assert.match(response, /rf3:/);
  assert.equal(acknowledgeWordUsageChange(session.id, "usage-1", true), true);
  assert.equal(session.occurrences[0].connectionStatus, "connected");
});

test("repairs each item in a grouped shared citation in its original order", () => {
  const replacementSources = [
    { id: 21, title: "First source", authors: "Alpha, Ada", year: "2020" },
    { id: 22, title: "Second source", authors: "Beta, Ben", year: "2021" },
  ];
  const session = createWordUsageSession(
    "Harvard\nU\tshared-group\t1\t42\t(Missing One, 2020; Missing Two, 2021)\tContext\tHarvard%0A91%09%09%09%0A92%09%09%09",
    replacementSources,
  );
  const occurrence = session.occurrences[0];
  assert.equal(occurrence.connectionStatus, "missing");
  assert.deepEqual(occurrence.parts.map((part) => part.original), [
    "Missing One, 2020",
    "Missing Two, 2021",
  ]);
  assert.equal(
    replaceWordUsageOccurrence(
      session.id,
      occurrence.id,
      [
        { partId: "part-2", sourceId: 22 },
        { partId: "part-1", sourceId: 21 },
      ],
      new Map(replacementSources.map((source) => [source.id, source])),
    ),
    2,
  );
  assert.deepEqual(occurrence.sourceIds, [21, 22]);
  const response = consumeWordUsageSession(session.id);
  assert.match(response.split("\n")[7], /Alpha.*Beta/);
});

test("an unacknowledged Word repair times out instead of retaining stuck state", () => {
  const session = createWordUsageSession(
    "Harvard\nU\tshared-key\t1\t20\t(Unknown, 2020)\tContext\tHarvard%0A99%09%09%09",
    sources,
  );
  replaceWordUsageOccurrence(
    session.id,
    "usage-1",
    [{ partId: "part-1", sourceId: 11 }],
    new Map([[11, sources[0]]]),
  );
  consumeWordUsageSession(session.id);
  assert.equal(session.occurrences[0].connectionStatus, "applying");
  session.deliveredChanges[0].expiresAt = 0;
  publicWordUsageSession();
  assert.equal(session.occurrences[0].connectionStatus, "replace-failed");
  assert.equal(wordUsageDiagnostics()[0].deliveredChangeCount, 0);
});
