import React, { useEffect, useMemo, useRef, useState } from "react";
import SharedIcon from "./Icon";

const Icon = ({ name, size = 17, ...props }) => {
  return <SharedIcon name={name} size={size} {...props} />;
};

const relevanceMeta = {
  high: ["Highly relevant", "green"],
  moderate: ["Moderately relevant", "blue"],
  low: ["Low relevance", "amber"],
  unclear: ["Unclear", "red"],
};

export default function WordCitationUsage({
  session,
  sources,
  request,
  onDismiss,
  onSuccess,
}) {
  const [query, setQuery] = useState("");
  const [researchQuestion, setResearchQuestion] = useState("");
  const [results, setResults] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [locatingId, setLocatingId] = useState(null);
  const [relinkingId, setRelinkingId] = useState(null);
  const [replaceTarget, setReplaceTarget] = useState(null);
  const [replaceQuery, setReplaceQuery] = useState("");
  const [replacementParts, setReplacementParts] = useState([]);
  const [replacementPartId, setReplacementPartId] = useState(null);
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState("");
  const locatingTimer = useRef(null);
  const relinkingTimer = useRef(null);
  const sourceById = useMemo(
    () => new Map(sources.map((source) => [Number(source.id), source])),
    [sources],
  );
  const occurrences = session.occurrences || [];
  const uniqueSourceIds = [...new Set(occurrences.flatMap((entry) => entry.sourceIds))];
  const relinkable = occurrences.filter((entry) =>
    ["relink", "legacy"].includes(entry.connectionStatus),
  );
  const missing = occurrences.filter((entry) =>
    ["missing", "embedded", "replace-failed"].includes(entry.connectionStatus),
  );
  const visible = occurrences.filter((occurrence) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return [
      occurrence.text,
      occurrence.context,
      ...occurrence.sourceIds.flatMap((id) => {
        const source = sourceById.get(Number(id));
        return [source?.title, source?.authors, source?.year, source?.publication];
      }),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });

  useEffect(
    () => () => {
      if (locatingTimer.current) window.clearTimeout(locatingTimer.current);
      if (relinkingTimer.current) window.clearTimeout(relinkingTimer.current);
    },
    [],
  );

  const findInDocument = async (occurrence) => {
    setLocatingId(occurrence.id);
    setError("");
    try {
      await request(`/api/desktop/word-usage/${session.id}/focus`, {
        method: "POST",
        body: JSON.stringify({ occurrenceId: occurrence.id }),
      });
      onSuccess?.("Citation selected in Word — this usage window remains open");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (locatingTimer.current) window.clearTimeout(locatingTimer.current);
      locatingTimer.current = window.setTimeout(() => setLocatingId(null), 1800);
    }
  };

  const assess = async (occurrence) => {
    setBusyId(occurrence.id);
    setError("");
    try {
      const outcome = await request("/api/relevance/assess", {
        method: "POST",
        body: JSON.stringify({
          sourceIds: occurrence.sourceIds,
          question: researchQuestion,
          context: occurrence.context,
        }),
      });
      setResults((current) => ({ ...current, [occurrence.id]: outcome }));
      onSuccess?.(
        `${outcome.provider} assessed ${outcome.results.length} source${outcome.results.length === 1 ? "" : "s"}`,
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyId(null);
    }
  };

  const relink = async (occurrenceId = null) => {
    setRelinkingId(occurrenceId || "all");
    setError("");
    try {
      const outcome = await request(`/api/desktop/word-usage/${session.id}/relink`, {
        method: "POST",
        body: JSON.stringify({ occurrenceId }),
      });
      onSuccess?.(
        `${outcome.added} citation link${outcome.added === 1 ? "" : "s"} sent to Word`,
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (relinkingTimer.current) window.clearTimeout(relinkingTimer.current);
      relinkingTimer.current = window.setTimeout(() => setRelinkingId(null), 1800);
    }
  };

  const openReplacement = (occurrence) => {
    const parts = occurrence.parts?.length
      ? occurrence.parts
      : (occurrence.sourceIds?.length ? occurrence.sourceIds : [null]).map(
          (sourceId, index) => ({
            id: `part-${index + 1}`,
            index,
            original: `Citation source ${index + 1}`,
            selectedSourceId: sourceId,
            locator: "",
            prefix: "",
            suffix: "",
            suggestions: [],
          }),
        );
    const prepared = parts.map((part, index) => ({
      ...part,
      id: part.id || `part-${index + 1}`,
      sourceId: Number(part.selectedSourceId) || null,
    }));
    const firstPart = prepared.find((part) => !part.sourceId) || prepared[0];
    setReplaceTarget(occurrence);
    setReplacementParts(prepared);
    setReplacementPartId(firstPart?.id || null);
    setReplaceQuery(
      [firstPart?.authorText, firstPart?.year].filter(Boolean).join(" ") ||
        occurrence.embeddedSources?.[0]?.title ||
        "",
    );
    setError("");
  };

  const activeReplacementPart = replacementParts.find(
    (part) => part.id === replacementPartId,
  ) || replacementParts[0];

  const replacementSources = useMemo(() => {
    const needles = replaceQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const suggestionOrder = new Map(
      (activeReplacementPart?.suggestions || []).map((suggestion, index) => [
        Number(suggestion.sourceId),
        index,
      ]),
    );
    return sources
      .filter((source) =>
        !needles.length ||
        needles.every((needle) => [source.title, source.authors, source.year, source.publication, source.doi]
          .join(" ")
          .toLowerCase()
          .includes(needle)),
      )
      .sort((left, right) =>
        (suggestionOrder.get(Number(left.id)) ?? 999) -
          (suggestionOrder.get(Number(right.id)) ?? 999) ||
        String(left.title || "").localeCompare(String(right.title || "")),
      );
  }, [activeReplacementPart, replaceQuery, sources]);

  const selectReplacementPart = (part) => {
    setReplacementPartId(part.id);
    setReplaceQuery([part.authorText, part.year].filter(Boolean).join(" "));
  };

  const chooseReplacement = (sourceId) => {
    if (!activeReplacementPart) return;
    if (replacementParts.some(
      (part) => part.id !== activeReplacementPart.id && Number(part.sourceId) === Number(sourceId),
    )) {
      setError("That Library source is already linked to another part of this citation.");
      return;
    }
    const updated = replacementParts.map((part) =>
      part.id === activeReplacementPart.id ? { ...part, sourceId: Number(sourceId) } : part,
    );
    setReplacementParts(updated);
    setError("");
    const nextPart = updated.find((part) => !part.sourceId);
    if (nextPart) selectReplacementPart(nextPart);
  };

  const replaceCitation = async () => {
    if (
      !replaceTarget ||
      !replacementParts.length ||
      replacementParts.some((part) => !part.sourceId) ||
      replacing
    ) return;
    setReplacing(true);
    setError("");
    try {
      const outcome = await request(`/api/desktop/word-usage/${session.id}/replace`, {
        method: "POST",
        body: JSON.stringify({
          occurrenceId: replaceTarget.id,
          items: replacementParts.map((part) => ({
            partId: part.id,
            sourceId: Number(part.sourceId),
            locator: part.locator || "",
            prefix: part.prefix || "",
            suffix: part.suffix || "",
          })),
        }),
      });
      onSuccess?.(
        `${outcome.replaced} fresh Library source${outcome.replaced === 1 ? "" : "s"} sent to Word`,
      );
      setReplaceTarget(null);
      setReplacementParts([]);
      setReplacementPartId(null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setReplacing(false);
    }
  };

  return (
    <div className="word-picker-backdrop" role="dialog" aria-modal="true">
      <section className="citation-usage-window">
        <header className="word-picker-header">
          <div className="word-picker-brand"><Icon name="ListTree" /></div>
          <div className="word-picker-search">
            <Icon name="Search" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search citations, source titles, authors, or document text"
            />
          </div>
          <span className="word-connected"><i /> Live Word citations</span>
          <button className="word-picker-close" onClick={onDismiss} title="Close usage review">
            <Icon name="X" size={21} />
          </button>
        </header>

        <section className="usage-overview">
          <div>
            <span>CITATION USAGE</span>
            <h2>See where every citation is used</h2>
            <p>
              Open an occurrence at its exact Word location, inspect the surrounding
              claim, and assess how well the saved source fits it.
            </p>
          </div>
          <div className="usage-counts">
            <strong>{occurrences.length}<small>occurrences</small></strong>
            <strong>{uniqueSourceIds.length}<small>unique sources</small></strong>
            <strong>{relinkable.length + missing.length}<small>links to review</small></strong>
            <strong>{session.style}<small>document style</small></strong>
          </div>
        </section>

        {(relinkable.length > 0 || missing.length > 0) && (
          <section className="usage-link-review">
            <div>
              <Icon name="RefreshCw" />
              <span>
                <b>This document contains citations created from another or older ResearchFlow Library.</b>
                <small>
                  {relinkable.length} can be safely connected to imported sources. {missing.length} need manual review because no unique match was found.
                </small>
              </span>
            </div>
            {relinkable.length > 0 && (
              <button className="primary" disabled={Boolean(relinkingId)} onClick={() => relink(null)}>
                {relinkingId === "all" ? <Icon name="LoaderCircle" className="spin" /> : <Icon name="Link" />}
                Relink all safe matches
              </button>
            )}
          </section>
        )}

        <label className="research-question-field">
          <span><Icon name="Target" /> Research question or claim to test</span>
          <textarea
            value={researchQuestion}
            onChange={(event) => setResearchQuestion(event.target.value)}
            placeholder="Optional: enter the argument, research question, or point you are trying to support. If blank, ResearchFlow uses each citation’s surrounding paragraph."
          />
          <small>
            Relevance is guidance, not proof. Always inspect the source and exact
            passage before relying on the citation.
          </small>
        </label>

        {error && <div className="usage-error"><Icon name="CircleAlert" />{error}</div>}

        <section className="usage-list">
          {visible.map((occurrence, index) => {
            const outcome = results[occurrence.id];
            return (
              <article className="usage-row" key={occurrence.id}>
                <div className="usage-row-number">{index + 1}</div>
                <div className="usage-row-main">
                  <div className="usage-citation-line">
                    <div>
                      <span>WORD CITATION</span>
                      <h3>{occurrence.text}</h3>
                    </div>
                    <button
                      className="secondary"
                      disabled={Boolean(locatingId)}
                      onClick={() => findInDocument(occurrence)}
                    >
                      {locatingId === occurrence.id ? (
                        <Icon name="LoaderCircle" className="spin" />
                      ) : (
                        <Icon name="LocateFixed" />
                      )}
                      Go to citation in Word
                    </button>
                  </div>
                  <blockquote>{occurrence.context || "No surrounding paragraph was returned by Word."}</blockquote>
                  {occurrence.connectionStatus === "relink" && (
                    <div className="usage-connection-note amber">
                      <Icon name="Link2Off" />
                      <span><b>Imported Library match found</b><small>The original local source ID changed. Review the source below, then relink this citation.</small></span>
                    </div>
                  )}
                  {occurrence.connectionStatus === "legacy" && (
                    <div className="usage-connection-note blue">
                      <Icon name="History" />
                      <span><b>Older citation link</b><small>Upgrade it to a portable DOI/ISBN/metadata link so another ResearchFlow user can open it.</small></span>
                    </div>
                  )}
                  {occurrence.connectionStatus === "missing" && (
                    <div className="usage-connection-note red">
                      <Icon name="CircleAlert" />
                      <span>
                        <b>Source not connected</b>
                        <small>
                          Import the matching source, or use Add/Edit Citation in Word to select it manually.
                          {occurrence.unresolved?.some((item) => item.ambiguous) ? " More than one Library source may match." : " No unique Library match was found."}
                        </small>
                      </span>
                    </div>
                  )}
                  {occurrence.connectionStatus === "embedded" && (
                    <div className="usage-connection-note amber">
                      <Icon name="ArchiveRestore" />
                      <span>
                        <b>Source information recovered from the shared document</b>
                        <small>The citation can still be formatted, but it is not attached to a source in this Library. Choose the matching Library source below to replace and reconnect it.</small>
                      </span>
                    </div>
                  )}
                  {["relinking", "replacing", "applying"].includes(occurrence.connectionStatus) && (
                    <div className="usage-connection-note blue">
                      <Icon name="LoaderCircle" className="spin" />
                      <span><b>Waiting for Word</b><small>ResearchFlow is replacing this exact citation field and will confirm when the document link is updated.</small></span>
                    </div>
                  )}
                  {occurrence.connectionStatus === "replace-failed" && (
                    <div className="usage-connection-note red">
                      <Icon name="CircleAlert" />
                      <span><b>Word could not repair this occurrence</b><small>{occurrence.changeError || "Reopen Citation Usage, then choose Reconnect citation sources again."}</small></span>
                    </div>
                  )}
                  <div className="usage-sources">
                    {occurrence.sourceIds.map((id, sourceIndex) => {
                      const source = sourceById.get(Number(id));
                      return (
                        <div key={`${id}-${sourceIndex}`}>
                          <Icon name="BookMarked" />
                          <span>
                            <b>{source?.title || `Source ${id}`}</b>
                            <small>
                              {[source?.authors, source?.year, source?.publication]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </span>
                        </div>
                      );
                    })}
                    {(occurrence.embeddedSources || []).map((source, sourceIndex) => (
                      <div key={`embedded-${sourceIndex}`}>
                        <Icon name="FileArchive" />
                        <span>
                          <b>{source.title || "Source embedded in document"}</b>
                          <small>{[source.authors, source.year, source.publication].filter(Boolean).join(" · ")}</small>
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="usage-row-actions">
                    {["relink", "legacy"].includes(occurrence.connectionStatus) && (
                      <button
                        className="primary"
                        disabled={Boolean(relinkingId)}
                        onClick={() => relink(occurrence.id)}
                      >
                        {relinkingId === occurrence.id ? <Icon name="LoaderCircle" className="spin" /> : <Icon name="Link" />}
                        {occurrence.connectionStatus === "legacy" ? "Make citation portable" : "Relink this citation"}
                      </button>
                    )}
                    <button
                      className="secondary"
                      disabled={["relinking", "replacing", "applying"].includes(occurrence.connectionStatus)}
                      onClick={() => openReplacement(occurrence)}
                    >
                      <Icon name="Replace" />
                      Reconnect citation sources
                    </button>
                    <button
                      className="primary assess-relevance-button"
                      disabled={busyId === occurrence.id || !occurrence.sourceIds.length}
                      onClick={() => assess(occurrence)}
                    >
                      {busyId === occurrence.id ? (
                        <Icon name="LoaderCircle" className="spin" />
                      ) : (
                        <Icon name="Sparkles" />
                      )}
                      Assess relevance
                    </button>
                  </div>
                  {outcome && (
                    <div className="relevance-results">
                      <header>
                        <b>{outcome.provider}</b>
                        {outcome.model && <span>{outcome.model}</span>}
                      </header>
                      {outcome.warning && (
                        <p className="relevance-warning"><Icon name="Info" />{outcome.warning}</p>
                      )}
                      {outcome.results.map((result) => {
                        const source = sourceById.get(Number(result.sourceId));
                        const [label, tone] =
                          relevanceMeta[result.relevance] || relevanceMeta.unclear;
                        return (
                          <section className={`relevance-result ${tone}`} key={result.sourceId}>
                            <div className="relevance-score">
                              <strong>{result.score}</strong><span>/100</span>
                            </div>
                            <div>
                              <b>{source?.title || `Source ${result.sourceId}`}</b>
                              <span>{label} · {result.stance}</span>
                              <p>{result.rationale}</p>
                              <small>
                                Basis: {result.basis}. {result.limitation}
                              </small>
                            </div>
                          </section>
                        );
                      })}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
          {!visible.length && (
            <div className="usage-empty">
              <Icon name="SearchX" />
              <h3>No citation usages match this search</h3>
            </div>
          )}
        </section>
        {replaceTarget && (
          <div className="usage-replace-backdrop" onMouseDown={() => setReplaceTarget(null)}>
            <aside className="usage-replace-panel" onMouseDown={(event) => event.stopPropagation()}>
              <header>
                <div>
                  <span>REPAIR LIVE WORD CITATION</span>
                  <h3>Reconnect every citation item</h3>
                  <p>{replaceTarget.text}</p>
                </div>
                <button onClick={() => setReplaceTarget(null)} title="Close replacement selector">
                  <Icon name="X" />
                </button>
              </header>
              <div className="usage-replace-parts">
                {replacementParts.map((part, index) => {
                  const selectedSource = sourceById.get(Number(part.sourceId));
                  return (
                    <button
                      key={part.id}
                      className={`${part.id === activeReplacementPart?.id ? "active" : ""} ${selectedSource ? "complete" : ""}`}
                      onClick={() => selectReplacementPart(part)}
                    >
                      <i>{index + 1}</i>
                      <span>
                        <b>{part.original || `Citation source ${index + 1}`}</b>
                        <small>
                          {selectedSource
                            ? `Linked to ${selectedSource.title || "Untitled source"}`
                            : "Choose the matching source from this Library"}
                        </small>
                      </span>
                      <Icon name={selectedSource ? "CheckCircle2" : "CircleHelp"} />
                    </button>
                  );
                })}
              </div>
              <label className="usage-replace-search">
                <Icon name="Search" />
                <input
                  autoFocus
                  value={replaceQuery}
                  onChange={(event) => setReplaceQuery(event.target.value)}
                  placeholder="Search this Library by title, author, year, or DOI"
                />
                {replaceQuery && <button onClick={() => setReplaceQuery("")}><Icon name="X" size={14} /></button>}
              </label>
              <div className="usage-replace-results">
                {replacementSources.slice(0, 100).map((source) => {
                  const selected = Number(activeReplacementPart?.sourceId) === Number(source.id);
                  const usedElsewhere = replacementParts.some(
                    (part) => part.id !== activeReplacementPart?.id && Number(part.sourceId) === Number(source.id),
                  );
                  return (
                    <button
                      key={source.id}
                      className={selected ? "selected" : ""}
                      disabled={usedElsewhere}
                      onClick={() => chooseReplacement(Number(source.id))}
                    >
                      <Icon name="BookMarked" />
                      <span>
                        <b>{source.title || "Untitled source"}</b>
                        <small>{[source.authors, source.year, source.publication, source.doi].filter(Boolean).join(" · ")}</small>
                      </span>
                      <i><Icon name={selected ? "Check" : usedElsewhere ? "LockKeyhole" : "Plus"} size={14} /></i>
                    </button>
                  );
                })}
                {!replacementSources.length && (
                  <div className="usage-replace-empty">
                    <Icon name="SearchX" />
                    <b>No Library source matches this search</b>
                    <span>Import the source first, then return to this selector.</span>
                  </div>
                )}
              </div>
              <footer>
                <span>{replacementParts.filter((part) => part.sourceId).length}/{replacementParts.length} citation items linked</span>
                <button className="secondary" onClick={() => setReplaceTarget(null)}>Cancel</button>
                <button
                  className="primary"
                  disabled={!replacementParts.length || replacementParts.some((part) => !part.sourceId) || replacing}
                  onClick={replaceCitation}
                >
                  <Icon name={replacing ? "LoaderCircle" : "Replace"} className={replacing ? "spin" : ""} />
                  Repair citation in Word
                </button>
              </footer>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}
