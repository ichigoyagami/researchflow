import crypto from "node:crypto";
import { formatCitation } from "../shared/citations.js";
import {
  normalizeWordStyle,
  parseWordCitationData,
  serializeWordCitationData,
} from "./wordSessions.js";
import {
  resolvePortableCitationItems,
  sourceDocumentIdentityToken,
  sourcePortableKey,
} from "./portableCitations.js";

const SESSION_LIFETIME_MS = 15 * 60 * 1000;
const CHANGE_ACK_TIMEOUT_MS = 20 * 1000;
const sessions = new Map();
let sessionLogger = null;
const nowIso = () => new Date().toISOString();
const clean = (value, limit = 4_000) =>
  String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
const decode = (value) =>
  String(value || "")
    .replaceAll("%0D", "\r")
    .replaceAll("%0A", "\n")
    .replaceAll("%09", "\t")
    .replaceAll("%25", "%");
const encode = (value) =>
  String(value || "")
    .replaceAll("%", "%25")
    .replaceAll("\t", "%09")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");

const record = (event, session, details = {}) => {
  try {
    sessionLogger?.(event, {
      sessionId: session?.id || null,
      status: session?.status || null,
      occurrenceCount: session?.occurrences?.length || 0,
      ...details,
    });
  } catch {}
};

export function setWordUsageLogger(logger) {
  sessionLogger = typeof logger === "function" ? logger : null;
}

const removeExpired = () => {
  const now = Date.now();
  for (const [id, session] of sessions) {
    const timedOut = (session.deliveredChanges || []).filter(
      (change) => change.expiresAt <= now,
    );
    for (const change of timedOut) {
      const occurrence = session.occurrences.find((entry) => entry.id === change.id);
      if (occurrence && occurrence.connectionStatus === "applying") {
        occurrence.connectionStatus = "replace-failed";
        occurrence.changeError = "Word did not confirm the repair. Retry this citation while the document is open.";
      }
      record("change-timeout", session, { occurrenceId: change.id });
    }
    if (timedOut.length) {
      const expiredIds = new Set(timedOut.map((change) => change.id));
      session.deliveredChanges = session.deliveredChanges.filter(
        (change) => !expiredIds.has(change.id),
      );
    }
    if (session.expiresAt <= now) {
      record("expired", session);
      sessions.delete(id);
    }
  }
};

export function parseWordUsagePayload(payload, sources = []) {
  const lines = String(payload || "").replace(/\r\n?/g, "\n").split("\n");
  const style = normalizeWordStyle(lines.shift() || "");
  const occurrences = [];
  for (const line of lines) {
    if (!line.startsWith("U\t")) continue;
    const [, key, rawStart, rawEnd, encodedText, encodedContext, encodedData] =
      line.split("\t");
    const start = Number(rawStart);
    const end = Number(rawEnd);
    if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) continue;
    const citationData = decode(encodedData);
    const parsed = parseWordCitationData(citationData);
    const citationText = clean(decode(encodedText), 500);
    const resolution = resolvePortableCitationItems(
      parsed.items,
      sources,
      citationText,
    );
    const sourceIds = resolution.items.map((item) => Number(item.id));
    const resolvedByIndex = new Map(
      resolution.items.map((item) => [Number(item.index), item]),
    );
    const structureComplete =
      !resolution.parts.length || resolution.parts.length === parsed.items.length;
    const complete = resolution.complete && structureComplete;
    const legacy = complete && parsed.items.some((item) => !item.portableKey);
    const embeddedSources = resolution.unresolved
      .map((item) => item.embeddedSource)
      .filter(Boolean);
    const connectionStatus = !complete
      ? resolution.unresolved.length > 0 &&
        embeddedSources.length === resolution.unresolved.length
        ? "embedded"
        : "missing"
      : resolution.relinkSuggested
        ? "relink"
        : legacy
          ? "legacy"
          : "connected";
    const suggestedData = complete
      ? serializeWordCitationData(parsed.style || style, resolution.items)
      : "";
    const suggestedRendered = complete
      ? formatCitation(
          resolution.items.map((item) => item.source),
          resolution.items,
          parsed.style || style,
        )
      : "";
    const parts = (resolution.parts || []).map((part, index) => {
      const resolvedItem = resolvedByIndex.get(index);
      return {
        id: part.id || `part-${index + 1}`,
        index,
        original: part.original,
        authorText: part.authorText,
        year: part.year,
        locator: part.locator || parsed.items[index]?.locator || "",
        prefix: part.prefix || parsed.items[index]?.prefix || "",
        suffix: part.suffix || parsed.items[index]?.suffix || "",
        level: part.level,
        ambiguous: Boolean(part.ambiguous),
        selectedSourceId: resolvedItem
          ? Number(resolvedItem.id)
          : part.selectedSourceId && !part.ambiguous
            ? Number(part.selectedSourceId)
            : null,
        suggestions: (part.suggestions || []).slice(0, 8),
      };
    });
    occurrences.push({
      id: `usage-${occurrences.length + 1}`,
      key: clean(decode(key), 120),
      start,
      end,
      text: citationText,
      context: clean(decode(encodedContext), 4_000),
      style: parsed.style || style,
      citationItems: parsed.items,
      sourceIds,
      sources: resolution.items.map((item) => {
        const source = item.source;
        return {
          id: source.id,
          title: source.title,
          authors: source.authors,
          year: source.year,
          publication: source.publication,
          doi: source.doi,
        };
      }),
      embeddedSources,
      connectionStatus,
      suggestedData,
      suggestedRendered,
      parts,
      changeError: "",
      unresolved: resolution.unresolved.map((item) => ({
        index: item.index,
        id: item.id,
        portableKey: item.portableKey,
        ambiguous: item.ambiguous,
        suggestions: item.citationPart?.suggestions?.slice(0, 5) || [],
      })),
    });
    if (occurrences.length >= 1_000) break;
  }
  return { style, occurrences };
}

export function createWordUsageSession(payload, sources) {
  removeExpired();
  for (const [id, session] of sessions) {
    if (session.status === "pending") {
      session.status = "cancelled";
      record("superseded", session);
      sessions.delete(id);
    }
  }
  const parsed = parseWordUsagePayload(payload, sources);
  const session = {
    id: crypto.randomUUID(),
    style: parsed.style,
    occurrences: parsed.occurrences,
    focusRequest: null,
    relinkRequests: [],
    deliveredChanges: [],
    status: "pending",
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + SESSION_LIFETIME_MS,
  };
  sessions.set(session.id, session);
  record("started", session);
  return session;
}

export function visibleWordUsageSession() {
  removeExpired();
  return (
    [...sessions.values()]
      .filter((session) => session.status === "pending")
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ||
    null
  );
}

export function publicWordUsageSession() {
  const session = visibleWordUsageSession();
  return session
    ? {
        id: session.id,
        style: session.style,
        occurrences: session.occurrences.map(({
          citationItems,
          suggestedData,
          suggestedRendered,
          ...occurrence
        }) => occurrence),
        status: session.status,
        createdAt: session.createdAt,
      }
    : null;
}

export function focusWordUsageOccurrence(id, occurrenceId) {
  removeExpired();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const occurrence = session.occurrences.find(
    (entry) => entry.id === String(occurrenceId || ""),
  );
  if (!occurrence) return false;
  session.focusRequest = {
    id: occurrence.id,
    start: occurrence.start,
    end: occurrence.end,
    text: occurrence.text,
  };
  record("focus-requested", session, { occurrenceId: occurrence.id });
  return session.focusRequest;
}

export function relinkWordUsageOccurrences(id, occurrenceId = null) {
  removeExpired();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const requested = occurrenceId
    ? session.occurrences.filter((entry) => entry.id === String(occurrenceId))
    : session.occurrences;
  if (occurrenceId && !requested.length) return false;
  let added = 0;
  for (const occurrence of requested) {
    if (!occurrence.suggestedData || !["relink", "legacy"].includes(occurrence.connectionStatus))
      continue;
    if (session.relinkRequests.some((entry) => entry.id === occurrence.id)) continue;
    session.relinkRequests.push({
      type: "RELINK",
      id: occurrence.id,
      key: occurrence.key,
      start: occurrence.start,
      end: occurrence.end,
      text: occurrence.text,
      data: occurrence.suggestedData,
      rendered: occurrence.suggestedRendered,
    });
    session.deliveredChanges = session.deliveredChanges.filter(
      (entry) => entry.id !== occurrence.id,
    );
    occurrence.citationItems = parseWordCitationData(occurrence.suggestedData).items;
    occurrence.connectionStatus = "relinking";
    occurrence.changeError = "";
    added += 1;
  }
  if (added) record("relink-requested", session, { occurrenceId, added });
  return added;
}

export function replaceWordUsageOccurrence(id, occurrenceId, rawItems, allowedSources) {
  removeExpired();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const occurrence = session.occurrences.find(
    (entry) => entry.id === String(occurrenceId || ""),
  );
  if (!occurrence) return false;
  const requestedItems = Array.isArray(rawItems) ? rawItems : [];
  const requestedByPart = new Map(
    requestedItems
      .filter((raw) => raw?.partId)
      .map((raw) => [String(raw.partId), raw]),
  );
  const orderedRequests = occurrence.parts?.length
    ? occurrence.parts.map((part, index) =>
        requestedByPart.get(String(part.id)) || requestedItems[index] || null,
      )
    : requestedItems;
  if (occurrence.parts?.length && orderedRequests.some((raw) => !raw)) return 0;
  const seen = new Set();
  const items = [];
  for (const [index, raw] of orderedRequests.entries()) {
    const sourceId = Number(raw?.sourceId ?? raw?.id);
    const source = allowedSources instanceof Map
      ? allowedSources.get(sourceId)
      : allowedSources?.has(sourceId)
        ? { id: sourceId }
        : null;
    if (!Number.isInteger(sourceId) || !source || seen.has(sourceId)) continue;
    seen.add(sourceId);
    const previous = occurrence.citationItems[index] || {};
    const part = occurrence.parts?.[index] || {};
    items.push({
      id: sourceId,
      locator: clean(raw?.locator ?? part.locator ?? previous.locator, 180),
      prefix: clean(raw?.prefix ?? part.prefix ?? previous.prefix, 180),
      suffix: clean(raw?.suffix ?? part.suffix ?? previous.suffix, 180),
      portableKey: sourcePortableKey(source),
      identityToken: sourceDocumentIdentityToken(source),
      source,
    });
    if (items.length >= 50) break;
  }
  if (!items.length || (occurrence.parts?.length && items.length !== occurrence.parts.length)) return 0;
  session.relinkRequests = session.relinkRequests.filter(
    (entry) => entry.id !== occurrence.id,
  );
  const data = serializeWordCitationData(session.style, items);
  const rendered = formatCitation(
    items.map((item) => item.source),
    items,
    occurrence.style || session.style,
  );
  session.relinkRequests.push({
    type: "REPLACE",
    id: occurrence.id,
    key: occurrence.key,
    start: occurrence.start,
    end: occurrence.end,
    text: occurrence.text,
    data,
    rendered,
  });
  session.deliveredChanges = session.deliveredChanges.filter(
    (entry) => entry.id !== occurrence.id,
  );
  occurrence.citationItems = items;
  occurrence.sourceIds = items.map((item) => item.id);
  occurrence.sources = items.map(({ source }) => ({
    id: source.id,
    title: source.title,
    authors: source.authors,
    year: source.year,
    publication: source.publication,
    doi: source.doi,
  }));
  occurrence.embeddedSources = [];
  occurrence.suggestedData = data;
  occurrence.suggestedRendered = rendered;
  occurrence.unresolved = [];
  occurrence.connectionStatus = "replacing";
  occurrence.changeError = "";
  record("replacement-requested", session, {
    occurrenceId: occurrence.id,
    itemCount: items.length,
  });
  return items.length;
}

export function acknowledgeWordUsageChange(id, occurrenceId, succeeded) {
  removeExpired();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const occurrence = session.occurrences.find(
    (entry) => entry.id === String(occurrenceId || ""),
  );
  if (!occurrence) return false;
  session.deliveredChanges = session.deliveredChanges.filter(
    (entry) => entry.id !== occurrence.id,
  );
  occurrence.connectionStatus = succeeded ? "connected" : "replace-failed";
  occurrence.changeError = succeeded
    ? ""
    : "Word could not safely repair this field. Reopen Citation Usage and retry it.";
  record(succeeded ? "change-applied" : "change-failed", session, {
    occurrenceId: occurrence.id,
  });
  return true;
}

export function consumeWordUsageSession(id) {
  removeExpired();
  const session = sessions.get(id);
  if (!session) return "CANCELLED";
  if (session.status === "cancelled") {
    record("cancel-observed-by-word", session);
    sessions.delete(id);
    return "CANCELLED";
  }
  if (session.relinkRequests.length) {
    const relink = session.relinkRequests.shift();
    const occurrence = session.occurrences.find((entry) => entry.id === relink.id);
    if (occurrence) occurrence.connectionStatus = "applying";
    session.deliveredChanges.push({
      id: relink.id,
      type: relink.type || "RELINK",
      deliveredAt: nowIso(),
      expiresAt: Date.now() + CHANGE_ACK_TIMEOUT_MS,
    });
    record("relink-delivered-to-word", session, { occurrenceId: relink.id });
    return [
      relink.type || "RELINK",
      relink.id,
      relink.key,
      relink.start,
      relink.end,
      encode(relink.text),
      encode(relink.data),
      encode(relink.rendered),
    ].join("\n");
  }
  if (session.focusRequest) {
    const focus = session.focusRequest;
    session.focusRequest = null;
    record("focus-delivered-to-word", session, { occurrenceId: focus.id });
    return ["FOCUS", focus.start, focus.end, focus.text].join("\n");
  }
  return "PENDING";
}

export function cancelWordUsageSession(id) {
  removeExpired();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return false;
  session.status = "cancelled";
  record("cancelled", session);
  sessions.delete(id);
  return true;
}

export function cancelActiveWordUsageSession() {
  const session = visibleWordUsageSession();
  return session ? cancelWordUsageSession(session.id) : false;
}

export function wordUsageDiagnostics() {
  removeExpired();
  return [...sessions.values()].map((session) => ({
    id: session.id,
    status: session.status,
    occurrenceCount: session.occurrences.length,
    focusOccurrenceId: session.focusRequest?.id || null,
    relinkQueueCount: session.relinkRequests.length,
    deliveredChangeCount: session.deliveredChanges.length,
    approximateBytes: Buffer.byteLength(JSON.stringify(session), "utf8"),
    createdAt: session.createdAt,
    expiresAt: new Date(session.expiresAt).toISOString(),
  }));
}

export function clearWordUsageSessions() {
  sessions.clear();
}
