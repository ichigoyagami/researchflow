const BASE = "http://127.0.0.1:8787";

async function token() {
  return (await chrome.storage.local.get("researchflowToken")).researchflowToken || "";
}

async function api(path, options = {}, authenticated = true) {
  const headers = {
    "Content-Type": "application/json",
    "X-ResearchFlow-Extension-Version": chrome.runtime.getManifest().version,
    ...(options.headers || {}),
  };
  if (authenticated) headers["X-ResearchFlow-Browser-Token"] = await token();
  const response = await fetch(`${BASE}${path}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "ResearchFlow did not accept the request");
  return body;
}

async function reportDiagnostic(event, details = {}, level = "info") {
  try {
    if (!(await token())) return;
    await api("/api/browser/diagnostic", {
      method: "POST",
      body: JSON.stringify({ event, details, level }),
    });
  } catch {
    // Diagnostics must never interrupt capture or pairing.
  }
}

const isWebPage = (url = "") => /^https?:\/\//i.test(url);
const isMissingReader = (error) =>
  /receiving end does not exist|could not establish connection|message port closed/i.test(String(error?.message || error));

async function extractFromTab(tab) {
  if (!tab?.id) throw new Error("No active browser tab was found");
  if (!isWebPage(tab.url)) {
    throw new Error("Open a normal article, book, or other http(s) webpage. Browser settings, extension pages, and protected PDF viewers cannot be captured.");
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "extract" });
  } catch (error) {
    if (!isMissingReader(error)) throw error;
    await reportDiagnostic("content-reader-missing", { command: "save", recovery: "inject-and-retry" }, "warn");
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
      const extracted = await chrome.tabs.sendMessage(tab.id, { type: "extract" });
      await reportDiagnostic("content-reader-recovered", { command: "save" });
      return extracted;
    } catch (injectionError) {
      await reportDiagnostic("content-reader-injection-failed", {
        command: "save",
        message: String(injectionError?.message || injectionError).slice(0, 500),
      }, "error");
      throw new Error("ResearchFlow could not attach to this page. Refresh the webpage and try again. Browser internal pages and protected PDF viewers cannot be captured.");
    }
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message?.type === "pair") {
      const result = await api("/api/browser/pairing/complete", { method: "POST", body: JSON.stringify({ code: message.code }) }, false);
      await chrome.storage.local.set({ researchflowToken: result.token });
      return { ok: true, ...(await api("/api/browser/ping")) };
    }
    if (message?.type === "status") {
      if (!(await token())) return { ok: false, error: "Not paired" };
      return await api("/api/browser/ping");
    }
    if (message?.type === "save") {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const extracted = await extractFromTab(tab);
      if (!extracted?.metadata) throw new Error("This page does not expose readable citation metadata");
      return await api("/api/browser/capture", {
        method: "POST",
        body: JSON.stringify({ ...extracted.metadata, projectId: message.projectId || null }),
      });
    }
    throw new Error("Unknown connector command");
  })().then(sendResponse).catch(async (error) => {
    if (message?.type === "save") {
      await reportDiagnostic("save-failed", { command: "save", message: String(error?.message || error).slice(0, 500) }, "error");
    }
    sendResponse({ ok: false, error: error.message });
  });
  return true;
});
