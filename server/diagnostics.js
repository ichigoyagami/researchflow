import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";

const dataDir = process.env.RESEARCHFLOW_DATA_DIR || path.resolve("data");
const logDir = path.join(dataDir, "logs");
const logFile = path.join(logDir, "researchflow.log");
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 800;
let developerMode = false;
let memoryEntries = [];
const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
eventLoopDelay.enable();

fs.mkdirSync(logDir, { recursive: true });

const cleanValue = (value, depth = 0) => {
  if (depth > 5) return "[nested value]";
  if (value == null || typeof value === "boolean" || typeof value === "number")
    return value;
  if (typeof value === "string") return value.replace(/[\r\n]+/g, " ").slice(0, 500);
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => cleanValue(item, depth + 1));
  if (typeof value === "object") {
    const result = {};
    for (const [key, item] of Object.entries(value).slice(0, 40)) {
      if (/token|password|secret|authorization|cookie/i.test(key)) result[key] = "[redacted]";
      else result[key] = cleanValue(item, depth + 1);
    }
    return result;
  }
  return String(value).slice(0, 500);
};

function rotateIfNeeded() {
  try {
    if (fs.statSync(logFile).size < MAX_LOG_BYTES) return;
    const previous = `${logFile}.1`;
    try { fs.unlinkSync(previous); } catch {}
    fs.renameSync(logFile, previous);
  } catch {}
}

export function setDeveloperMode(enabled) {
  developerMode = Boolean(enabled);
}

export function isDeveloperMode() {
  return developerMode;
}

export function logDiagnostic(area, event, details = {}, level = "info", options = {}) {
  if (options.verbose && !developerMode) return null;
  const entry = {
    at: new Date().toISOString(),
    level: ["debug", "info", "warn", "error"].includes(level) ? level : "info",
    area: String(area || "app").slice(0, 40),
    event: String(event || "event").slice(0, 100),
    details: cleanValue(details),
  };
  memoryEntries.push(entry);
  if (memoryEntries.length > MAX_ENTRIES) memoryEntries = memoryEntries.slice(-MAX_ENTRIES);
  try {
    rotateIfNeeded();
    fs.appendFileSync(logFile, `${JSON.stringify(entry)}\n`, "utf8");
  } catch {}
  return entry;
}

function readFileEntries(file) {
  try {
    return fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-MAX_ENTRIES)
      .map((line) => {
        try { return JSON.parse(line); }
        catch { return { at: "", level: "info", area: "legacy", event: line.slice(0, 500), details: {} }; }
      });
  } catch {
    return [];
  }
}

export function diagnosticEntries(limit = 300) {
  const requested = Math.max(1, Math.min(MAX_ENTRIES, Number(limit) || 300));
  const merged = [...readFileEntries(`${logFile}.1`), ...readFileEntries(logFile), ...memoryEntries];
  const seen = new Set();
  return merged
    .filter((entry) => {
      const key = JSON.stringify(entry);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(-requested);
}

export function clearDiagnostics() {
  memoryEntries = [];
  try { fs.writeFileSync(logFile, "", "utf8"); } catch {}
  try { fs.unlinkSync(`${logFile}.1`); } catch {}
}

export function systemDiagnostics() {
  const memory = process.memoryUsage();
  const toMb = (bytes) => Math.round((Number(bytes) / 1024 / 1024) * 10) / 10;
  const toMs = (nanoseconds) => Math.round((Number(nanoseconds) / 1_000_000) * 10) / 10;
  return {
    appVersion: process.env.RESEARCHFLOW_APP_VERSION || "development",
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    osRelease: os.release(),
    developerMode,
    logFile,
    processUptimeSeconds: Math.round(process.uptime()),
    memory: {
      rssMb: toMb(memory.rss),
      heapUsedMb: toMb(memory.heapUsed),
      heapTotalMb: toMb(memory.heapTotal),
      externalMb: toMb(memory.external),
      arrayBuffersMb: toMb(memory.arrayBuffers),
    },
    eventLoopDelayMs: {
      mean: Number.isFinite(eventLoopDelay.mean) ? toMs(eventLoopDelay.mean) : 0,
      p99: Number.isFinite(eventLoopDelay.percentile(99)) ? toMs(eventLoopDelay.percentile(99)) : 0,
      max: Number.isFinite(eventLoopDelay.max) ? toMs(eventLoopDelay.max) : 0,
    },
  };
}

export function diagnosticReport(entries, context = {}) {
  const system = systemDiagnostics();
  const lines = [
    "ResearchFlow diagnostic report",
    `Generated: ${new Date().toISOString()}`,
    `App: ${system.appVersion}`,
    `Platform: ${system.platform} / ${system.osRelease}`,
    `Node: ${system.node}`,
    `Developer mode: ${system.developerMode ? "enabled" : "disabled"}`,
    `Runtime: ${JSON.stringify({ memory: system.memory, eventLoopDelayMs: system.eventLoopDelayMs, uptimeSeconds: system.processUptimeSeconds })}`,
    `Context: ${JSON.stringify(cleanValue(context))}`,
    "",
    "Events (oldest to newest):",
  ];
  for (const entry of entries) {
    lines.push(
      `[${entry.at || "unknown time"}] ${String(entry.level || "info").toUpperCase()} ${entry.area || "app"}.${entry.event || "event"} ${JSON.stringify(entry.details || {})}`,
    );
  }
  return lines.join("\n");
}
