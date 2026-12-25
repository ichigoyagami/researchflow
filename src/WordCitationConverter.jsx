import React, { useEffect, useMemo, useRef, useState } from "react";
import SharedIcon from "./Icon";
import {
  CITATION_STYLE_OPTIONS,
  DEFAULT_CITATION_STYLE,
  formatCitation,
  primaryCreatorFamily,
} from "../shared/citations.js";

const Icon = ({ name, size = 17, ...props }) => {
  return <SharedIcon name={name} size={size} {...props} />;
};

const levelMeta = {
  full: { label: "Full match", icon: "BadgeCheck", tone: "green" },
  semi: { label: "Semi match", icon: "ScanSearch", tone: "blue" },
  partial: { label: "Partial match", icon: "CircleHelp", tone: "amber" },
  unmatched: { label: "No reliable match", icon: "CircleX", tone: "red" },
};

const initialCandidates = (session) =>
  (session.candidates || []).map((candidate) => ({
    ...candidate,
    parts: candidate.parts.map((part) => ({
      ...part,
      sourceId: part.selectedSourceId || null,
      locator: part.locator || "",
      prefix: part.prefix || "",
      suffix: part.suffix || "",
    })),
  }));

export default function WordCitationConverter({
  session,
  sources,
  request,
  onDismiss,
  onClose,
  onSuccess,
}) {
  const [candidates, setCandidates] = useState(() => initialCandidates(session));
  const [style, setStyle] = useState(session.style || DEFAULT_CITATION_STYLE);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [libraryTarget, setLibraryTarget] = useState(null);
  const [libraryQuery, setLibraryQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [waitingForWord, setWaitingForWord] = useState(false);
  const [locatingId, setLocatingId] = useState(null);
  const [error, setError] = useState("");
  const waitingTimer = useRef(null);
  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources],
  );

  useEffect(() => {
    const keydown = (event) => {
      if (event.key === "Escape") {
        if (libraryTarget) setLibraryTarget(null);
        else onDismiss();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [libraryTarget, onDismiss]);

  useEffect(
    () => () => {
      if (waitingTimer.current) clearTimeout(waitingTimer.current);
    },
    [],
  );

  const completeCandidate = (candidate) =>
    candidate.parts.length > 0 &&
    candidate.parts.every((part) => sourceById.has(Number(part.sourceId)));
  const approvedCount = candidates.filter(
    (candidate) => candidate.approved && completeCandidate(candidate),
  ).length;
  const counts = ["full", "semi", "partial", "unmatched"].reduce(
    (result, level) => ({
      ...result,
      [level]: candidates.filter((candidate) => candidate.level === level).length,
    }),
    {},
  );

  const visible = candidates.filter((candidate) => {
    if (filter !== "all" && candidate.level !== filter) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return [
      candidate.text,
      ...candidate.parts.flatMap((part) => [
        part.authorText,
        part.year,
        ...part.suggestions.flatMap((suggestion) => [
          suggestion.title,
          suggestion.authors,
          suggestion.publication,
        ]),
      ]),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });

  const updateCandidate = (candidateId, updater) =>
    setCandidates((current) =>
      current.map((candidate) =>
        candidate.id === candidateId ? updater(candidate) : candidate,
      ),
    );

  const updatePart = (candidateId, partId, changes) =>
    updateCandidate(candidateId, (candidate) => {
      const parts = candidate.parts.map((part) =>
        part.id === partId ? { ...part, ...changes } : part,
      );
      return {
        ...candidate,
        parts,
        approved: candidate.approved && parts.every((part) => part.sourceId),
      };
    });

  const setApproval = (candidateId, approved) =>
    updateCandidate(candidateId, (candidate) => ({
      ...candidate,
      approved: approved && completeCandidate(candidate),
    }));

  const selectConfidence = (mode) =>
    setCandidates((current) =>
      current.map((candidate) => ({
        ...candidate,
        approved:
          mode === "none"
            ? false
            : completeCandidate(candidate) &&
              (candidate.level === "full" ||
                (mode === "strong" && candidate.level === "semi") ||
                mode === "resolved"),
      })),
    );

  const preview = (candidate) => {
    if (!completeCandidate(candidate)) return "Choose a source for every part to preview the replacement.";
    const items = candidate.parts.map((part) => ({
      id: Number(part.sourceId),
      locator: part.locator,
      prefix: part.prefix,
      suffix: part.suffix,
    }));
    return formatCitation(
      items.map((item) => sourceById.get(item.id)),
      items,
      style,
    );
  };

  const submit = async (onlyId = null) => {
    const committing = candidates.filter((candidate) => {
      if (!completeCandidate(candidate)) return false;
      if (onlyId) return candidate.id === onlyId;
      return candidate.approved;
    });
    if (!committing.length || busy || waitingForWord) return;
    const committingIds = new Set(committing.map((candidate) => candidate.id));
    setBusy(true);
    setError("");
    try {
      await request(`/api/desktop/word-conversion/${session.id}/complete`, {
        method: "POST",
        body: JSON.stringify({
          style,
          candidates: candidates.map((candidate) => ({
            id: candidate.id,
            approved: committingIds.has(candidate.id),
            parts: candidate.parts.map((part) => ({
              id: part.id,
              sourceId: Number(part.sourceId) || null,
              locator: part.locator,
              prefix: part.prefix,
              suffix: part.suffix,
            })),
          })),
        }),
      });
      setWaitingForWord(true);
      onSuccess?.(`${committing.length} citation replacement${committing.length === 1 ? "" : "s"} sent to Word`);
      waitingTimer.current = setTimeout(() => {
        setBusy(false);
        setError(
          "Word has not confirmed the replacements. Return to Word; if it is no longer waiting, cancel this request and scan again.",
        );
      }, 15_000);
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  };

  const findInDocument = async (candidateId) => {
    if (busy || waitingForWord) return;
    setLocatingId(candidateId);
    setError("");
    try {
      await request(`/api/desktop/word-conversion/${session.id}/focus`, {
        method: "POST",
        body: JSON.stringify({ candidateId }),
      });
      onSuccess?.("Citation selected in Word — return here after checking it");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      window.setTimeout(() => setLocatingId(null), 1800);
    }
  };

  const libraryRows = useMemo(() => {
    const needle = libraryQuery.trim().toLowerCase();
    return sources
      .filter(
        (source) =>
          !needle ||
          [
            source.title,
            source.authors,
            source.year,
            source.publication,
            source.doi,
          ]
            .join(" ")
            .toLowerCase()
            .includes(needle),
      )
      .slice(0, 100);
  }, [libraryQuery, sources]);

  return (
    <div className="word-picker-backdrop" role="dialog" aria-modal="true">
      <section className="citation-converter">
        <header className="word-picker-header">
          <div className="word-picker-brand">
            <Icon name="ScanSearch" size={19} />
          </div>
          <div className="word-picker-search">
            <Icon name="Search" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search detected citations or proposed library matches"
            />
            {query && (
              <button onClick={() => setQuery("")} title="Clear search">
                <Icon name="X" />
              </button>
            )}
          </div>
          <span className="word-connected">
            <i /> Reviewing citations from Word
          </span>
          <button
            className="word-picker-close"
            onClick={onDismiss}
            title="Cancel conversion"
          >
            <Icon name="X" size={21} />
          </button>
        </header>

        <section className="conversion-overview">
          <div>
            <span>CITATION FIND &amp; REPLACE</span>
            <h2>Find, tag, review, and replace document citations</h2>
            <p>
              Full matches can be approved together. Semi and partial matches
              stay visible for your review; uncertain text is never replaced
              automatically.
            </p>
          </div>
          <div className="conversion-summary">
            {Object.entries(levelMeta).map(([level, meta]) => (
              <button
                key={level}
                className={`${meta.tone} ${filter === level ? "active" : ""}`}
                onClick={() => setFilter(filter === level ? "all" : level)}
              >
                <Icon name={meta.icon} />
                <span>
                  <b>{counts[level] || 0}</b>
                  {meta.label}
                </span>
              </button>
            ))}
          </div>
          <div className="conversion-bulk-actions">
            <button className="secondary" onClick={() => selectConfidence("full")}>
              Tag full matches
            </button>
            <button className="secondary" onClick={() => selectConfidence("strong")}>
              Tag full + semi
            </button>
            <button className="secondary" onClick={() => selectConfidence("resolved")}>
              Tag all resolved
            </button>
            <button className="secondary" onClick={() => selectConfidence("none")}>
              Clear tags
            </button>
          </div>
        </section>

        <main className="conversion-results">
          {!visible.length ? (
            <div className="word-picker-empty">
              <Icon name="SearchX" size={34} />
              <b>No detected citations match this view</b>
              <span>Clear the search or choose another confidence filter.</span>
            </div>
          ) : (
            visible.map((candidate, index) => {
              const meta = levelMeta[candidate.level] || levelMeta.unmatched;
              const complete = completeCandidate(candidate);
              return (
                <article className={`conversion-candidate ${candidate.approved ? "approved" : ""}`} key={candidate.id}>
                  <div className="conversion-candidate-head">
                    <label>
                      <input
                        type="checkbox"
                        checked={Boolean(candidate.approved && complete)}
                        disabled={!complete || waitingForWord}
                        onChange={(event) =>
                          setApproval(candidate.id, event.target.checked)
                        }
                      />
                      <span>
                        {candidate.approved && complete
                          ? `Citation ${index + 1} tagged for replacement`
                          : `Tag citation ${index + 1}`}
                      </span>
                    </label>
                    <div className="conversion-candidate-actions">
                      <span className={`conversion-level ${meta.tone}`}>
                        <Icon name={meta.icon} /> {meta.label}
                      </span>
                      <button
                        className="secondary"
                        disabled={busy || waitingForWord}
                        onClick={() => findInDocument(candidate.id)}
                        title="Bring Word forward and select this exact detected text"
                      >
                        <Icon
                          name={locatingId === candidate.id ? "LoaderCircle" : "LocateFixed"}
                          className={locatingId === candidate.id ? "spin" : ""}
                        />
                        {locatingId === candidate.id ? "Finding in Word…" : "Find in document"}
                      </button>
                      <button
                        className="secondary"
                        disabled={!complete || busy || waitingForWord}
                        onClick={() => submit(candidate.id)}
                      >
                        <Icon name="Replace" /> Replace this citation
                      </button>
                    </div>
                  </div>
                  <div className="conversion-comparison">
                    <section>
                      <small>FOUND IN WORD</small>
                      <blockquote>{candidate.text}</blockquote>
                    </section>
                    <Icon name="ArrowRight" />
                    <section>
                      <small>RESEARCHFLOW PREVIEW · {style.toUpperCase()}</small>
                      <blockquote className={complete ? "ready" : ""}>
                        {preview(candidate)}
                      </blockquote>
                    </section>
                  </div>
                  <div className="conversion-parts">
                    {candidate.parts.map((part, partIndex) => {
                      const selectedSource = sourceById.get(Number(part.sourceId));
                      const selectedSuggestion = part.suggestions.find(
                        (suggestion) => suggestion.sourceId === Number(part.sourceId),
                      );
                      const partMeta = levelMeta[part.level] || levelMeta.unmatched;
                      return (
                        <div className="conversion-part" key={part.id}>
                          <div className="conversion-part-label">
                            <span>{partIndex + 1}</span>
                            <div>
                              <b>{part.authorText}</b>
                              <small>
                                {part.year}
                                {part.locator ? ` · locator ${part.locator}` : ""}
                              </small>
                            </div>
                            <span className={`conversion-level ${partMeta.tone}`}>
                              {partMeta.label}
                            </span>
                          </div>
                          <div className="conversion-source-choice">
                            {selectedSource ? (
                              <div>
                                <Icon name="BookOpen" />
                                <span>
                                  <b>{selectedSource.title}</b>
                                  <small>
                                    {selectedSource.authors || "Unknown creator"} · {selectedSource.year || "n.d."}
                                    {selectedSource.publication
                                      ? ` · ${selectedSource.publication}`
                                      : ""}
                                  </small>
                                </span>
                                {selectedSuggestion ? (
                                  <em>{selectedSuggestion.score}%</em>
                                ) : (
                                  <em>manual</em>
                                )}
                              </div>
                            ) : (
                              <div className="missing">
                                <Icon name="CircleHelp" />
                                <span>
                                  <b>No library source selected</b>
                                  <small>Choose a suggestion or search the complete library.</small>
                                </span>
                              </div>
                            )}
                            <div className="conversion-suggestions">
                              {part.suggestions.slice(0, 3).map((suggestion) => (
                                <button
                                  key={suggestion.sourceId}
                                  className={
                                    Number(part.sourceId) === suggestion.sourceId
                                      ? "selected"
                                      : ""
                                  }
                                  onClick={() =>
                                    updatePart(candidate.id, part.id, {
                                      sourceId: suggestion.sourceId,
                                    })
                                  }
                                  title={suggestion.reasons.join(" · ")}
                                >
                                  <b>{suggestion.score}%</b>
                                  <span>{suggestion.title}</span>
                                </button>
                              ))}
                              <button
                                onClick={() => {
                                  setLibraryTarget({
                                    candidateId: candidate.id,
                                    partId: part.id,
                                  });
                                  setLibraryQuery(part.authorText);
                                }}
                              >
                                <Icon name="Library" /> Search library
                              </button>
                              {part.sourceId && (
                                <button
                                  onClick={() =>
                                    updatePart(candidate.id, part.id, {
                                      sourceId: null,
                                    })
                                  }
                                >
                                  <Icon name="X" /> Clear
                                </button>
                              )}
                            </div>
                            <div className="conversion-locators">
                              <label>
                                Locator
                                <input
                                  value={part.locator}
                                  onChange={(event) =>
                                    updatePart(candidate.id, part.id, {
                                      locator: event.target.value,
                                    })
                                  }
                                  placeholder="e.g. 44–46"
                                />
                              </label>
                              <label>
                                Prefix
                                <input
                                  value={part.prefix}
                                  onChange={(event) =>
                                    updatePart(candidate.id, part.id, {
                                      prefix: event.target.value,
                                    })
                                  }
                                  placeholder="e.g. see"
                                />
                              </label>
                              <label>
                                Suffix
                                <input
                                  value={part.suffix}
                                  onChange={(event) =>
                                    updatePart(candidate.id, part.id, {
                                      suffix: event.target.value,
                                    })
                                  }
                                  placeholder="optional"
                                />
                              </label>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}
        </main>

        {error && (
          <div className="word-picker-error">
            <Icon name="AlertTriangle" /> {error}
          </div>
        )}
        <footer className="word-picker-footer">
          <span>
            <Icon name="ShieldCheck" />
            {waitingForWord
              ? "Approved matches sent · Word is creating live citations"
              : `${approvedCount} of ${candidates.length} detected citations approved`}
          </span>
          <label>
            Replacement style
            <select value={style} onChange={(event) => setStyle(event.target.value)}>
              {CITATION_STYLE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option === DEFAULT_CITATION_STYLE ? `${option} (default)` : option}
                </option>
              ))}
            </select>
          </label>
          <button className="secondary" onClick={onDismiss} disabled={busy}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={() => submit()}
            disabled={!approvedCount || busy || waitingForWord}
          >
            <Icon
              name={waitingForWord || busy ? "LoaderCircle" : "ReplaceAll"}
              className={waitingForWord || busy ? "spin" : ""}
            />
            {waitingForWord
              ? "Replacing in Word…"
              : `Replace all tagged (${approvedCount})`}
          </button>
        </footer>

        {libraryTarget && (
          <div className="conversion-library-backdrop" onMouseDown={() => setLibraryTarget(null)}>
            <aside onMouseDown={(event) => event.stopPropagation()}>
              <header>
                <div>
                  <b>Choose a ResearchFlow source</b>
                  <span>Search the complete persistent library</span>
                </div>
                <button onClick={() => setLibraryTarget(null)}>
                  <Icon name="X" />
                </button>
              </header>
              <div className="conversion-library-search">
                <Icon name="Search" />
                <input
                  autoFocus
                  value={libraryQuery}
                  onChange={(event) => setLibraryQuery(event.target.value)}
                  placeholder="Title, creator, year, journal, or DOI"
                />
              </div>
              <div className="conversion-library-results">
                {libraryRows.map((source) => (
                  <button
                    key={source.id}
                    onClick={() => {
                      updatePart(libraryTarget.candidateId, libraryTarget.partId, {
                        sourceId: source.id,
                      });
                      setLibraryTarget(null);
                    }}
                  >
                    <Icon name="BookOpen" />
                    <span>
                      <b>{source.title}</b>
                      <small>
                        {primaryCreatorFamily(source)}, {source.year || "n.d."}
                        {source.publication ? ` · ${source.publication}` : ""}
                      </small>
                    </span>
                    <Icon name="Plus" />
                  </button>
                ))}
                {!libraryRows.length && (
                  <div className="word-picker-empty">
                    <Icon name="SearchX" size={30} />
                    <b>No library source matches</b>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}
