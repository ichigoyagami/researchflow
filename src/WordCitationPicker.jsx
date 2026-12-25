import React, { useEffect, useMemo, useRef, useState } from "react";
import SharedIcon from "./Icon";
import {
  CITATION_STYLE_OPTIONS,
  DEFAULT_CITATION_STYLE,
  primaryCreatorFamily,
} from "../shared/citations.js";

const Icon = ({ name, size = 17, ...props }) => {
  return <SharedIcon name={name} size={size} {...props} />;
};

const familyName = (source = {}) => primaryCreatorFamily(source);

const sourceIcon = (type = "") =>
  /book/i.test(type)
    ? "BookOpen"
    : /web/i.test(type)
      ? "PanelTop"
      : /report|thesis/i.test(type)
        ? "FileText"
        : "Newspaper";

export default function WordCitationPicker({
  session,
  sources,
  projects,
  request,
  onDismiss,
  onClose,
  onSuccess,
}) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [sort, setSort] = useState("recent");
  const [style, setStyle] = useState(session.style || DEFAULT_CITATION_STYLE);
  const [selected, setSelected] = useState(() =>
    (session.items || [])
      .filter((item) => sources.some((source) => source.id === item.id))
      .map((item) => ({
        id: item.id,
        locator: item.locator || "",
        prefix: item.prefix || "",
        suffix: item.suffix || "",
      })),
  );
  const [focusedId, setFocusedId] = useState(
    session.items?.find((item) => sources.some((source) => source.id === item.id))
      ?.id || null,
  );
  const [view, setView] = useState("library");
  const [busy, setBusy] = useState(false);
  const [waitingForWord, setWaitingForWord] = useState(false);
  const [error, setError] = useState("");
  const searchRef = useRef(null);
  const waitingTimer = useRef(null);
  const desktopOnly = Boolean(session.desktopOnly);

  useEffect(() => {
    searchRef.current?.focus();
    const keydown = (event) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [onDismiss]);

  useEffect(
    () => () => {
      if (waitingTimer.current) clearTimeout(waitingTimer.current);
    },
    [],
  );

  const selectedIds = useMemo(
    () => new Set(selected.map((item) => item.id)),
    [selected],
  );
  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources],
  );
  const selectedSources = selected
    .map((item) => ({ item, source: sourceById.get(item.id) }))
    .filter(({ source }) => source);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let rows = sources.filter((source) => {
      if (scope === "favorites" && !source.favorite) return false;
      if (scope === "unfiled" && source.project) return false;
      if (scope.startsWith("project:") && source.project !== Number(scope.slice(8)))
        return false;
      if (!needle) return true;
      return [
        source.title,
        source.authors,
        source.year,
        source.publication,
        source.doi,
        ...(source.tags || []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
    if (scope === "recent") rows = rows.slice(0, 40);
    return [...rows].sort((a, b) => {
      if (sort === "title") return (a.title || "").localeCompare(b.title || "");
      if (sort === "creator")
        return (a.authors || "").localeCompare(b.authors || "");
      if (sort === "year") return String(b.year || "").localeCompare(String(a.year || ""));
      return String(b.added || "").localeCompare(String(a.added || ""));
    });
  }, [query, scope, sort, sources]);

  const toggle = (source) => {
    setError("");
    if (selectedIds.has(source.id)) {
      const remaining = selected.filter((item) => item.id !== source.id);
      setSelected(remaining);
      if (focusedId === source.id) setFocusedId(remaining[0]?.id || null);
      return;
    }
    setSelected((items) => [
      ...items,
      { id: source.id, locator: "", prefix: "", suffix: "" },
    ]);
    setFocusedId(source.id);
  };

  const updateItem = (id, changes) =>
    setSelected((items) =>
      items.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    );

  const cancel = () => {
    if (busy) return;
    onDismiss();
  };

  const submit = async () => {
    if (!selected.length || busy || waitingForWord) return;
    setBusy(true);
    setError("");
    try {
      if (desktopOnly) {
        const citation = await request("/api/word/citation", {
          method: "POST",
          body: JSON.stringify({ style, items: selected }),
        });
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(citation.text);
        } else {
          const field = document.createElement("textarea");
          field.value = citation.text;
          field.style.position = "fixed";
          field.style.opacity = "0";
          document.body.appendChild(field);
          field.select();
          document.execCommand("copy");
          field.remove();
        }
        onSuccess?.("Formatted citation copied to the clipboard");
        onClose();
        return;
      }
      await request(`/api/desktop/word-picker/${session.id}/complete`, {
        method: "POST",
        body: JSON.stringify({ style, items: selected }),
      });
      setWaitingForWord(true);
      waitingTimer.current = setTimeout(() => {
        setBusy(false);
        setError(
          "Word has not confirmed the insertion. Cancel this request, return to Word, and try again.",
        );
      }, 12_000);
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  };

  return (
    <div className="word-picker-backdrop" role="dialog" aria-modal="true">
      <section className="word-picker">
        <header className="word-picker-header">
          <div className="word-picker-brand">R</div>
          <div className="word-picker-search">
            <Icon name="Search" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search your library by title, creator, year, DOI, publication, or tag"
            />
            {query && (
              <button onClick={() => setQuery("")} title="Clear search">
                <Icon name="X" />
              </button>
            )}
          </div>
          <span className={`word-connected ${desktopOnly ? "preview" : ""}`}>
            <i /> {desktopOnly ? "Opened from ResearchFlow" : "Connected to Word"}
          </span>
          <button
            className="word-picker-close"
            onClick={cancel}
            title={desktopOnly ? "Close preview" : "Close and cancel Word request"}
          >
            <Icon name="X" size={21} />
          </button>
        </header>

        <div className="word-picker-selected">
          <div className="word-picker-selected-title">
            <b>
              {desktopOnly
                ? "Citation preview"
                : session.editing
                  ? "Edit citation"
                  : "Selected items"}
            </b>
            <span>{selected.length}/50</span>
          </div>
          <div className="word-picker-chips">
            {!selectedSources.length ? (
              <span className="word-picker-hint">
                Choose one or more saved references from your ResearchFlow library.
              </span>
            ) : (
              selectedSources.map(({ item, source }, index) => (
                <button
                  key={source.id}
                  className={focusedId === source.id ? "active" : ""}
                  onClick={() => setFocusedId(source.id)}
                >
                  <small>{index + 1}</small>
                  <span>
                    <b>{source.title}</b>
                    <em>
                      {familyName(source)}, {source.year || "n.d."}
                      {item.locator ? `, p. ${item.locator}` : ""}
                    </em>
                  </span>
                  <span
                    className="word-chip-remove"
                    role="button"
                    tabIndex="0"
                    onClick={(event) => {
                      event.stopPropagation();
                      toggle(source);
                    }}
                  >
                    <Icon name="X" size={13} />
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="word-picker-body">
          <aside className="word-picker-scopes">
            <b>LIBRARY</b>
            {[
              ["all", "Library", "My Library", sources.length],
              ["recent", "Clock3", "Recently Added", Math.min(sources.length, 40)],
              ["favorites", "Star", "Favourites", sources.filter((s) => s.favorite).length],
              ["unfiled", "Inbox", "Unfiled Items", sources.filter((s) => !s.project).length],
            ].map(([id, icon, label, count]) => (
              <button
                key={id}
                className={scope === id ? "active" : ""}
                onClick={() => setScope(id)}
              >
                <Icon name={icon} />
                <span>{label}</span>
                <small>{count}</small>
              </button>
            ))}
            {projects.length > 0 && <b>PROJECTS</b>}
            {projects.map((project) => (
              <button
                key={project.id}
                className={scope === `project:${project.id}` ? "active" : ""}
                onClick={() => setScope(`project:${project.id}`)}
              >
                <i className="project-dot" style={{ background: project.color }} />
                <span>{project.name}</span>
                <small>{project.sources}</small>
              </button>
            ))}
          </aside>

          <main className="word-picker-library">
            <div className="word-picker-toolbar">
              <div>
                <button
                  className={view === "library" ? "active" : ""}
                  onClick={() => setView("library")}
                >
                  <Icon name="Rows3" /> Library
                </button>
                <button
                  className={view === "details" ? "active" : ""}
                  onClick={() => setView("details")}
                  disabled={!focusedId}
                >
                  <Icon name="SlidersHorizontal" /> Citation details
                </button>
              </div>
              <label>
                Sort
                <select value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="recent">Recently added</option>
                  <option value="title">Title</option>
                  <option value="creator">Creator</option>
                  <option value="year">Date</option>
                </select>
              </label>
            </div>

            {view === "details" && focusedId ? (
              <CitationDetails
                selected={selected}
                sourceById={sourceById}
                focusedId={focusedId}
                setFocusedId={setFocusedId}
                updateItem={updateItem}
              />
            ) : (
              <div className="word-source-table">
                <div className="word-source-head">
                  <span />
                  <b>Title</b>
                  <b>Creator</b>
                  <b>Date</b>
                  <b>Type</b>
                  <span />
                </div>
                <div className="word-source-rows">
                  {visible.map((source) => {
                    const chosen = selectedIds.has(source.id);
                    return (
                      <button
                        key={source.id}
                        className={chosen ? "selected" : ""}
                        onClick={() => toggle(source)}
                      >
                        <Icon name={sourceIcon(source.type)} />
                        <span>
                          <b>{source.title || "Untitled source"}</b>
                          <small>{source.publication || source.doi || "Saved reference"}</small>
                        </span>
                        <span>{source.authors || "Unknown creator"}</span>
                        <span>{source.year || "n.d."}</span>
                        <span>{source.type || "Other"}</span>
                        <i className={chosen ? "chosen" : ""}>
                          <Icon name={chosen ? "Check" : "Plus"} size={14} />
                        </i>
                      </button>
                    );
                  })}
                  {!visible.length && (
                    <div className="word-picker-empty">
                      <Icon name="SearchX" size={34} />
                      <b>No saved references match this view</b>
                      <span>Try another search or library section.</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </main>
        </div>

        {error && (
          <div className="word-picker-error">
            <Icon name="AlertTriangle" /> {error}
          </div>
        )}
        <footer className="word-picker-footer">
          <span>
            <Icon name="Database" />
            {desktopOnly
              ? "Preview mode · copy a citation, or start insertion from Word for a live field"
              : waitingForWord
                ? "Selection sent · waiting for Word to confirm insertion"
                : "Showing references from your persistent local library"}
          </span>
          <label>
            Citation style
            <select value={style} onChange={(event) => setStyle(event.target.value)}>
              {CITATION_STYLE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option === DEFAULT_CITATION_STYLE ? `${option} (default)` : option}
                </option>
              ))}
            </select>
          </label>
          <button
            className="secondary"
            onClick={cancel}
            disabled={busy}
          >
            {desktopOnly ? "Close" : "Cancel"}
          </button>
          <button
            className="primary"
            onClick={submit}
            disabled={!selected.length || busy || waitingForWord}
          >
            <Icon
              name={
                busy || waitingForWord
                  ? "LoaderCircle"
                  : desktopOnly
                    ? "Copy"
                    : session.editing
                      ? "Pencil"
                      : "Quote"
              }
              className={busy || waitingForWord ? "spin" : ""}
            />
            {waitingForWord
              ? "Finishing in Word…"
              : desktopOnly
                ? "Copy citation"
                : session.editing
                  ? "Update citation"
                  : "Add citation"}
          </button>
        </footer>
      </section>
    </div>
  );
}

function CitationDetails({
  selected,
  sourceById,
  focusedId,
  setFocusedId,
  updateItem,
}) {
  const item = selected.find((entry) => entry.id === focusedId);
  const source = sourceById.get(focusedId);
  if (!item || !source)
    return (
      <div className="word-picker-empty">
        <Icon name="MousePointerClick" size={34} />
        <b>Select a reference to edit its citation details</b>
      </div>
    );
  return (
    <div className="word-citation-details">
      <aside>
        <b>SELECTED REFERENCES</b>
        {selected.map((entry, index) => {
          const candidate = sourceById.get(entry.id);
          if (!candidate) return null;
          return (
            <button
              key={entry.id}
              className={entry.id === focusedId ? "active" : ""}
              onClick={() => setFocusedId(entry.id)}
            >
              <small>{index + 1}</small>
              <span>
                <b>{candidate.title}</b>
                <em>{familyName(candidate)}</em>
              </span>
            </button>
          );
        })}
      </aside>
      <section>
        <span className="word-detail-type">
          <Icon name={sourceIcon(source.type)} /> {source.type || "Saved source"}
        </span>
        <h2>{source.title}</h2>
        <p>
          {source.authors || "Unknown creator"} · {source.year || "n.d."}
          {source.publication ? ` · ${source.publication}` : ""}
        </p>
        <div className="word-detail-fields">
          <label>
            Page or locator
            <input
              autoFocus
              value={item.locator}
              onChange={(event) => updateItem(item.id, { locator: event.target.value })}
              placeholder="e.g. 44–46"
            />
          </label>
          <label>
            Prefix
            <input
              value={item.prefix}
              onChange={(event) => updateItem(item.id, { prefix: event.target.value })}
              placeholder="e.g. see "
            />
          </label>
          <label>
            Suffix
            <input
              value={item.suffix}
              onChange={(event) => updateItem(item.id, { suffix: event.target.value })}
              placeholder="e.g. for a review"
            />
          </label>
        </div>
        {source.abstract && (
          <div className="word-detail-abstract">
            <b>ABSTRACT</b>
            <p>{source.abstract}</p>
          </div>
        )}
      </section>
    </div>
  );
}
