import crypto from "node:crypto";
import {
  CITATION_STYLE_OPTIONS,
  DEFAULT_CITATION_STYLE,
  normalizeCitationStyle,
} from "../shared/citations.js";
import {
  sourceDocumentIdentityToken,
  sourcePortableKey,
} from "./portableCitations.js";

const STYLES = new Set(CITATION_STYLE_OPTIONS);
const SESSION_LIFETIME_MS = 15 * 60 * 1000;
const DELIVERED_LIFETIME_MS = 30 * 1000;
const sessions = new Map();
let sessionLogger = null;

const record = (event, session, details = {}) => {
  try {
    sessionLogger?.(event, {
      sessionId: session?.id || null,
      status: session?.status || null,
      editing: Boolean(session?.editing),
      itemCount: session?.items?.length || 0,
      ...details,
    });
  } catch {}
};

export function setWordSessionLogger(logger) {
  sessionLogger = typeof logger === "function" ? logger : null;
}

const clean = (value, limit = 180) =>
  String(value || "")
    .replace(/[\t\r\n]+/g, " ")
    .trim()
    .slice(0, limit);

export function normalizeWordStyle(value) {
  const normalized = normalizeCitationStyle(value);
  return STYLES.has(normalized) ? normalized : DEFAULT_CITATION_STYLE;
}

export function parseWordCitationData(value) {
  const lines = String(value || "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const style = normalizeWordStyle(clean(lines.shift(), 40));
  const seen = new Set();
  const items = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const fields = line.split("\t");
    const [rawId, locator = "", prefix = "", suffix = ""] = fields;
    const fifth = clean(fields[4], 12_000);
    const sixth = clean(fields[5], 12_000);
    const seventh = clean(fields[6], 12_000);
    const numbered = /^\d+$/.test(fifth);
    const portableKey = clean(
      numbered
        ? (/^(?:doi|isbn|key|fp|rfid):/i.test(sixth) ? sixth : "")
        : (/^(?:doi|isbn|key|fp|rfid):/i.test(fifth) ? fifth : ""),
      180,
    );
    const identityToken = numbered
      ? (/^rf3:/i.test(seventh) ? seventh : "")
      : (/^rf3:/i.test(sixth) ? sixth : "");
    const rawNumber = numbered ? fifth : "";
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 1 || seen.has(id)) continue;
    seen.add(id);
    items.push({
      id,
      locator: clean(locator),
      prefix: clean(prefix),
      suffix: clean(suffix),
      number: Math.max(1, Number(rawNumber) || items.length + 1),
      portableKey,
      identityToken,
    });
    if (items.length === 50) break;
  }
  return { style, items };
}

export function serializeWordCitationData(style, items) {
  const lines = [normalizeWordStyle(style)];
  for (const item of items) {
    const fields = [
      item.id,
      clean(item.locator),
      clean(item.prefix),
      clean(item.suffix),
    ];
    if (item.portableKey || item.identityToken) {
      fields.push(clean(item.portableKey, 180));
    }
    if (item.identityToken) fields.push(clean(item.identityToken, 12_000));
    lines.push(fields.join("\t"));
  }
  return lines.join("\n");
}

function removeExpiredSessions() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) {
      record("expired", session);
      sessions.delete(id);
    }
  }
}

export function createWordPickerSession(seed = "") {
  removeExpiredSessions();
  for (const [id, session] of sessions) {
    if (["pending", "complete", "delivered"].includes(session.status)) {
      session.status = "cancelled";
      record("superseded", session);
      sessions.delete(id);
    }
  }
  const parsed = parseWordCitationData(seed);
  const session = {
    id: crypto.randomUUID(),
    style: parsed.style,
    items: parsed.items,
    editing: parsed.items.length > 0,
    status: "pending",
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + SESSION_LIFETIME_MS,
  };
  sessions.set(session.id, session);
  record("started", session);
  return session;
}

export function pendingWordPickerSession() {
  removeExpiredSessions();
  return (
    [...sessions.values()]
      .filter((session) => session.status === "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null
  );
}

export function activeWordPickerSession() {
  removeExpiredSessions();
  return (
    [...sessions.values()]
      .filter((session) =>
        ["pending", "complete", "delivered"].includes(session.status),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null
  );
}

export function visibleWordPickerSession() {
  removeExpiredSessions();
  return (
    [...sessions.values()]
      .filter((session) => ["pending", "complete"].includes(session.status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null
  );
}

export function wordSessionDiagnostics() {
  removeExpiredSessions();
  return [...sessions.values()].map((session) => ({
    id: session.id,
    status: session.status,
    editing: session.editing,
    itemCount: session.items.length,
    approximateBytes: Buffer.byteLength(JSON.stringify(session), "utf8"),
    createdAt: session.createdAt,
    expiresAt: new Date(session.expiresAt).toISOString(),
  }));
}

export function completeWordPickerSession(id, payload, allowedSources) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const seen = new Set();
  const items = [];
  for (const raw of Array.isArray(payload?.items) ? payload.items : []) {
    const sourceId = Number(raw.id);
    const source = allowedSources instanceof Map
      ? allowedSources.get(sourceId)
      : allowedSources?.has(sourceId)
        ? { id: sourceId }
        : null;
    if (
      !Number.isInteger(sourceId) ||
      !source ||
      seen.has(sourceId)
    )
      continue;
    seen.add(sourceId);
    items.push({
      id: sourceId,
      locator: clean(raw.locator),
      prefix: clean(raw.prefix),
      suffix: clean(raw.suffix),
      portableKey: sourcePortableKey(source),
      identityToken: sourceDocumentIdentityToken(source),
    });
    if (items.length === 50) break;
  }
  if (!items.length) return false;
  session.style = normalizeWordStyle(payload?.style);
  session.items = items;
  session.status = "complete";
  record("selection-completed", session);
  return session;
}

export function cancelWordPickerSession(id) {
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

export function acknowledgeWordPickerSession(id) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session || !["complete", "delivered"].includes(session.status))
    return false;
  record("acknowledged", session);
  sessions.delete(id);
  return true;
}

export function consumeWordPickerSession(id) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session) return "CANCELLED";
  if (session.status === "pending") return "PENDING";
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
  return `COMPLETE\n${serializeWordCitationData(session.style, session.items)}`;
}

export function clearWordPickerSessions() {
  sessions.clear();
}
