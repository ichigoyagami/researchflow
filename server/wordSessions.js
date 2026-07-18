import crypto from "node:crypto";

const STYLES = new Set(["Harvard", "APA 7th", "IEEE", "MLA 9th"]);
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
  return STYLES.has(value) ? value : "Harvard";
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
    const [rawId, locator = "", prefix = "", suffix = "", rawNumber = ""] =
      line.split("\t");
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 1 || seen.has(id)) continue;
    seen.add(id);
    items.push({
      id,
      locator: clean(locator),
      prefix: clean(prefix),
      suffix: clean(suffix),
      number: Math.max(1, Number(rawNumber) || items.length + 1),
    });
    if (items.length === 50) break;
  }
  return { style, items };
}

export function serializeWordCitationData(style, items) {
  const lines = [normalizeWordStyle(style)];
  for (const item of items) {
    lines.push(
      [item.id, clean(item.locator), clean(item.prefix), clean(item.suffix)].join(
        "\t",
      ),
    );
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
  for (const session of sessions.values()) {
    if (["pending", "complete", "delivered"].includes(session.status)) {
      session.status = "cancelled";
      record("superseded", session);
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
    createdAt: session.createdAt,
    expiresAt: new Date(session.expiresAt).toISOString(),
  }));
}

export function completeWordPickerSession(id, payload, allowedSourceIds) {
  removeExpiredSessions();
  const session = sessions.get(id);
  if (!session || session.status !== "pending") return null;
  const seen = new Set();
  const items = [];
  for (const raw of Array.isArray(payload?.items) ? payload.items : []) {
    const sourceId = Number(raw.id);
    if (
      !Number.isInteger(sourceId) ||
      !allowedSourceIds.has(sourceId) ||
      seen.has(sourceId)
    )
      continue;
    seen.add(sourceId);
    items.push({
      id: sourceId,
      locator: clean(raw.locator),
      prefix: clean(raw.prefix),
      suffix: clean(raw.suffix),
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
