import React, { useEffect, useMemo, useRef, useState } from "react";
import SharedIcon from "./Icon";
import { nav } from "./data";
import ImportReferences from "./ImportReferences";
import LibraryWorkbench from "./LibraryWorkbench";
import WordCitationPicker from "./WordCitationPicker";
import WordCitationConverter from "./WordCitationConverter";
import WordCitationUsage from "./WordCitationUsage";
import SoundnessReview from "./SoundnessReview";
import {
  bibliographyEntries,
  CITATION_STYLE_OPTIONS,
  DEFAULT_CITATION_STYLE,
  formatReference,
  primaryCreatorFamily,
} from "../shared/citations.js";
import { doiResolverUrl } from "../shared/doi.js";

const I = ({ name, size = 18, ...p }) => {
  return <SharedIcon name={name} size={size} {...p} />;
};
const Avatar = () => <div className="avatar">RZ</div>;
const Badge = ({ children, tone = "" }) => (
  <span className={"badge " + tone}>{children}</span>
);

function App() {
  const [page, setPage] = useState("Home"),
    [sources, setSources] = useState([]),
    [selected, setSelected] = useState(null),
    [search, setSearch] = useState(""),
    [addOpen, setAddOpen] = useState(false),
    [toast, setToast] = useState(""),
    [dark, setDark] = useState(
      () => localStorage.getItem("researchflow-theme") === "dark",
    ),
    [trash, setTrash] = useState([]),
    [projectList, setProjectList] = useState([]),
    [notes, setNotes] = useState([]),
    [activeProjectId, setActiveProjectId] = useState(null),
    [libraryTab, setLibraryTab] = useState("All sources"),
    [wordPicker, setWordPicker] = useState(null),
    [wordConversion, setWordConversion] = useState(null),
    [wordUsage, setWordUsage] = useState(null),
    [wordConnectorOpen, setWordConnectorOpen] = useState(false),
    [browserConnectorOpen, setBrowserConnectorOpen] = useState(false),
    [browserPairing, setBrowserPairing] = useState(null),
    [projectEditorOpen, setProjectEditorOpen] = useState(false),
    [profileBusy, setProfileBusy] = useState(false),
    [profileImportResult, setProfileImportResult] = useState(null),
    [diagnosticsOpen, setDiagnosticsOpen] = useState(false),
    [settings, setSettings] = useState({
      developerMode: false,
      browserDefaultProjectId: null,
      openAIConfigured: false,
      relevanceModel: "gpt-5.6-terra",
      appVersion: "",
    }),
    [wordStatus, setWordStatus] = useState({
      connectorReady: false,
      wordConnected: false,
      lastSeenAt: null,
      session: null,
      conversion: null,
      usage: null,
    }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const lastReloadAt = useRef(0);
  const wordStatusRevision = useRef("");
  const toastTimer = useRef(null);
  const showToast = (m) => {
    setToast(m);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2400);
  };
  const request = async (url, options = {}) => {
    const response = await fetch(url, {
      headers: {
        ...(options.body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...options.headers,
      },
      ...options,
    });
    if (!response.ok) {
      let message = "The operation could not be completed";
      try {
        message = (await response.json()).error || message;
      } catch {}
      throw new Error(message);
    }
    return response.status === 204 ? null : response.json();
  };
  const reload = async () => {
    try {
      const state = await request("/api/state");
      setSources(state.sources);
      setProjectList(state.projects);
      setTrash(state.trash);
      setNotes(state.notes);
      if (state.settings) setSettings(state.settings);
      lastReloadAt.current = Date.now();
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    reload();
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);
  useEffect(() => {
    localStorage.setItem("researchflow-developer-mode", settings.developerMode ? "1" : "0");
  }, [settings.developerMode]);
  useEffect(() => {
    const report = (event, reason) => {
      if (localStorage.getItem("researchflow-developer-mode") !== "1") return;
      const error = reason instanceof Error ? reason : reason?.reason instanceof Error ? reason.reason : null;
      fetch("/api/diagnostics/client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event,
          message: error?.message || String(reason?.message || reason?.reason || "Unknown client error"),
          stack: error?.stack || "",
          page,
        }),
      }).catch(() => {});
    };
    const onError = (event) => report("window-error", event.error || event);
    const onRejection = (event) => report("unhandled-rejection", event);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [page]);
  useEffect(() => {
    const refreshAfterExternalCapture = () => {
      if (Date.now() - lastReloadAt.current >= 5000) reload();
    };
    window.addEventListener("focus", refreshAfterExternalCapture);
    return () => window.removeEventListener("focus", refreshAfterExternalCapture);
  }, []);
  useEffect(() => {
    let stopped = false;
    let timer;
    let activeController;
    const poll = async () => {
      let nextDelay = 5000;
      try {
        activeController = new AbortController();
        const revision = wordStatusRevision.current;
        const route = revision
          ? `/api/desktop/word-status?revision=${encodeURIComponent(revision)}`
          : "/api/desktop/word-status";
        const response = await fetch(route, {
          cache: "no-store",
          signal: activeController.signal,
        });
        if (response.ok) {
          const data = await response.json();
          wordStatusRevision.current = data.revision || wordStatusRevision.current;
          if (data.unchanged) {
            nextDelay = data.wordConnected ? 2200 : 5000;
          } else {
            nextDelay = data.session || data.conversion || data.usage ? 2200 : 5000;
          }
          if (!stopped && !data.unchanged) {
            setWordStatus((current) =>
              JSON.stringify(current) === JSON.stringify(data) ? current : data,
            );
            setWordPicker((current) =>
              !data.session && current?.desktopOnly
                ? current
                : JSON.stringify(current) === JSON.stringify(data.session)
                  ? current
                  : data.session,
            );
            setWordConversion((current) =>
              JSON.stringify(current) === JSON.stringify(data.conversion)
                ? current
                : data.conversion,
            );
            setWordUsage((current) =>
              JSON.stringify(current) === JSON.stringify(data.usage)
                ? current
                : data.usage,
            );
          }
        }
      } catch {}
      activeController = null;
      if (!stopped) timer = setTimeout(poll, nextDelay);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      activeController?.abort();
    };
  }, []);
  const refreshWordConnection = async (notify = true) => {
    try {
      const response = await fetch("/api/desktop/word-status", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Could not read the Word connector");
      const data = await response.json();
      wordStatusRevision.current = data.revision || "";
      setWordStatus(data);
      setWordPicker((current) =>
        !data.session && current?.desktopOnly ? current : data.session,
      );
      setWordConversion(data.conversion || null);
      setWordUsage(data.usage || null);
      if (notify)
        showToast(
          data.wordConnected
            ? "Word connection confirmed"
            : "Connector ready; waiting for a Word command",
        );
      return data;
    } catch (connectionError) {
      if (notify) showToast(connectionError.message);
      return null;
    }
  };
  const cancelActiveWordPicker = async () => {
    if (!wordPicker) return;
    if (wordPicker.desktopOnly) {
      setWordPicker(null);
      showToast("Citation preview closed");
      return;
    }
    let notice = "Word citation request cancelled";
    try {
      await request(`/api/desktop/word-picker/${wordPicker.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    } catch (cancelError) {
      notice = "The Word request had already ended";
    } finally {
      setWordPicker(null);
      await refreshWordConnection(false);
      showToast(notice);
    }
  };
  const openCitationWindow = () => {
    setWordConnectorOpen(false);
    setWordPicker((current) =>
      current || {
        id: `desktop-preview-${Date.now()}`,
        style: DEFAULT_CITATION_STYLE,
        items: [],
        editing: false,
        status: "preview",
        desktopOnly: true,
        createdAt: new Date().toISOString(),
      },
    );
  };
  const cancelWordConversion = async () => {
    if (!wordConversion) return;
    let notice = "Word citation conversion cancelled";
    try {
      await request(
        `/api/desktop/word-conversion/${wordConversion.id}/cancel`,
        { method: "POST", body: JSON.stringify({}) },
      );
    } catch {
      notice = "The Word conversion request had already ended";
    } finally {
      setWordConversion(null);
      await refreshWordConnection(false);
      showToast(notice);
    }
  };
  const cancelWordUsage = async () => {
    if (!wordUsage) return;
    let notice = "Citation usage review closed";
    try {
      await request(`/api/desktop/word-usage/${wordUsage.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    } catch {
      notice = "The citation usage review had already ended";
    } finally {
      setWordUsage(null);
      await refreshWordConnection(false);
      showToast(notice);
    }
  };
  const startBrowserPairing = async () => {
    try {
      const pairing = await request("/api/browser/pairing/start", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setBrowserPairing(pairing);
      await navigator.clipboard?.writeText(pairing.code);
      showToast("Browser pairing code copied");
    } catch (pairingError) {
      showToast(pairingError.message);
    }
  };
  const updateSettings = async (changes) => {
    try {
      const saved = await request("/api/settings", {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      setSettings(saved);
      showToast(changes.developerMode === true ? "Developer logging enabled" : changes.developerMode === false ? "Developer logging disabled" : "Settings saved");
      return saved;
    } catch (settingsError) {
      showToast(settingsError.message);
      return null;
    }
  };
  useEffect(() => {
    localStorage.setItem("researchflow-theme", dark ? "dark" : "light");
  }, [dark]);
  const visibleSources = useMemo(
    () =>
      activeProjectId
        ? sources.filter((s) => s.project === activeProjectId)
        : sources,
    [activeProjectId, sources],
  );
  const tabbedSources = useMemo(() => {
    switch (libraryTab) {
      case "To read":
        return visibleSources.filter((s) =>
          ["To Read", "Inbox", "Important"].includes(s.status),
        );
      case "Needs review":
        return visibleSources.filter((s) =>
          ["Needs Review", "Review", "Unverified"].includes(s.status),
        );
      case "Duplicates":
        return visibleSources.filter(
          (s) => s.duplicateOf || s.tags?.includes("duplicate candidate"),
        );
      case "Favourites":
        return visibleSources.filter((s) => s.favorite);
      default:
        return visibleSources;
    }
  }, [libraryTab, visibleSources]);
  const libraryTabCounts = useMemo(
    () => ({
      "All sources": visibleSources.length,
      "To read": visibleSources.filter((s) =>
        ["To Read", "Inbox", "Important"].includes(s.status),
      ).length,
      "Needs review": visibleSources.filter((s) =>
        ["Needs Review", "Review", "Unverified"].includes(s.status),
      ).length,
      Duplicates: visibleSources.filter(
        (s) => s.duplicateOf || s.tags?.includes("duplicate candidate"),
      ).length,
    }),
    [visibleSources],
  );
  const filtered = useMemo(
    () =>
      tabbedSources.filter((s) =>
        (s.title + s.authors + s.tags.join(" "))
          .toLowerCase()
          .includes(search.toLowerCase()),
      ),
    [tabbedSources, search],
  );
  const remove = async (id) => {
    const s = sources.find((x) => x.id === id);
    if (!s) return;
    try {
      await request(`/api/sources/${id}`, { method: "DELETE" });
      setSources((prev) => prev.filter((x) => x.id !== id));
      setTrash((prev) => [s, ...prev]);
      setSelected(null);
      showToast("Moved to Trash");
    } catch (e) {
      showToast(e.message);
    }
  };
  const restore = async (id) => {
    try {
      const s = await request(`/api/sources/${id}/restore`, { method: "POST" });
      setTrash((prev) => prev.filter((x) => x.id !== id));
      setSources((prev) => [s, ...prev]);
      showToast("Source restored");
    } catch (e) {
      showToast(e.message);
    }
  };
  const permanentlyDelete = async (id) => {
    const source = trash.find((item) => item.id === id);
    if (
      !source ||
      !window.confirm(
        `Permanently delete “${source.title}” from Trash? This removes its attached files and cannot be undone.`,
      )
    )
      return;
    try {
      await request(`/api/sources/${id}/permanent`, { method: "DELETE" });
      setTrash((current) => current.filter((item) => item.id !== id));
      showToast("Source permanently deleted");
    } catch (error) {
      showToast(error.message);
    }
  };
  const handleAddSource = async (s) => {
    try {
      const prepared = {
        ...s,
        project: activeProjectId ?? s.project ?? projectList[0]?.id ?? null,
      };
      const saved = await request("/api/sources", {
        method: "POST",
        body: JSON.stringify(prepared),
      });
      setSources((prev) => [saved, ...prev]);
      await reload();
      setAddOpen(false);
      showToast("Source saved permanently");
    } catch (e) {
      showToast(e.message);
    }
  };
  const handleCreateProject = () => setProjectEditorOpen(true);
  const saveProject = async (draft) => {
    try {
      const project = await request("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          ...draft,
          name: draft.name.trim(),
        }),
      });
      setProjectList((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      setPage("Projects");
      setProjectEditorOpen(false);
      showToast("Project saved permanently");
    } catch (e) {
      showToast(e.message);
      throw e;
    }
  };
  const createProjectForImport = async (draft) => {
    try {
      const project = await request("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          ...draft,
          name: draft.name.trim(),
        }),
      });
      setProjectList((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      showToast(`${project.name} created for this import`);
      return project;
    } catch (e) {
      showToast(e.message);
      throw e;
    }
  };
  const handleDeleteProject = async (id) => {
    const target = projectList.find((p) => p.id === id);
    if (
      !target ||
      !window.confirm(
        `Delete “${target.name}”? Sources will remain in your library.`,
      )
    )
      return;
    try {
      await request(`/api/projects/${id}`, { method: "DELETE" });
      setProjectList((prev) => prev.filter((p) => p.id !== id));
      setSources((prev) =>
        prev.map((s) => (s.project === id ? { ...s, project: null } : s)),
      );
      if (activeProjectId === id) setActiveProjectId(null);
      showToast(`${target.name} deleted`);
    } catch (e) {
      showToast(e.message);
    }
  };
  const exportProjectProfile = (projectId = null) => {
    const url = projectId
      ? `/api/project-profiles/export?scope=project&projectId=${encodeURIComponent(projectId)}`
      : "/api/project-profiles/export?scope=all";
    const link = document.createElement("a");
    link.href = url;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast(projectId ? "Preparing project profile" : "Preparing complete Library profile");
  };
  const importProjectProfile = async (file) => {
    if (!file) return;
    setProfileBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const report = await request("/api/project-profiles/import", {
        method: "POST",
        body: form,
      });
      await reload();
      if (report.selectedProjectId) setActiveProjectId(report.selectedProjectId);
      setProfileImportResult(report);
      showToast("ResearchFlow profile imported");
    } catch (profileError) {
      showToast(profileError.message);
    } finally {
      setProfileBusy(false);
    }
  };
  const handleSelectProject = (id) => {
    setActiveProjectId(id);
    setPage("Projects");
    setSelected(null);
  };
  const handleOpenProject = (id) => {
    const target = projectList.find((p) => p.id === id);
    setActiveProjectId(id);
    setPage("My Library");
    setSelected(null);
    showToast(
      target ? `Showing ${target.name} workspace` : "Project workspace opened",
    );
  };
  const handleImport = () => {
    setPage("Import References");
    setSelected(null);
  };
  const handleNewSource = () => setAddOpen(true);
  const navigate = (n) => {
    setSelected(null);
    if (n === "Favourites") {
      setLibraryTab("Favourites");
      setPage("My Library");
    } else if (n === "Recently Added") {
      setLibraryTab("All sources");
      setPage("My Library");
    } else setPage(n);
  };
  const handleImportSave = async (items, options = {}) => {
    try {
      const prepared = items.map((x) => ({
        ...x,
        project: Object.prototype.hasOwnProperty.call(x, "project")
          ? x.project
          : activeProjectId ?? null,
      }));
      const outcome = await request("/api/sources/bulk", {
        method: "POST",
        body: JSON.stringify({
          items: prepared,
          preserveCollections: Boolean(options.preserveCollections),
          destinationMode: options.destinationMode || null,
        }),
      });
      const saved = Array.isArray(outcome?.sources) ? outcome.sources : [];
      if (saved.length) setSources((prev) => [...saved, ...prev]);
      await reload();
      const summary = outcome?.summary || {
        added: saved.length,
        duplicates: 0,
        failed: 0,
      };
      showToast(
        `${summary.added} added · ${summary.duplicates} duplicates · ${summary.failed} failed`,
      );
      return outcome;
    } catch (e) {
      showToast(e.message);
      throw e;
    }
  };
  const toggleFavorite = async (source) => {
    try {
      const saved = await request(`/api/sources/${source.id}`, {
        method: "PATCH",
        body: JSON.stringify({ favorite: !source.favorite }),
      });
      setSources((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
    } catch (e) {
      showToast(e.message);
    }
  };
  if (loading)
    return (
      <div className="boot-screen">
        <I name="LoaderCircle" className="spin" />
        <h2>Opening your research library…</h2>
      </div>
    );
  return (
    <div className={dark ? "app dark" : "app"}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brandmark">R</div>
          <div>
            Research<span>Flow</span>
          </div>
        </div>
        <button className="add" onClick={handleNewSource}>
          <I name="Plus" /> Add source
        </button>
        <nav>
          {nav.map(([n, ic]) => (
            <button
              key={n}
              onClick={() => navigate(n)}
              className={
                page === n || (page === "My Library" && libraryTab === n)
                  ? "active"
                  : ""
              }
            >
              <I name={ic} />
              <span>{n}</span>
              {n === "Trash" && trash.length > 0 ? <b>{trash.length}</b> : null}
            </button>
          ))}
        </nav>
        <div className="side-label">
          YOUR PROJECTS{" "}
          <button onClick={handleCreateProject}>
            <I name="Plus" size={15} />
          </button>
        </div>
        <div className="project-links">
          {projectList.map((p) => (
            <button key={p.id} onClick={() => handleSelectProject(p.id)}>
              <i style={{ background: p.color }}></i>
              <span>{p.name}</span>
              <small>{p.sources}</small>
            </button>
          ))}
        </div>
        <div className="storage">
          <div>
            <span>Local database</span>
            <b>Connected</b>
          </div>
          <div className="meter">
            <i style={{ width: "100%" }} />
          </div>
          <small>
            {sources.length} sources · {notes.length} notes
          </small>
        </div>
        <div className="profile">
          <Avatar />
          <div>
            <b>Rifat Zaman</b>
            <span>Created by Rifat.Echo</span>
          </div>
          <button>
            <I name="MoreHorizontal" />
          </button>
        </div>
      </aside>
      <main>
        <header>
          <div className="search">
            <I name="Search" />
            <input
              aria-label="Global search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search sources, notes, annotations…"
            />
            <kbd>⌘ K</kbd>
          </div>
          <button
            className="iconbtn"
            title="Toggle theme"
            onClick={() => setDark(!dark)}
          >
            <I name={dark ? "Sun" : "Moon"} />
          </button>
          <button
            className="citation-window-button"
            title="Open citation window"
            onClick={openCitationWindow}
          >
            <I name="Quote" />
            <span>Citation window</span>
          </button>
          <button
            className="browser-connector-button"
            title="Browser Connector"
            onClick={() => setBrowserConnectorOpen(true)}
          >
            <I name="Globe2" />
            <span>Browser</span>
          </button>
          {settings.developerMode && (
            <button
              className="iconbtn developer-log-button"
              title="Open diagnostic log"
              onClick={() => setDiagnosticsOpen(true)}
            >
              <I name="ScrollText" />
            </button>
          )}
          <button
            className={`word-connector-button ${wordStatus.wordConnected ? "connected" : ""}`}
            title="Word Connector"
            onClick={() => setWordConnectorOpen(true)}
          >
            <I name="FileType2" />
            <span>Word</span>
            <i />
            {wordPicker && !wordPicker.desktopOnly ? <b>1</b> : null}
          </button>
        </header>
        <div className={`content ${page === "My Library" && !selected ? "library-page-content" : ""}`}>
          {error && (
            <div className="import-error">
              <I name="AlertTriangle" />
              <span>{error}</span>
              <button onClick={reload}>Retry</button>
            </div>
          )}
          {selected ? (
            <Reader
              source={selected}
              onBack={() => setSelected(null)}
              showToast={showToast}
              request={request}
              onNoteSaved={(note) => setNotes((prev) => [note, ...prev])}
            />
          ) : page === "Home" ? (
            <Dashboard
              sources={sources}
              projects={projectList}
              notes={notes}
              onPage={setPage}
              onOpen={setSelected}
              onOpenProject={handleOpenProject}
              onCreateProject={handleCreateProject}
              onNewSource={handleNewSource}
              showToast={showToast}
            />
          ) : page === "My Library" ? (
            <LibraryWorkbench
              sources={sources}
              projects={projectList}
              globalSearch={search}
              onOpen={setSelected}
              onTrash={remove}
              onImport={handleImport}
              onNewSource={handleNewSource}
              activeProjectId={activeProjectId}
              request={request}
              reload={reload}
              showToast={showToast}
            />
          ) : page === "Import References" ? (
            <ImportReferences
              existing={[...sources, ...trash]}
              projects={projectList}
              defaultProjectId={activeProjectId}
              onSave={handleImportSave}
              onCreateProject={createProjectForImport}
            />
          ) : page === "Projects" ? (
            <Projects
              projects={projectList}
              onOpen={handleOpenProject}
              showToast={showToast}
              onDelete={handleDeleteProject}
              onCreate={handleCreateProject}
              onSelectProject={handleSelectProject}
              onExport={exportProjectProfile}
              onImport={importProjectProfile}
              profileBusy={profileBusy}
            />
          ) : page === "Literature Review" ? (
            <Review sources={sources} showToast={showToast} />
          ) : page === "Soundness Review" ? (
            <SoundnessReview
              sources={sources}
              projects={projectList}
              request={request}
              showToast={showToast}
              openAIConfigured={settings.openAIConfigured}
              onLibraryChanged={reload}
              onOpenSettings={() => setPage("Settings")}
              onSettingsChanged={setSettings}
              onOpenSource={(source) => {
                if (source) setSelected(source);
              }}
            />
          ) : page === "Citations" ? (
            <Citations sources={sources} showToast={showToast} request={request} />
          ) : page === "Trash" ? (
            <Trash
              items={trash}
              restore={restore}
              permanentlyDelete={permanentlyDelete}
            />
          ) : page === "Notes" ? (
            <Notes
              notes={notes}
              setNotes={setNotes}
              projects={projectList}
              request={request}
              showToast={showToast}
            />
          ) : page === "Reading" ? (
            <Reading sources={sources} onOpen={setSelected} />
          ) : page === "Settings" ? (
            <SettingsPage
              settings={settings}
              onChange={updateSettings}
              request={request}
              onSettingsSaved={setSettings}
              showToast={showToast}
              onOpenDiagnostics={() => setDiagnosticsOpen(true)}
            />
          ) : (
            <Placeholder page={page} />
          )}
        </div>
      </main>
      {addOpen && (
        <AddSource close={() => setAddOpen(false)} add={handleAddSource} />
      )}{" "}
      {wordPicker && !loading && (
        <WordCitationPicker
          key={wordPicker.id}
          session={wordPicker}
          sources={sources}
          projects={projectList}
          request={request}
          onSuccess={showToast}
          onDismiss={cancelActiveWordPicker}
          onClose={() => {
            setWordPicker(null);
          }}
        />
      )}
      {wordConversion && !loading && (
        <WordCitationConverter
          key={wordConversion.id}
          session={wordConversion}
          sources={sources}
          request={request}
          onSuccess={showToast}
          onDismiss={cancelWordConversion}
          onClose={() => setWordConversion(null)}
        />
      )}
      {wordUsage && !loading && (
        <WordCitationUsage
          key={wordUsage.id}
          session={wordUsage}
          sources={sources}
          request={request}
          onSuccess={showToast}
          onDismiss={cancelWordUsage}
        />
      )}
      {wordConnectorOpen && (
        <WordConnectorPanel
          status={wordStatus}
          session={wordPicker}
          conversion={wordConversion}
          usage={wordUsage}
          onRefresh={() => refreshWordConnection(true)}
          onOpenPicker={openCitationWindow}
          onCancel={cancelActiveWordPicker}
          onCancelConversion={cancelWordConversion}
          onCancelUsage={cancelWordUsage}
          onClose={() => setWordConnectorOpen(false)}
        />
      )}
      {browserConnectorOpen && (
        <BrowserConnectorPanel
          pairing={browserPairing}
          projects={projectList}
          defaultProjectId={settings.browserDefaultProjectId}
          onPair={startBrowserPairing}
          onDefaultProject={(browserDefaultProjectId) => updateSettings({ browserDefaultProjectId })}
          onClose={() => setBrowserConnectorOpen(false)}
        />
      )}
      {projectEditorOpen && (
        <ProjectEditor
          onSave={saveProject}
          onClose={() => setProjectEditorOpen(false)}
          suggestedColor={["#6558d9", "#dc7654", "#2f8e7d"][projectList.length % 3]}
          suggestedIcon={["✦", "◈", "◇"][projectList.length % 3]}
        />
      )}
      {profileImportResult && (
        <ProfileImportResult
          report={profileImportResult}
          onClose={() => setProfileImportResult(null)}
          onOpenProject={() => {
            if (profileImportResult.selectedProjectId)
              handleOpenProject(profileImportResult.selectedProjectId);
            setProfileImportResult(null);
          }}
        />
      )}
      {diagnosticsOpen && (
        <DiagnosticsWindow
          request={request}
          onClose={() => setDiagnosticsOpen(false)}
          showToast={showToast}
        />
      )}
      {toast && (
        <div className="toast">
          <I name="CheckCircle2" />
          {toast}
        </div>
      )}
    </div>
  );
}

function WordConnectorPanel({
  status,
  session,
  conversion,
  usage,
  onRefresh,
  onOpenPicker,
  onCancel,
  onCancelConversion,
  onCancelUsage,
  onClose,
}) {
  const lastSeen = status.lastSeenAt
    ? new Date(status.lastSeenAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "No Word command received yet";
  return (
    <div className="word-connector-backdrop" onMouseDown={onClose}>
      <aside
        className="word-connector-panel"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="word-connector-logo">
              <I name="FileType2" size={22} />
            </span>
            <div>
              <h2>Word Connector</h2>
              <p>ResearchFlow desktop integration</p>
            </div>
          </div>
          <button onClick={onClose} title="Close">
            <I name="X" />
          </button>
        </header>

        <section className={`word-connector-state ${status.wordConnected ? "online" : ""}`}>
          <i />
          <div>
            <b>
              {status.wordConnected
                ? "Word request active"
                : status.connectorReady
                  ? "Connector ready"
                  : "Connector not ready"}
            </b>
            <span>
              {status.wordConnected
                ? `Word is waiting for this request · activity at ${lastSeen}`
                : status.connectorReady
                  ? "Waiting for Add/Edit Citation or another Word command"
                  : "Restart the ResearchFlow desktop app before using Word"}
            </span>
          </div>
          <I
            name={
              status.wordConnected
                ? "BadgeCheck"
                : status.connectorReady
                  ? "Radio"
                  : "CircleAlert"
            }
          />
        </section>

        <section className="word-connector-request">
          <div>
            <span>ACTIVE REQUEST</span>
            <b>
              {usage
                ? "Reviewing live citation usage"
                : conversion
                ? conversion.status === "complete"
                  ? "Finishing citation replacements"
                  : "Reviewing document citations"
                : session
                ? session.desktopOnly
                  ? "Citation library preview"
                  : session.status === "complete" || session.status === "delivered"
                    ? "Finishing the Word citation"
                    : session.editing
                      ? "Editing a Word citation"
                      : "Adding a Word citation"
                : "No active citation request"}
            </b>
            <p>
              {usage
                ? `${usage.occurrences?.length || 0} live citation occurrence${usage.occurrences?.length === 1 ? "" : "s"} can be opened at the exact Word location and checked for relevance.`
                : conversion
                ? conversion.status === "complete"
                  ? "Approved replacements were sent. Word is converting them into live ResearchFlow citations."
                  : `${conversion.summary?.total || conversion.candidates?.length || 0} plain-text citation candidates are ready for full, semi, partial, or manual matching.`
                : session
                ? session.desktopOnly
                  ? "Opened directly from ResearchFlow. Search your library and copy a formatted citation."
                  : session.status === "complete" || session.status === "delivered"
                      ? "The selection was sent. This window closes after Word confirms that insertion finished."
                      : "The citation picker is open and Word is waiting for your selection."
                : "Open the citation library here, or start Add/Edit Citation in Word to insert at the cursor."}
            </p>
          </div>
          <button className="primary" onClick={onOpenPicker} disabled={Boolean(conversion || usage)}>
            <I name="PanelTopOpen" />
            Open citation window
          </button>
          {conversion && (
            <button className="secondary" onClick={onCancelConversion}>
              <I name="XCircle" /> Cancel citation conversion
            </button>
          )}
          {usage && (
            <button className="secondary" onClick={onCancelUsage}>
              <I name="XCircle" /> Close citation usage
            </button>
          )}
          {session && (
            <button className="secondary" onClick={onCancel}>
              <I name="XCircle" />
              {session.desktopOnly ? "Close preview" : "Cancel Word request"}
            </button>
          )}
        </section>

        <section className="word-connector-flow">
          <b>How the live citation link works</b>
          <ol>
            <li><span>1</span>Click Add/Edit Citation in Word.</li>
            <li><span>2</span>Select saved library references here.</li>
            <li><span>3</span>ResearchFlow inserts a live, reusable citation.</li>
            <li><span>4</span>Add/Edit Bibliography reads those live citations.</li>
            <li><span>5</span>Convert Citations upgrades existing author-year text.</li>
            <li><span>6</span>Citation Usage locates every live citation and checks its relevance.</li>
          </ol>
        </section>

        <footer>
          <button className="secondary" onClick={onRefresh}>
            <I name="RefreshCw" /> Refresh connection
          </button>
          <span>
            <I name="ShieldCheck" /> Local authenticated connector
          </span>
        </footer>
      </aside>
    </div>
  );
}

function BrowserConnectorPanel({ pairing, projects, defaultProjectId, onPair, onDefaultProject, onClose }) {
  const expires = pairing?.expiresAt
    ? new Date(pairing.expiresAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  return (
    <div className="word-connector-backdrop" onMouseDown={onClose}>
      <aside
        className="word-connector-panel browser-connector-panel"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="word-connector-logo"><I name="Globe2" size={22} /></span>
            <div><h2>Browser Connector</h2><p>Save scholarly pages to ResearchFlow</p></div>
          </div>
          <button onClick={onClose} title="Close"><I name="X" /></button>
        </header>
        <section className="word-connector-state online">
          <i />
          <div><b>Local capture service ready</b><span>Browser imports use a separate authenticated route and do not affect Word requests</span></div>
          <I name="ShieldCheck" />
        </section>
        <section className="word-connector-request">
          <div>
            <span>CHROME / EDGE EXTENSION</span>
            <b>Pair the ResearchFlow connector</b>
            <p>Install the included <code>browser-extension</code> folder with Load unpacked, then generate a one-time code here.</p>
          </div>
          {pairing ? (
            <div className="browser-pairing-code">
              <small>PAIRING CODE</small><strong>{pairing.code}</strong><span>Valid until {expires}</span>
            </div>
          ) : null}
          <button className="primary" onClick={onPair}>
            <I name="KeyRound" />{pairing ? "Generate a new code" : "Generate pairing code"}
          </button>
          <label className="browser-project-choice">
            <span>DEFAULT CAPTURE PROJECT</span>
            <select
              value={defaultProjectId || ""}
              onChange={(event) => onDefaultProject(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">Unfiled library</option>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <small>The extension also lets you choose a project for each page before saving.</small>
          </label>
        </section>
        <section className="word-connector-flow">
          <b>What the connector captures</b>
          <ol>
            <li><span>1</span>Title, DOI and canonical page URL.</li>
            <li><span>2</span>Every author as a separate creator.</li>
            <li><span>3</span>Journal, date, volume, issue, pages and abstract.</li>
            <li><span>4</span>Crossref verification before saving DOI records.</li>
          </ol>
        </section>
        <footer><span><I name="LockKeyhole" /> Pairing tokens remain in your local browser profile</span><small>After a ResearchFlow update, replace or reload the unpacked extension folder if its version warning appears.</small></footer>
      </aside>
    </div>
  );
}

function SettingsPage({
  settings,
  onChange,
  request,
  onSettingsSaved,
  showToast,
  onOpenDiagnostics,
}) {
  const [apiKey, setApiKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const saveOpenAIKey = async (remove = false) => {
    setSavingKey(true);
    try {
      const saved = await request("/api/settings/openai", {
        method: "POST",
        body: JSON.stringify(remove ? { remove: true } : { apiKey }),
      });
      onSettingsSaved(saved);
      setApiKey("");
      showToast(remove ? "OpenAI key removed" : "OpenAI key saved securely");
    } catch (keyError) {
      showToast(keyError.message);
    } finally {
      setSavingKey(false);
    }
  };
  return (
    <section className="settings-page">
      <PageTitle
        title="Settings"
        sub="Control diagnostics and local integrations."
      />
      <div className="settings-grid">
        <article className="settings-card">
          <div className="settings-card-icon"><I name="Bug" /></div>
          <div>
            <h3>Developer diagnostics</h3>
            <p>Record Word lifecycle transitions, connector failures, client crashes, and request errors in a local rotating log.</p>
          </div>
          <label className="switch-row">
            <span>{settings.developerMode ? "Enabled" : "Disabled"}</span>
            <input
              type="checkbox"
              checked={settings.developerMode}
              onChange={(event) => onChange({ developerMode: event.target.checked })}
            />
            <i />
          </label>
          <button className="secondary" onClick={onOpenDiagnostics}>
            <I name="ScrollText" /> Open diagnostic log
          </button>
          <small>Critical startup and crash events are retained even when verbose developer logging is off. Tokens and passwords are redacted.</small>
        </article>
        <article className="settings-card relevance-settings-card">
          <div className="settings-card-icon"><I name="Sparkles" /></div>
          <div>
            <h3>Citation relevance assessment</h3>
            <p>
              Citation Usage can compare the surrounding claim or your research
              question with saved evidence, abstracts, and source metadata.
            </p>
          </div>
          <div className="settings-callout">
            <b>
              {settings.openAIConfigured
                ? `OpenAI configured · ${settings.relevanceModel}`
                : "Local comparison is active"}
            </b>
            <span>
              Without a key, ResearchFlow shows a transparent word-overlap score.
              With a key, it uses structured OpenAI assessment and sends only the
              claim plus the selected source metadata, abstract, and saved evidence.
            </span>
          </div>
          <label className="openai-key-field">
            <span>OpenAI API key</span>
            <input
              type="password"
              value={apiKey}
              autoComplete="off"
              placeholder={settings.openAIConfigured ? "Replace saved key" : "sk-…"}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </label>
          <div className="settings-key-actions">
            <button
              className="primary"
              disabled={savingKey || !apiKey.trim()}
              onClick={() => saveOpenAIKey(false)}
            >
              <I name="KeyRound" /> Save key
            </button>
            {settings.openAIConfigured && (
              <button
                className="secondary"
                disabled={savingKey}
                onClick={() => saveOpenAIKey(true)}
              >
                Remove key
              </button>
            )}
          </div>
          <small>
            The installed desktop app encrypts this key with the operating system;
            it is never returned to the interface or stored in the ResearchFlow database.
          </small>
        </article>
        <article className="settings-card">
          <div className="settings-card-icon green"><I name="Puzzle" /></div>
          <div>
            <h3>Browser Connector updates</h3>
            <p>ResearchFlow {settings.appVersion || ""} includes the matching unpacked Chrome/Edge extension.</p>
          </div>
          <div className="settings-callout">
            <b>Manual reload is required for an unpacked extension</b>
            <span>After installing a newer ResearchFlow build, open the browser Extensions page, point Load unpacked at the new <code>browser-extension</code> folder, or press Reload if the path was replaced in place.</span>
          </div>
        </article>
      </div>
    </section>
  );
}

function ProjectEditor({ onSave, onClose, suggestedColor, suggestedIcon }) {
  const [draft, setDraft] = useState({
    name: "",
    description: "",
    due: "",
    color: suggestedColor,
    icon: suggestedIcon,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    if (!draft.name.trim()) return setError("Enter a project name.");
    setBusy(true);
    setError("");
    try { await onSave(draft); }
    catch (saveError) { setError(saveError.message); setBusy(false); }
  };
  return (
    <div className="modal-back" role="dialog" aria-modal="true" onMouseDown={onClose}>
      <form className="project-editor" onSubmit={submit} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div><h2>Create project</h2><p>Group sources, browser captures, notes, and citations in one workspace.</p></div>
          <button type="button" onClick={onClose}><I name="X" /></button>
        </div>
        <label><span>Project name</span><input autoFocus value={draft.name} onChange={(event) => setDraft({...draft,name:event.target.value})} placeholder="e.g. PhD literature review" /></label>
        <label><span>Description</span><textarea value={draft.description} onChange={(event) => setDraft({...draft,description:event.target.value})} placeholder="Research question, scope, or goal" /></label>
        <div className="project-editor-row">
          <label><span>Due date</span><input type="date" value={draft.due} onChange={(event) => setDraft({...draft,due:event.target.value})} /></label>
          <label><span>Colour</span><input type="color" value={draft.color} onChange={(event) => setDraft({...draft,color:event.target.value})} /></label>
          <label><span>Icon</span><select value={draft.icon} onChange={(event) => setDraft({...draft,icon:event.target.value})}>{["✦","◈","◇","◆","●"].map(icon=><option key={icon}>{icon}</option>)}</select></label>
        </div>
        {error && <div className="inline-error"><I name="CircleAlert" />{error}</div>}
        <footer><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy?<I name="LoaderCircle" className="spin"/>:<I name="FolderPlus"/>}Create project</button></footer>
      </form>
    </div>
  );
}

function DiagnosticsWindow({ request, onClose, showToast }) {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState("all");
  const [paused, setPaused] = useState(false);
  const [loadError, setLoadError] = useState("");
  const refresh = async () => {
    try { setData(await request("/api/diagnostics?limit=500")); setLoadError(""); }
    catch (error) { setLoadError(error.message); }
  };
  useEffect(() => {
    refresh();
    if (paused) return undefined;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [paused]);
  const entries = (data?.entries || []).filter((entry) => filter === "all" || entry.area === filter || entry.level === filter);
  const areas = [...new Set((data?.entries || []).map((entry) => entry.area))].sort();
  const copyReport = async () => {
    const report=data?.report||"No diagnostic data is available.";
    try { await navigator.clipboard.writeText(report); showToast("Diagnostic report copied"); }
    catch { showToast("Could not copy the report; use Download instead"); }
  };
  const downloadReport = () => {
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([data?.report||""],{type:"text/plain"}));
    link.download=`ResearchFlow-diagnostic-${new Date().toISOString().replace(/[:.]/g,"-")}.txt`;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  const clear = async () => {
    if(!window.confirm("Clear the ResearchFlow diagnostic log?"))return;
    await request("/api/diagnostics",{method:"DELETE"});
    await refresh();
    showToast("Diagnostic log cleared");
  };
  return (
    <div className="diagnostics-backdrop" role="dialog" aria-modal="true">
      <section className="diagnostics-window">
        <header>
          <div><span className="diagnostics-icon"><I name="Activity" /></span><div><h2>ResearchFlow diagnostics</h2><p>Live connector and crash report · {data?.system?.appVersion || "loading"}</p></div></div>
          <button onClick={onClose}><I name="X" /></button>
        </header>
        <div className="diagnostics-summary">
          <span className={data?.system?.developerMode?"online":""}><i/>{data?.system?.developerMode?"Developer logging on":"Critical events only"}</span>
          <span>Word sessions: {data?.context?.word?.sessions?.length || 0}</span>
          <span>Sources: {data?.context?.records?.sources ?? "–"}</span>
          <span>Memory: {data?.system?.memory?.rssMb ?? "–"} MB</span>
          <span>Event-loop p99: {data?.system?.eventLoopDelayMs?.p99 ?? "–"} ms</span>
          <span>Events: {data?.entries?.length || 0}</span>
        </div>
        <div className="diagnostics-toolbar">
          <select value={filter} onChange={(event)=>setFilter(event.target.value)}>
            <option value="all">All events</option><option value="error">Errors</option><option value="warn">Warnings</option>{areas.map(area=><option value={area} key={area}>{area}</option>)}
          </select>
          <button className="secondary" onClick={()=>setPaused(value=>!value)}><I name={paused?"Play":"Pause"}/>{paused?"Resume":"Pause"}</button>
          <button className="secondary" onClick={refresh}><I name="RefreshCw"/>Refresh</button>
          <button className="secondary" onClick={copyReport}><I name="Copy"/>Copy report</button>
          <button className="primary" onClick={downloadReport}><I name="Download"/>Download report</button>
        </div>
        {loadError && <div className="inline-error"><I name="TriangleAlert"/>{loadError}</div>}
        <div className="diagnostics-log">
          {!entries.length?<div className="diagnostics-empty"><I name="ScrollText"/><b>No matching events</b><span>Reproduce the problem while this window is open.</span></div>:entries.map((entry,index)=><article key={`${entry.at}-${index}`} className={entry.level}><time>{entry.at?new Date(entry.at).toLocaleTimeString():"--:--:--"}</time><b>{entry.area}.{entry.event}</b><code>{JSON.stringify(entry.details||{})}</code></article>)}
        </div>
        <footer><span>Share the downloaded text report; connector tokens and passwords are redacted.</span><button className="danger-link" onClick={clear}>Clear log</button></footer>
      </section>
    </div>
  );
}

function Dashboard({
  sources,
  onPage,
  onOpen,
  projects,
  notes,
  onOpenProject,
  onCreateProject,
  onNewSource,
  showToast,
}) {
  if (!sources.length)
    return (
      <>
        <div className="welcome">
          <div>
            <span>YOUR PRIVATE RESEARCH WORKSPACE</span>
            <h1>
              Welcome to ResearchFlow <em>✦</em>
            </h1>
            <p>Your library is empty and ready for real research records.</p>
          </div>
        </div>
        <div className="first-run card">
          <div className="brandmark">R</div>
          <h2>Build your first research workspace</h2>
          <p>
            No demonstration references are inserted. Everything shown after
            this point will be created or imported by you and saved in the
            database.
          </p>
          <div>
            <button className="primary" onClick={onCreateProject}>
              <I name="FolderPlus" /> Create a project
            </button>
            <button className="secondary" onClick={onNewSource}>
              <I name="Plus" /> Add a source
            </button>
            <button
              className="secondary"
              onClick={() => onPage("Import References")}
            >
              <I name="FileInput" /> Import bibliography
            </button>
          </div>
          {projects.length > 0 && (
            <small>
              {projects.length} saved project{projects.length === 1 ? "" : "s"}{" "}
              ready
            </small>
          )}
        </div>
      </>
    );
  const current =
    sources.find((source) => source.status === "Reading") || sources[0];
  const latestEvidence = current.evidence?.[0];
  return (
    <>
      <div className="welcome">
        <div>
          <span>
            {new Date()
              .toLocaleDateString(undefined, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })
              .toUpperCase()}
          </span>
          <h1>
            Your research dashboard <em>✦</em>
          </h1>
          <p>Pick up where you left off, or make progress on a project.</p>
        </div>
      </div>
      <section className="continue card">
        <div className="eyebrow">
          <span>
            <I name="BookOpen" /> CONTINUE READING
          </span>
          <button onClick={() => onPage("Reading")}>
            View queue <I name="ArrowRight" />
          </button>
        </div>
        <div className="continue-body">
          <div className="cover">
            <span>{current.type}</span>
            <b>{current.title.slice(0, 42)}</b>
            <small>{current.authors || "Unknown author"}</small>
          </div>
          <div className="continue-copy">
            <Badge tone="violet">{current.type}</Badge>
            <h2>{current.title}</h2>
            <p>
              {current.authors || "Unknown author"} · {current.year || "n.d."}
            </p>
            <div className="progress-label">
              <span>Reading progress</span>
              <b>{current.progress}%</b>
            </div>
            <div className="meter big">
              <i style={{ width: current.progress + "%" }} />
            </div>
            <small>{current.publication || "Publication not recorded"}</small>
            <button className="primary" onClick={() => onOpen(current)}>
              <I name="BookOpen" /> Open source
            </button>
          </div>
          <div className="quote">
            <I name={latestEvidence ? "Quote" : "Info"} />
            <p>
              {latestEvidence
                ? `“${latestEvidence.text}”`
                : "No evidence passage has been saved for this source."}
            </p>
            <span>
              {latestEvidence
                ? `Saved evidence · p. ${latestEvidence.page}`
                : "Add full text before asking evidence questions"}
            </span>
          </div>
        </div>
      </section>
      <div className="stats">
        {[
          ["Library sources", sources.length, "Files", "#7065dc"],
          [
            "Finished reading",
            sources.filter((s) => s.status === "Read").length,
            "BookCheck",
            "#e28a62",
          ],
          ["Notes created", notes.length, "NotebookPen", "#52a18e"],
          [
            "To read",
            sources.filter((s) => ["To Read", "Inbox"].includes(s.status))
              .length,
            "Clock3",
            "#d39c42",
          ],
        ].map(([l, n, ic, c]) => (
          <div className="stat card" key={l}>
            <i style={{ background: c + "18", color: c }}>
              <I name={ic} />
            </i>
            <div>
              <b>{n}</b>
              <span>{l}</span>
            </div>
            <I name="ArrowUpRight" className="trend" />
          </div>
        ))}
      </div>
      <div className="grid2">
        <section className="card">
          <div className="eyebrow">
            <span>
              <I name="FolderKanban" /> ACTIVE PROJECTS
            </span>
            <button onClick={() => onPage("Projects")}>
              All projects <I name="ArrowRight" />
            </button>
          </div>
          <div className="project-cards">
            {projects.map((p) => (
              <button key={p.id} onClick={() => onOpenProject(p.id)}>
                <div className="project-top">
                  <i style={{ color: p.color, background: p.color + "18" }}>
                    {p.icon}
                  </i>
                  <Badge>{p.sources} sources</Badge>
                </div>
                <h3>{p.name}</h3>
                <div className="progress-label">
                  <span>Progress</span>
                  <b>{p.progress}%</b>
                </div>
                <div className="meter">
                  <i style={{ width: p.progress + "%", background: p.color }} />
                </div>
                <small>
                  <I name="CalendarDays" />{" "}
                  {p.due ? `Due ${p.due}` : "No deadline"}
                </small>
              </button>
            ))}
          </div>
        </section>
        <section className="card activity">
          <div className="eyebrow">
            <span>
              <I name="Sparkles" /> RESEARCH ASSISTANT
            </span>
            <Badge
              tone={sources.some((s) => s.evidence?.length) ? "green" : "amber"}
            >
              {sources.filter((s) => s.evidence?.length).length} evidence-ready
            </Badge>
          </div>
          <h2>Evidence readiness</h2>
          <p>
            ResearchFlow answers only when exact saved evidence is available. It
            will not manufacture a summary from metadata alone.
          </p>
          <div className="prompts">
            <button onClick={() => onPage("Literature Review")}>
              Open literature matrix
            </button>
            <button onClick={() => onPage("Notes")}>
              Review research notes
            </button>
          </div>
          <small>
            <I name="ShieldCheck" />{" "}
            {sources.reduce((n, s) => n + (s.evidence?.length || 0), 0)} exact
            passages stored
          </small>
        </section>
      </div>
      <section className="recent card">
        <div className="eyebrow">
          <span>
            <I name="Clock3" /> RECENTLY ADDED
          </span>
          <button onClick={() => onPage("My Library")}>
            Open library <I name="ArrowRight" />
          </button>
        </div>
        <SourceRows sources={sources.slice(0, 4)} onOpen={onOpen} />
      </section>
    </>
  );
}

function SourceRows({ sources, onOpen }) {
  return (
    <div className="source-rows">
      {sources.map((s) => (
        <button key={s.id} onClick={() => onOpen(s)}>
          <div className={"type-icon " + s.type.split(" ")[0].toLowerCase()}>
            <I
              name={
                s.type === "Book"
                  ? "BookMarked"
                  : s.type === "Report"
                    ? "FileBarChart"
                    : "FileText"
              }
            />
          </div>
          <div className="source-title">
            <b>{s.title}</b>
            <span>
              {s.authors} · {s.publication}
            </span>
          </div>
          <Badge>{s.year}</Badge>
          <Badge
            tone={
              s.status === "Needs Review"
                ? "amber"
                : s.status === "Read"
                  ? "green"
                  : "violet"
            }
          >
            {s.status}
          </Badge>
          <div className="stars">
            {"★★★★★".slice(0, s.rating)}
            <i>{"★★★★★".slice(s.rating)}</i>
          </div>
          <I name="ChevronRight" />
        </button>
      ))}
    </div>
  );
}

function Library({
  sources,
  onOpen,
  remove,
  toggleFavorite,
  onImport,
  onNewSource,
  activeProjectId,
  projectName,
  activeTab,
  onTabChange,
  tabCounts,
}) {
  const [view, setView] = useState("list"),
    [sort, setSort] = useState("newest");
  const ordered = [...sources].sort((a, b) =>
    sort === "title"
      ? a.title.localeCompare(b.title)
      : sort === "year"
        ? String(b.year).localeCompare(String(a.year))
        : b.id - a.id,
  );
  const subtitle = activeProjectId
    ? `${sources.length} sources in ${projectName || "this project"} · Search, organise and understand your research`
    : `${sources.length} sources · Search, organise and understand your research`;
  const tabs = [
    ["All sources", tabCounts?.["All sources"] ?? sources.length],
    ["To read", tabCounts?.["To read"] ?? 0],
    ["Needs review", tabCounts?.["Needs review"] ?? 0],
    ["Duplicates", tabCounts?.Duplicates ?? 0],
  ];
  return (
    <>
      <PageTitle
        title="My Library"
        sub={subtitle}
        actions={
          <>
            <button className="secondary" onClick={onImport}>
              <I name="Upload" /> Import
            </button>
            <button className="primary" onClick={onNewSource}>
              <I name="Plus" /> New source
            </button>
          </>
        }
      />
      <div className="toolbar card">
        <div className="tabs">
          {tabs.map(([label, count]) => (
            <button
              key={label}
              className={activeTab === label ? "active" : ""}
              onClick={() => onTabChange(label)}
            >
              {label}
              {count > 0 ? <b>{count}</b> : null}
            </button>
          ))}
        </div>
        <div className="tools">
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="title">Title A–Z</option>
            <option value="year">Year newest</option>
          </select>
          <div>
            <button
              className={view === "list" ? "active" : ""}
              onClick={() => setView("list")}
            >
              <I name="Rows3" />
            </button>
            <button
              className={view === "cards" ? "active" : ""}
              onClick={() => setView("cards")}
            >
              <I name="LayoutGrid" />
            </button>
          </div>
        </div>
      </div>
      {!ordered.length ? (
        <Empty
          icon="Library"
          title="No sources here"
          text="Add a source or import a bibliography to begin."
        />
      ) : view === "cards" ? (
        <div className="library-cards">
          {ordered.map((s) => (
            <article className="card" key={s.id} onClick={() => onOpen(s)}>
              <Badge>{s.type}</Badge>
              <h3>{s.title}</h3>
              <p>{s.authors}</p>
              <div>
                {s.tags.map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
              <small>
                {s.year} · {s.status}
              </small>
            </article>
          ))}
        </div>
      ) : (
        <div className="table card">
          <div className="thead">
            <span></span>
            <b>TITLE</b>
            <b>CREATOR</b>
            <b>YEAR</b>
            <b>STATUS</b>
            <b>METADATA</b>
            <span></span>
          </div>
          {ordered.map((s) => (
            <div className="trow" key={s.id}>
              <button
                className="star"
                onClick={() => toggleFavorite(s)}
                title="Toggle favourite"
              >
                <I name="Star" fill={s.favorite ? "currentColor" : "none"} />
              </button>
              <button className="titlecell" onClick={() => onOpen(s)}>
                <b>{s.title}</b>
                <span>
                  {s.publication} · {s.type}
                </span>
              </button>
              <span>{s.authors}</span>
              <b>{s.year}</b>
              <Badge
                tone={
                  s.status === "Needs Review"
                    ? "amber"
                    : s.status === "Read"
                      ? "green"
                      : "violet"
                }
              >
                {s.status}
              </Badge>
              <div className="completeness">
                <span>{s.complete}%</span>
                <div className="meter">
                  <i style={{ width: s.complete + "%" }} />
                </div>
              </div>
              <button
                className="more"
                onClick={() => remove(s.id)}
                title="Move to trash"
              >
                <I name="Trash2" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Reader({ source, onBack, showToast, request, onNoteSaved }) {
  const [tab, setTab] = useState("Evidence"),
    [asked, setAsked] = useState(false),
    [highlight, setHighlight] = useState(false),
    [noteText, setNoteText] = useState(
      source.abstract
        ? `Source abstract\n\n${source.abstract}\n\nMy reflection\n`
        : "My source note\n\n",
    );
  const saveSourceNote = async () => {
    try {
      const note = await request("/api/notes", {
        method: "POST",
        body: JSON.stringify({
          title: `Notes: ${source.title}`,
          body: noteText,
          kind: "Source note",
          source_id: source.id,
          project_id: source.project || null,
        }),
      });
      onNoteSaved(note);
      showToast("Source note saved permanently");
    } catch (e) {
      showToast(e.message);
    }
  };
  return (
    <div className="reader">
      <div className="readerbar">
        <button onClick={onBack}>
          <I name="ArrowLeft" />
        </button>
        <div>
          <b>{source.title}</b>
          <span>
            {source.authors} · {source.year}
          </span>
        </div>
        <button
          className="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(
              formatReference(source, DEFAULT_CITATION_STYLE),
            );
            showToast("Citation copied in Cite Them Right Harvard style");
          }}
        >
          <I name="Quote" /> Cite
        </button>
        <button>
          <I name="MoreHorizontal" />
        </button>
      </div>
      <div className="reader-layout">
        <aside className="pages">
          <b>Record</b>
          <small>{source.type}</small>
          <small>{source.year || "No year"}</small>
          <small>{source.evidence?.length || 0} evidence passages</small>
        </aside>
        <section className="paper">
          <article>
            <p className="journal">{source.publication || source.type}</p>
            <h1>{source.title}</h1>
            <p className="authors">{source.authors}</p>
            <h3>{source.abstract ? "ABSTRACT" : "METADATA RECORD"}</h3>
            <p>
              {source.abstract ||
                "No abstract has been saved for this source. ResearchFlow will not generate one without evidence."}
            </p>
            {source.evidence?.length > 0 && <h3>SAVED EVIDENCE</h3>}
            {source.evidence?.map((e) => (
              <p
                key={`${e.page}-${e.text}`}
                className={highlight ? "selected-text" : ""}
                onClick={() => setHighlight(true)}
              >
                {e.text} <small>p. {e.page}</small>
              </p>
            ))}
            {highlight && source.evidence?.length > 0 && (
              <div className="highlight-menu">
                <button onClick={() => showToast("Highlight saved to source")}>
                  <I name="Highlighter" /> Highlight
                </button>
                <button onClick={() => showToast("Cited note created · p. 3")}>
                  <I name="NotebookPen" /> Add to note
                </button>
              </div>
            )}
            <div className="source-record-links">
              {source.doi && (
                <a
                  href={doiResolverUrl(source.doi)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open DOI record
                </a>
              )}
              {source.url && (
                <a href={source.url} target="_blank" rel="noreferrer">
                  Open source link
                </a>
              )}
            </div>
          </article>
        </section>
        <aside className="evidence-panel">
          <div className="panel-tabs">
            {["Evidence", "Notes", "Details"].map((x) => (
              <button
                className={tab === x ? "active" : ""}
                onClick={() => setTab(x)}
                key={x}
              >
                {x}
              </button>
            ))}
          </div>
          {tab === "Evidence" ? (
            <>
              <div className="evidence-head">
                <Badge tone="green">
                  <I name="ShieldCheck" /> STRICT EVIDENCE
                </Badge>
                <h2>Ask this paper</h2>
                <p>
                  Answers are limited to this document and link to exact
                  passages.
                </p>
              </div>
              <div className="suggestions">
                <button onClick={() => setAsked(true)}>
                  What is the main argument?
                </button>
                <button onClick={() => setAsked(true)}>
                  What methodology is used?
                </button>
                <button onClick={() => setAsked(true)}>
                  Summarise the limitations
                </button>
              </div>
              {asked && (
                <div className="answer">
                  <div>
                    <I name="Sparkles" />
                    <b>Evidence-grounded answer</b>
                  </div>
                  <p>
                    {source.evidence?.length
                      ? `ResearchFlow found ${source.evidence.length} saved evidence passage${source.evidence.length === 1 ? "" : "s"} for this record. Open a passage below to inspect the exact evidence.`
                      : "I could not find this in the selected source because no full-text evidence has been saved. ResearchFlow will not invent an answer."}
                  </p>
                  {source.evidence.slice(0, 2).map((e) => (
                    <button key={e.page}>
                      <b>p. {e.page}</b>
                      <span>“{e.text}”</span>
                      <I name="ExternalLink" />
                    </button>
                  ))}
                  <small>
                    <I name="Files" /> Searched: 1 selected source ·{" "}
                    {source.evidence?.length || 0} passages
                  </small>
                </div>
              )}
              <div className="ask bottom">
                <input placeholder="Ask a question about this paper…" />
                <button onClick={() => setAsked(true)}>
                  <I name="ArrowUp" />
                </button>
              </div>
            </>
          ) : tab === "Notes" ? (
            <div className="note-editor">
              <h3>Source notes</h3>
              <textarea
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <button className="primary" onClick={saveSourceNote}>
                Save note
              </button>
            </div>
          ) : (
            <div className="details">
              <h3>Source details</h3>
              {[
                ["Type", source.type],
                ["Authors", source.authors],
                ["Year", source.year],
                ["Publication", source.publication],
                ["DOI", source.doi || "Not available"],
                ["Metadata", source.complete + "% complete"],
              ].map(([a, b]) => (
                <label key={a}>
                  <span>{a}</span>
                  <b>{b}</b>
                </label>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function AddSource({ close, add }) {
  const [mode, setMode] = useState("DOI or URL"),
    [value, setValue] = useState(""),
    [match, setMatch] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [manual, setManual] = useState({
      title: "",
      authors: "",
      year: "",
      type: "Journal article",
      publication: "",
      doi: "",
      url: "",
    });
  const find = async () => {
    setBusy(true);
    setError("");
    try {
      const parsed = await fetch("/api/references/parse", {
        method: "POST",
        body: new URLSearchParams({ text: value }),
      }).then((r) => r.json());
      if (!parsed.references?.length)
        throw new Error("Enter a DOI, URL, ISBN or reference");
      const response = await fetch("/api/references/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ references: parsed.references }),
      });
      const data = await response.json(),
        result = data.results?.[0];
      if (!result || !result.title || result.status === "not-found")
        throw new Error(
          result?.verificationNotes?.[0]?.label ||
            "No verified academic record was found. Use Manual entry instead.",
        );
      setMatch(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const manualFields = [
      manual.title,
      manual.authors,
      manual.year,
      manual.publication,
      manual.doi || manual.url,
    ];
    const manualCompleteness = Math.round(
      (manualFields.filter((field) => String(field || "").trim()).length /
        manualFields.length) *
        100,
    );
    const s =
      mode === "Manual"
        ? {
            ...manual,
            status: "Inbox",
            progress: 0,
            tags: [],
            rating: 0,
            complete: manualCompleteness,
            abstract: "",
            evidence: [],
            verificationNotes: [],
          }
        : {
            ...match,
            status: match.status === "verified" ? "Inbox" : "Needs Review",
            progress: 0,
            tags:
              match.status === "verified"
                ? []
                : [`verification: ${match.status}`],
            rating: 0,
            complete: match.confidence,
            metadataSource: match.source,
            originalReference: value,
            abstract: "",
            evidence: [],
            verificationNotes: match.verificationNotes || [],
          };
    add(s);
  };
  return (
    <div className="modal-back">
      <div className="modal">
        <div className="modal-head">
          <div>
            <h2>Add a real source</h2>
            <p>
              Verify an identifier or enter metadata yourself. The record is
              saved to the database.
            </p>
          </div>
          <button onClick={close}>
            <I name="X" />
          </button>
        </div>
        <div className="add-tabs">
          {["DOI or URL", "Manual"].map((x) => (
            <button
              className={mode === x ? "active" : ""}
              onClick={() => {
                setMode(x);
                setMatch(null);
                setError("");
              }}
              key={x}
            >
              <I name={x === "Manual" ? "PenLine" : "Link"} />
              {x}
            </button>
          ))}
        </div>
        {error && (
          <div className="import-error">
            <I name="AlertTriangle" />
            <span>{error}</span>
          </div>
        )}
        {mode === "DOI or URL" ? (
          <div className="doi">
            <label>Paste a DOI, URL, ISBN or complete reference</label>
            <div className="doi-input">
              <input
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="e.g. 10.1080/10447318.2020.1741118"
              />
              <button
                className="primary"
                disabled={busy || !value.trim()}
                onClick={find}
              >
                <I
                  name={busy ? "LoaderCircle" : "Search"}
                  className={busy ? "spin" : ""}
                />{" "}
                Verify
              </button>
            </div>
            <small>
              <I name="ShieldCheck" /> Metadata is checked through the
              ResearchFlow verification API.
            </small>
            {match && (
              <div className="found">
                <div className="type-icon journal">
                  <I name="FileText" />
                </div>
                <div>
                  <Badge tone={match.status === "verified" ? "green" : "amber"}>
                    {match.status} · {match.confidence}%
                  </Badge>
                  <h3>{match.title}</h3>
                  <p>
                    {match.authors} · {match.year} · {match.publication}
                  </p>
                  <span>
                    {match.doi ? `DOI ${match.doi}` : "Verified metadata match"}
                  </span>
                </div>
                <I name="CheckCircle2" />
              </div>
            )}
          </div>
        ) : (
          <div className="manual">
            <label>
              Source title
              <input
                value={manual.title}
                onChange={(e) =>
                  setManual({ ...manual, title: e.target.value })
                }
              />
            </label>
            <label>
              Source type
              <select
                value={manual.type}
                onChange={(e) => setManual({ ...manual, type: e.target.value })}
              >
                <option>Journal article</option>
                <option>Book</option>
                <option>Book chapter</option>
                <option>Report</option>
                <option>Website</option>
                <option>Thesis</option>
              </select>
            </label>
            <label>
              Author(s)
              <input
                value={manual.authors}
                onChange={(e) =>
                  setManual({ ...manual, authors: e.target.value })
                }
              />
            </label>
            <label>
              Year
              <input
                value={manual.year}
                onChange={(e) => setManual({ ...manual, year: e.target.value })}
              />
            </label>
            <label>
              Publication
              <input
                value={manual.publication}
                onChange={(e) =>
                  setManual({ ...manual, publication: e.target.value })
                }
              />
            </label>
            <label>
              DOI
              <input
                value={manual.doi}
                onChange={(e) => setManual({ ...manual, doi: e.target.value })}
              />
            </label>
          </div>
        )}
        <div className="modal-foot">
          <button className="secondary" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={mode === "DOI or URL" ? !match : !manual.title.trim()}
            onClick={save}
          >
            Save source
          </button>
        </div>
      </div>
    </div>
  );
}

function Projects({
  projects,
  onOpen,
  onDelete,
  onCreate,
  onSelectProject,
  onExport,
  onImport,
  profileBusy,
}) {
  const profileInput = useRef(null);
  return (
    <>
      <PageTitle
        title="Projects"
        sub="Keep every question, source and task together, or move a complete workspace between ResearchFlow users"
        actions={
          <>
            <input
              ref={profileInput}
              className="profile-file-input"
              type="file"
              accept=".rfprofile,application/vnd.researchflow.profile+zip"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) onImport(file);
              }}
            />
            <button
              className="secondary"
              onClick={() => profileInput.current?.click()}
              disabled={profileBusy}
            >
              {profileBusy ? <I name="LoaderCircle" className="spin" /> : <I name="Upload" />}
              {profileBusy ? "Importing…" : "Import profile"}
            </button>
            <button className="secondary" onClick={() => onExport(null)}>
              <I name="DatabaseBackup" /> Export Library profile
            </button>
            <button className="primary" onClick={onCreate}>
              <I name="Plus" /> New project
            </button>
          </>
        }
      />
      <div className="profile-info-banner">
        <I name="FileArchive" />
        <div>
          <b>Portable ResearchFlow profiles</b>
          <span>
            A .rfprofile keeps project details, sources, citation identities,
            notes, evidence, related sources and attachments together. Trash,
            API keys and connector tokens are never included.
          </span>
        </div>
      </div>
      {projects.length ? (
        <div className="project-grid">
          {projects.map((p) => (
            <article className="project-detail card" key={p.id}>
              <div className="project-top">
                <i style={{ color: p.color, background: p.color + "18" }}>
                  {p.icon}
                </i>
                <div className="project-actions">
                  <button
                    onClick={() => onSelectProject(p.id)}
                    title="Select project"
                  >
                    <I name="MoreHorizontal" />
                  </button>
                  <button
                    onClick={() => onExport(p.id)}
                    title={`Export ${p.name} as a portable profile`}
                  >
                    <I name="Download" />
                  </button>
                  <button onClick={() => onDelete(p.id)} title="Delete project">
                    <I name="Trash2" />
                  </button>
                </div>
              </div>
              <h2>{p.name}</h2>
              <p>
                {p.description || "No project description has been added yet."}
              </p>
              <div className="project-meta">
                <span>
                  <I name="Files" />
                  {p.sources} sources
                </span>
              </div>
              <div className="progress-label">
                <span>Project progress</span>
                <b>{p.progress}%</b>
              </div>
              <div className="meter big">
                <i style={{ width: p.progress + "%", background: p.color }} />
              </div>
              <div className="project-foot">
                <span>
                  <I name="CalendarDays" />{" "}
                  {p.due ? `Due ${p.due}` : "No deadline"}
                </span>
                <button onClick={() => onOpen(p.id)}>
                  Open project <I name="ArrowRight" />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty
          icon="FolderPlus"
          title="No projects yet"
          text="Create a project to organise your first group of sources."
        />
      )}
    </>
  );
}

function ProfileImportResult({ report, onClose, onOpenProject }) {
  const summary = [
    ["Projects created", report.projectsCreated],
    ["Projects matched", report.projectsMatched],
    ["Sources added", report.sourcesAdded],
    ["Existing sources reused", report.sourcesReused],
    ["Notes added", report.notesAdded],
    ["Attachments added", report.attachmentsAdded],
    ["Relations restored", report.relationsAdded],
  ];
  const cautions = [
    report.sourcesInTrash
      ? `${report.sourcesInTrash} matching source${report.sourcesInTrash === 1 ? " is" : "s are"} in Trash and was not imported.`
      : "",
    report.projectConflicts
      ? `${report.projectConflicts} existing source${report.projectConflicts === 1 ? " belongs" : "s belong"} to another local project and was not moved.`
      : "",
    ...(report.warnings || []),
  ].filter(Boolean);
  return (
    <div className="modal-back" role="dialog" aria-modal="true" onMouseDown={onClose}>
      <section
        className="profile-import-result"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <span><I name="BadgeCheck" /></span>
          <div>
            <h2>Profile import complete</h2>
            <p>{report.profileName}</p>
          </div>
          <button onClick={onClose} title="Close"><I name="X" /></button>
        </header>
        <div className="profile-import-summary">
          {summary.map(([label, value]) => (
            <div key={label}><b>{Number(value) || 0}</b><span>{label}</span></div>
          ))}
        </div>
        {cautions.length > 0 && (
          <div className="profile-import-warnings">
            <b><I name="TriangleAlert" /> Import notes</b>
            {cautions.slice(0, 12).map((warning, index) => <p key={`${warning}-${index}`}>{warning}</p>)}
            {cautions.length > 12 && <p>And {cautions.length - 12} more import notes.</p>}
          </div>
        )}
        <footer>
          <button className="secondary" onClick={onClose}>Close</button>
          {report.selectedProjectId && (
            <button className="primary" onClick={onOpenProject}>
              Open imported project <I name="ArrowRight" />
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
function Review({ sources, showToast }) {
  const exportMatrix = () => {
    const esc = (v) => `"${String(v || "").replaceAll('"', '""')}"`;
    const rows = [
      "Citation,Type,Publication,Abstract,Saved evidence,Status",
      ...sources.map((s) =>
        [
          `${s.authors} (${s.year}) ${s.title}`,
          s.type,
          s.publication,
          s.abstract,
          s.evidence?.map((e) => `p. ${e.page}: ${e.text}`).join(" | "),
          s.status,
        ]
          .map(esc)
          .join(","),
      ),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([rows.join("\n")], { type: "text/csv" }),
    );
    a.download = "researchflow-literature-matrix.csv";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("Literature matrix exported");
  };
  return (
    <>
      <PageTitle
        title="Literature Review"
        sub="Compare evidence, methods and gaps across your selected research"
        actions={
          <>
            <button className="secondary" onClick={exportMatrix}>
              <I name="Download" /> Export matrix
            </button>
          </>
        }
      />
      <div className="review-banner">
        <I name="Sparkles" />
        <div>
          <b>Evidence-only review</b>
          <p>
            Empty fields stay empty until you add source metadata or exact
            evidence.
          </p>
        </div>
        <Badge tone="green">Strict evidence on</Badge>
      </div>
      <div className="matrix card">
        <div className="matrix-row head">
          <b>CITATION</b>
          <b>ABSTRACT</b>
          <b>TYPE</b>
          <b>SAVED EVIDENCE</b>
          <b>STATUS</b>
        </div>
        {sources.map((s) => (
          <div className="matrix-row" key={s.id}>
            <div>
              <b>
                {primaryCreatorFamily(s)} ({s.year})
              </b>
              <span>{s.title}</span>
            </div>
            <p>{s.abstract || "Not recorded"}</p>
            <Badge>{s.type}</Badge>
            <p>
              {s.evidence?.[0]?.text || "No evidence saved"}
              {s.evidence?.[0] && <a> p. {s.evidence[0].page}</a>}
            </p>
            <div>
              <Badge tone={s.status === "Needs Review" ? "amber" : "green"}>
                {s.status}
              </Badge>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
function Citations({ sources, showToast, request }) {
  const [style, setStyle] = useState(DEFAULT_CITATION_STYLE);
  const entries = useMemo(() => bibliographyEntries(sources, style), [sources, style]);
  const bibliographySources = entries.map(({ source }) => source);
  const bibliography = entries.map(({ text }) => text).join("\n\n");
  const incomplete = bibliographySources.filter(
    (s) => !s.title || !s.authors || !s.year,
  ).length;
  const copy = async () => {
    await navigator.clipboard.writeText(bibliography);
    showToast("Bibliography copied");
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([bibliography], { type: "text/plain" }),
    );
    a.download = "researchflow-bibliography.txt";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("Bibliography exported");
  };
  const downloadZoteroRdf = async () => {
    try {
      const response = await fetch("/api/references/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: bibliographySources, format: "rdf", style }),
      });
      if (!response.ok) throw new Error("The Zotero RDF export could not be created");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "researchflow-library.rdf";
      link.click();
      URL.revokeObjectURL(url);
      showToast("Zotero RDF library exported");
    } catch (exportError) {
      showToast(exportError.message);
    }
  };
  return (
    <>
      <PageTitle
        title="Citations"
        sub="Create accurate, traceable citations and bibliographies"
      />
      <div className="citation-layout">
        <section className="card generator">
          <div className="eyebrow">
            <span>
              <I name="Quote" /> QUICK BIBLIOGRAPHY
            </span>
          </div>
          <label>
            Citation style
            <select value={style} onChange={(e) => setStyle(e.target.value)}>
              {CITATION_STYLE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option === DEFAULT_CITATION_STYLE ? `${option} (default)` : option}
                </option>
              ))}
            </select>
          </label>
          <div className="selected-list">
            <b>Unique saved sources ({bibliographySources.length})</b>
            {bibliographySources.map((s) => (
              <div key={s.id}>
                <I name="GripVertical" />
                <span>{s.title}</span>
              </div>
            ))}
          </div>
          <button
            className="primary full"
            onClick={copy}
            disabled={!bibliographySources.length}
          >
            <I name="Copy" /> Copy bibliography
          </button>
          <button
            className="secondary full"
            onClick={downloadZoteroRdf}
            disabled={!bibliographySources.length}
          >
            <I name="DatabaseBackup" /> Export Zotero RDF
          </button>
        </section>
        <section className="card bibliography">
          <div>
            <Badge>{style.toUpperCase()}</Badge>
            <button onClick={download} disabled={!bibliographySources.length}>
              <I name="Download" /> Export
            </button>
          </div>
          <h2>Bibliography</h2>
          {bibliographySources.map((s) => (
            <p key={s.id}>{format(s)}</p>
          ))}
          {incomplete > 0 && (
            <div className="warning">
              <I name="ShieldAlert" />
              <span>
                {incomplete} source{incomplete === 1 ? " has" : "s have"}{" "}
                incomplete metadata. Review before submission.
              </span>
              <button onClick={() => showToast("Review requested")}>
                Review
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
function Trash({ items, restore, permanentlyDelete }) {
  return (
    <>
      <PageTitle
        title="Trash"
        sub="Restore an item or delete it permanently"
      />
      {items.length ? (
        <div className="card trash-list">
          {items.map((s) => (
            <div key={s.id}>
              <I name="FileText" />
              <span>
                <b>{s.title}</b>
                <small>{s.authors}</small>
              </span>
              <div className="trash-actions">
                <button className="secondary" onClick={() => restore(s.id)}>
                  <I name="RotateCcw" /> Restore
                </button>
                <button className="danger" onClick={() => permanentlyDelete(s.id)}>
                  <I name="Trash2" /> Delete permanently
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty
          icon="Trash2"
          title="Trash is empty"
          text="Deleted sources will appear here and can be restored."
        />
      )}
    </>
  );
}
function Notes({ notes, setNotes, projects, request, showToast }) {
  const [editing, setEditing] = useState(null);
  const create = () =>
    setEditing({
      title: "",
      body: "",
      kind: "Standalone note",
      project_id: null,
    });
  const save = async () => {
    try {
      const saved = await request(
        editing.id ? `/api/notes/${editing.id}` : "/api/notes",
        {
          method: editing.id ? "PATCH" : "POST",
          body: JSON.stringify(editing),
        },
      );
      setNotes((prev) =>
        editing.id
          ? prev.map((n) => (n.id === saved.id ? saved : n))
          : [saved, ...prev],
      );
      setEditing(null);
      showToast("Note saved permanently");
    } catch (e) {
      showToast(e.message);
    }
  };
  const remove = async (id) => {
    if (!window.confirm("Delete this note?")) return;
    await request(`/api/notes/${id}`, { method: "DELETE" });
    setNotes((prev) => prev.filter((n) => n.id !== id));
    showToast("Note deleted");
  };
  return (
    <>
      <PageTitle
        title="Research Notes"
        sub="Your notes are stored in the ResearchFlow database"
        actions={
          <button className="primary" onClick={create}>
            <I name="Plus" /> New note
          </button>
        }
      />
      {editing && (
        <section className="card persistent-note-editor">
          <div>
            <input
              value={editing.title}
              onChange={(e) =>
                setEditing({ ...editing, title: e.target.value })
              }
              placeholder="Note title"
            />
            <select
              value={editing.kind}
              onChange={(e) => setEditing({ ...editing, kind: e.target.value })}
            >
              <option>Standalone note</option>
              <option>Project note</option>
              <option>Source note</option>
              <option>Research question</option>
              <option>Reflective diary</option>
            </select>
            <select
              value={editing.project_id || ""}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  project_id: e.target.value ? Number(e.target.value) : null,
                })
              }
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={editing.body}
            onChange={(e) => setEditing({ ...editing, body: e.target.value })}
            placeholder="Write your research note…"
          />
          <footer>
            <button className="secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={!editing.title.trim()}
              onClick={save}
            >
              <I name="Save" /> Save note
            </button>
          </footer>
        </section>
      )}
      {notes.length ? (
        <div className="notes-grid">
          {notes.map((n) => (
            <article className="card" key={n.id}>
              <Badge tone="violet">{n.kind}</Badge>
              <h3 onClick={() => setEditing(n)}>{n.title}</h3>
              <p onClick={() => setEditing(n)}>
                {n.body.slice(0, 160) || "Empty note"}
              </p>
              <small>
                <I name="Clock3" /> Updated{" "}
                {new Date(n.updated_at).toLocaleDateString()}
              </small>
              <button className="note-delete" onClick={() => remove(n.id)}>
                <I name="Trash2" />
              </button>
            </article>
          ))}
        </div>
      ) : (
        !editing && (
          <Empty
            icon="NotebookPen"
            title="No notes yet"
            text="Create a real note; it will remain after browser refresh."
          />
        )
      )}
    </>
  );
}
function Reading({ sources, onOpen }) {
  return (
    <>
      <PageTitle
        title="Reading Queue"
        sub="A calm place to work through your selected papers"
      />
      <div className="kanban">
        <div>
          <h3>
            TO READ <Badge>3</Badge>
          </h3>
          {sources
            .filter((s) => s.status === "To Read" || s.status === "Inbox")
            .map((s) => (
              <ReadingCard key={s.id} s={s} onOpen={onOpen} />
            ))}
        </div>
        <div>
          <h3>
            READING <Badge tone="violet">2</Badge>
          </h3>
          {sources
            .filter((s) => s.status === "Reading" || s.status === "Important")
            .map((s) => (
              <ReadingCard key={s.id} s={s} onOpen={onOpen} />
            ))}
        </div>
        <div>
          <h3>
            READ <Badge tone="green">2</Badge>
          </h3>
          {sources
            .filter((s) => s.status === "Read")
            .map((s) => (
              <ReadingCard key={s.id} s={s} onOpen={onOpen} />
            ))}
        </div>
      </div>
    </>
  );
}
function ReadingCard({ s, onOpen }) {
  return (
    <button className="reading-card card" onClick={() => onOpen(s)}>
      <Badge>{s.type}</Badge>
      <h3>{s.title}</h3>
      <p>
        {s.authors} · {s.year}
      </p>
      <div className="meter">
        <i style={{ width: s.progress + "%" }} />
      </div>
      <small>
        {s.progress}% read <I name="ArrowRight" />
      </small>
    </button>
  );
}
function Placeholder({ page }) {
  return (
    <>
      <PageTitle
        title={page}
        sub="This workspace is prepared for the next ResearchFlow delivery phase"
      />
      <Empty
        icon="Construction"
        title={`${page} is coming soon`}
        text="The core research workflow is ready. This advanced area will be enabled in the next phase."
      />
    </>
  );
}
function Empty({ icon, title, text }) {
  return (
    <div className="empty card">
      <I name={icon} size={36} />
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
function PageTitle({ title, sub, actions }) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <div>{actions}</div>
    </div>
  );
}
export default App;
