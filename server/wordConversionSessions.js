import crypto from "node:crypto";
import { DEFAULT_CITATION_STYLE } from "../shared/citations.js";
import { normalizeWordStyle } from "./wordSessions.js";
import {
  sourceDocumentIdentityToken,
  sourcePortableKey,
} from "./portableCitations.js";
import {
  citationMatchSummary,
  detectWordCitationCandidates,
} from "./wordCitationMatcher.js";

const SESSION_LIFETIME_MS = 15 * 60 * 1000;
const DELIVERED_LIFETIME_MS = 30 * 1000;
const sessions = new Map();
let sessionLogger = null;

const clean = (value, limit = 260) =>
  String(value || "")
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);

const record = (event, session, details = {}) => {
  try {
    sessionLogger?.(event, {
      sessionId: session?.id || null,
      status: session?.status || null,
      candidateCount: session?.candidates?.length || 0,
      replacementCount: session?.replacements?.length || 0,
      ...details,
    });
  } catch {}
};

export function setWordConversionLogger(logger) {
  sessionLogger = typeof logger === "function" ? logger : null;
}

const removeExpiredSessions = () => {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) {
      record("expired", session);
      sessions.delete(id);
    }
  }
};

const parseScanPayload = (payload) => {
  const value = String(payload || "");
  const newline = value.indexOf("\n");
  if (newline < 0) return { style: DEFAULT_CITATION_STYLE, documentText: value };
  return {
    style: normalizeWordStyle(value.slice(0, newline).replace(/\r$/, "")),
    documentText: value.slice(newline + 1),
  };
};

export function createWordConversionSession(payload, sources) {
  removeExpiredSessions();
  for (const [id, session] of sessions) {
    if (["pending", "complete", "delivered"].includes(session.status)) {
      session.status = "cancelled";
      record("superseded", session);
      sessions.delete(id);
    }
  }
  const parsed = parseScanPayload(payload);
  const candidates = detectWordCitationCandidates(parsed.documentText, sources);
  const session = {
    id: crypto.randomUUID(),
    style: parsed.style,
    candidates,
    summary: citationMatchSummary(candidates),
    replacements: [],
    focusRequest: null,
    status: "pending",
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + SESSION_LIFETIME_MS,
  };
  sessions.set(session.id, session);
  record("started", session, session.summary);
  return session;
}

export function pendingWordConversionSession() {
  removeExpiredSessions();
  return (
    [...sessions.values()]
      .filter((session) => session.status === "pending")
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ||
    null
  );
}

export function visibleWordConversionSession() {
  removeExpiredSessions();
  return (
    [...sessions.values()]
      .filter((session) => ["pending", "complete"].includes(session.status))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ||
    null
  );
}

export function activeWordConversionSession() {
  removeExpiredSessions();
  return (
    [...sessions.values()]
      .filter((session) =>
        ["pending", "complete", "delivered"].includes(session.status),
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ||
    null
  );
}

export function completeWordConversionSession(id, payload, allowedSources) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const requested = new Map(
    (Array.isArray(payload?.candidates) ? payload.candidates : []).map(
      (candidate) => [String(candidate.id), candidate],
    ),
  );
  const replacements = [];
  for (const candidate of session.candidates) {
    const selection = requested.get(candidate.id);
    if (!selection?.approved) continue;
    const selectedParts = new Map(
      (Array.isArray(selection.parts) ? selection.parts : []).map((part) => [
        String(part.id),
        part,
      ]),
    );
    const items = [];
    let complete = true;
    for (const part of candidate.parts) {
      const selected = selectedParts.get(part.id);
      const sourceId = Number(selected?.sourceId);
      const source = allowedSources instanceof Map
        ? allowedSources.get(sourceId)
        : allowedSources?.has(sourceId)
          ? { id: sourceId }
          : null;
      if (!Number.isInteger(sourceId) || !source) {
        complete = false;
        break;
      }
      items.push({
        id: sourceId,
        locator: clean(selected?.locator ?? part.locator, 80),
        prefix: clean(selected?.prefix ?? part.prefix, 80),
        suffix: clean(selected?.suffix ?? part.suffix, 80),
        portableKey: sourcePortableKey(source),
        identityToken: sourceDocumentIdentityToken(source),
      });
    }
    if (!complete || !items.length) continue;
    replacements.push({
      id: candidate.id,
      start: candidate.start,
      end: candidate.end,
      text: candidate.text,
      items,
    });
  }
  if (!replacements.length) return false;
  session.style = normalizeWordStyle(payload?.style || session.style);
  session.replacements = replacements.sort((left, right) => right.start - left.start);
  session.status = "complete";
  record("review-completed", session);
  return session;
}

export function focusWordConversionCandidate(id, candidateId) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const candidate = session.candidates.find(
    (item) => item.id === String(candidateId || ""),
  );
  if (!candidate) return false;
  session.focusRequest = {
    id: candidate.id,
    start: candidate.start,
    end: candidate.end,
    text: candidate.text,
  };
  record("focus-requested", session, { candidateId: candidate.id });
  return session.focusRequest;
}

export function cancelWordConversionSession(id) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (
    !session ||
    !["pending", "complete", "delivered"].includes(session.status)
  )
    return false;
  session.status = "cancelled";
  record("cancelled", session);
  sessions.delete(id);
  return true;
}

export function cancelActiveWordConversionSession() {
  const session = activeWordConversionSession();
  return session ? cancelWordConversionSession(session.id) : false;
}

export function acknowledgeWordConversionSession(id) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session || !["complete", "delivered"].includes(session.status))
    return false;
  record("acknowledged", session);
  sessions.delete(id);
  return true;
}

const serialize = (session) => {
  const lines = [session.style];
  for (const candidate of session.replacements) {
    lines.push(
      ["C", candidate.start, candidate.end, clean(candidate.text)].join("\t"),
    );
    for (const item of candidate.items) {
      const fields = ["I", item.id, item.locator, item.prefix, item.suffix];
      if (item.portableKey || item.identityToken) fields.push(item.portableKey || "");
      if (item.identityToken) fields.push(item.identityToken);
      lines.push(fields.join("\t"));
    }
    lines.push("E");
  }
  return lines.join("\n");
};

export function consumeWordConversionSession(id) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session) return "CANCELLED";
  if (session.status === "pending") {
    if (session.focusRequest) {
      const focus = session.focusRequest;
      session.focusRequest = null;
      record("focus-delivered-to-word", session, { candidateId: focus.id });
      return ["FOCUS", focus.start, focus.end, clean(focus.text)].join("\n");
    }
    return "PENDING";
  }
  if (session.status === "cancelled") {
    record("cancel-observed-by-word", session);
    sessions.delete(id);
    return "CANCELLED";
  }
  if (session.status !== "delivered") {
    session.status = "delivered";
    session.expiresAt = Date.now() + DELIVERED_LIFETIME_MS;
    record("delivered-to-word", session);
  }
  return `COMPLETE\n${serialize(session)}`;
}

export function publicWordConversionSession() {
  const session = visibleWordConversionSession();
  return session
    ? {
        id: session.id,
        style: session.style,
        candidates: session.candidates,
        summary: session.summary,
        focusCandidateId: session.focusRequest?.id || null,
        status: session.status,
        createdAt: session.createdAt,
      }
    : null;
}

export function wordConversionDiagnostics() {
  removeExpiredSessions();
  return [...sessions.values()].map((session) => ({
    id: session.id,
    status: session.status,
    candidateCount: session.candidates.length,
    replacementCount: session.replacements.length,
    focusCandidateId: session.focusRequest?.id || null,
    summary: session.summary,
    approximateBytes: Buffer.byteLength(JSON.stringify(session), "utf8"),
    createdAt: session.createdAt,
    expiresAt: new Date(session.expiresAt).toISOString(),
  }));
}

export function clearWordConversionSessions() {
  sessions.clear();
}
