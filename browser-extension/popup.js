const status = document.querySelector("#status");
const pairing = document.querySelector("#pairing");
const saving = document.querySelector("#saving");
const message = document.querySelector("#message");
const update = document.querySelector("#update");
const project = document.querySelector("#project");
const send = (payload) => chrome.runtime.sendMessage(payload);

async function refresh() {
  const result = await send({ type: "status" }).catch((error) => ({ ok: false, error: error.message }));
  const ready = Boolean(result?.ok);
  status.textContent = ready ? "Connected to the ResearchFlow desktop app" : "Pairing required";
  status.className = `status ${ready ? "ready" : ""}`;
  pairing.hidden = ready;
  saving.hidden = !ready;
  update.hidden = !result?.updateAvailable;
  update.textContent = result?.updateAvailable
    ? `Extension update needed: app ${result.appVersion}, extension ${result.extensionVersion}. Reload the new unpacked folder from the Extensions page.`
    : "";
  if (ready) {
    const stored = (await chrome.storage.local.get("researchflowProjectId")).researchflowProjectId;
    project.replaceChildren(new Option("Unfiled library", ""));
    for (const item of result.projects || []) project.add(new Option(item.name, String(item.id)));
    const preferred = String(stored || result.defaultProjectId || "");
    project.value = [...project.options].some((option) => option.value === preferred) ? preferred : "";
  }
}

document.querySelector("#pair").addEventListener("click", async () => {
  message.textContent = "Pairing…";
  const code = document.querySelector("#code").value.trim();
  const result = await send({ type: "pair", code });
  message.textContent = result?.ok ? "Connector paired." : result?.error || "Pairing failed.";
  if (result?.ok) refresh();
});

document.querySelector("#save").addEventListener("click", async () => {
  message.textContent = "Reading page metadata…";
  await chrome.storage.local.set({ researchflowProjectId: project.value });
  const result = await send({ type: "save", projectId: project.value ? Number(project.value) : null });
  if (!result?.ok) return void (message.textContent = result?.error || "The page could not be saved.");
  message.textContent = result.duplicate ? "Already in your ResearchFlow library." : `Saved: ${result.source?.title || "reference"}`;
});

project.addEventListener("change", () => chrome.storage.local.set({ researchflowProjectId: project.value }));

refresh();
