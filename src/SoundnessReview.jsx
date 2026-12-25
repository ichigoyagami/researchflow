import React, { useEffect, useMemo, useRef, useState } from "react";
import SharedIcon from "./Icon";

const Icon = ({ name, size = 18, ...props }) => {
  return <SharedIcon name={name} size={size} {...props} />;
};

const TYPES = [
  ["proposal", "Research proposal"],
  ["essay", "Academic essay"],
  ["thesis", "Thesis"],
  ["dissertation", "Dissertation"],
  ["report", "Research report"],
  ["article", "Journal article"],
];

const VERDICTS = {
  strong: ["Strong", "green"],
  "mostly-sound": ["Mostly sound", "blue"],
  developing: ["Developing", "amber"],
  weak: ["Needs substantial work", "red"],
};

const CLAIM_STATUS = {
  supported: ["Supported", "green", "BadgeCheck"],
  contradicted: ["Potential contradiction", "red", "BadgeX"],
  contextual: ["Context only", "blue", "Info"],
  "library-evidence-available": ["Library evidence available", "blue", "LibraryBig"],
  "needs-verification": ["Needs verification", "amber", "SearchCheck"],
  unsupported: ["Unsupported", "red", "CircleAlert"],
};

const FILTERS = [
  ["all", "All claims"],
  ["unsupported", "Unsupported"],
  ["attention", "Needs attention"],
  ["supported", "Supported"],
  ["library-match", "Library matches"],
];

const CLAIMS_PER_PAGE = 10;
const countWords = (text) =>
  text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;

const filterClaim = (claim, filter) => {
  if (filter === "all") return true;
  if (filter === "attention")
    return ["unsupported", "needs-verification", "contradicted"].includes(claim.status);
  if (filter === "library-match")
    return ["supported", "library-evidence-available"].includes(claim.status);
  return claim.status === filter;
};

export default function SoundnessReview({
  sources,
  projects,
  request,
  onOpenSource,
  onLibraryChanged,
  onOpenSettings,
  onSettingsChanged,
  showToast,
  openAIConfigured,
}) {
  const inputRef = useRef(null);
  const claimsRef = useRef(null);
  const [document, setDocument] = useState(null);
  const [draftText, setDraftText] = useState("");
  const [documentType, setDocumentType] = useState("proposal");
  const [researchQuestion, setResearchQuestion] = useState("");
  const [scope, setScope] = useState("all");
  const [analysis, setAnalysis] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [claimFilter, setClaimFilter] = useState("all");
  const [claimSearch, setClaimSearch] = useState("");
  const [claimPage, setClaimPage] = useState(0);
  const [useAI, setUseAI] = useState(false);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [focusedClaim, setFocusedClaim] = useState(null);
  const [discoveryByClaim, setDiscoveryByClaim] = useState({});
  const [discoveryBusy, setDiscoveryBusy] = useState("");
  const [addingResult, setAddingResult] = useState("");
  const [showAISetup, setShowAISetup] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [savingAI, setSavingAI] = useState(false);

  const scopeSources = useMemo(() => {
    if (scope === "unfiled") return sources.filter((source) => !source.project);
    if (scope.startsWith("project:")) {
      const projectId = Number(scope.slice(8));
      return sources.filter((source) => Number(source.project) === projectId);
    }
    return sources;
  }, [scope, sources]);

  const filteredClaims = useMemo(() => {
    const query = claimSearch.trim().toLowerCase();
    return (analysis?.claims || []).filter(
      (claim) =>
        filterClaim(claim, claimFilter) &&
        (!query ||
          [claim.excerpt, claim.explanation, claim.recommendation]
            .join(" ")
            .toLowerCase()
            .includes(query)),
    );
  }, [analysis, claimFilter, claimSearch]);

  useEffect(() => setClaimPage(0), [claimFilter, claimSearch]);

  const extractFile = async (file) => {
    if (!file) return;
    setBusy("extract");
    setError("");
    setAnalysis(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const extracted = await request("/api/soundness/extract", {
        method: "POST",
        body: form,
      });
      setDocument({ ...extracted, inputMode: "file" });
      setDraftText(extracted.text);
      setPreviewExpanded(false);
      showToast?.(`${extracted.fileName} opened for review`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const usePastedText = () => {
    const text = draftText.trim();
    const wordCount = countWords(text);
    if (wordCount < 80) {
      setError("Paste at least 80 words for a meaningful soundness review");
      return;
    }
    setDocument({
      fileName: "Pasted text",
      text,
      wordCount,
      sourceWordCount: wordCount,
      characterCount: text.length,
      sourceCharacterCount: text.length,
      pageCount: null,
      truncated: false,
      inputMode: "pasted",
    });
    setAnalysis(null);
    setPreviewExpanded(false);
    setError("");
  };

  const runReview = async () => {
    const text = (document?.text || draftText).trim();
    if (countWords(text) < 80) {
      setError("Open a document or paste at least 80 words before scanning");
      return;
    }
    setBusy("analyse");
    setError("");
    try {
      const result = await request("/api/soundness/analyze", {
        method: "POST",
        body: JSON.stringify({
          text,
          fileName: document?.fileName || "Pasted text",
          documentType,
          researchQuestion,
          libraryScope: scope,
          useAI,
          inputMode: document?.inputMode || "pasted",
          pageCount: document?.pageCount || null,
          sourceCharacterCount: document?.sourceCharacterCount || text.length,
          sourceWordCount: document?.sourceWordCount || countWords(text),
          sourceTruncated: Boolean(document?.truncated),
        }),
      });
      setAnalysis(result);
      setClaimFilter("all");
      setClaimSearch("");
      setClaimPage(0);
      setDiscoveryByClaim({});
      showToast?.(`${result.provider} completed the soundness review`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  };

  const clearDocument = () => {
    setDocument(null);
    setDraftText("");
    setAnalysis(null);
    setError("");
    setFocusedClaim(null);
    setDiscoveryByClaim({});
    setPreviewExpanded(false);
  };

  const showClaimResults = (filter) => {
    setClaimFilter(filter);
    setClaimSearch("");
    setClaimPage(0);
    requestAnimationFrame(() =>
      claimsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  const discoverResearch = async (claim, typeFilter = "all") => {
    setDiscoveryBusy(claim.id);
    try {
      const found = await request("/api/soundness/discover", {
        method: "POST",
        body: JSON.stringify({
          claim: claim.excerpt,
          researchQuestion,
          typeFilter,
          limit: 12,
        }),
      });
      setDiscoveryByClaim((current) => ({ ...current, [claim.id]: found }));
      showToast?.(`${found.results.length} research suggestions found`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDiscoveryBusy("");
    }
  };

  const addDiscoveredSource = async (claimId, item) => {
    setAddingResult(item.id);
    try {
      const targetProject = scope.startsWith("project:") ? Number(scope.slice(8)) : null;
      const saved = await request("/api/sources", {
        method: "POST",
        body: JSON.stringify({ ...item.importRecord, project: targetProject }),
      });
      setDiscoveryByClaim((current) => ({
        ...current,
        [claimId]: {
          ...current[claimId],
          results: current[claimId].results.map((result) =>
            result.id === item.id ? { ...result, inLibrarySourceId: saved.id } : result,
          ),
        },
      }));
      await onLibraryChanged?.();
      showToast?.("Source added to the ResearchFlow Library");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAddingResult("");
    }
  };

  const configureAI = async () => {
    setSavingAI(true);
    try {
      const saved = await request("/api/settings/openai", {
        method: "POST",
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      onSettingsChanged?.(saved);
      setApiKey("");
      setShowAISetup(false);
      setUseAI(true);
      showToast?.("OpenAI saved securely; AI-assisted review is enabled");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingAI(false);
    }
  };

  const reviewedText = document?.text || draftText;
  const focusContext = focusedClaim?.location
    ? {
        before: reviewedText.slice(
          Math.max(0, focusedClaim.location.characterStart - 900),
          focusedClaim.location.characterStart,
        ),
        match: reviewedText.slice(
          focusedClaim.location.characterStart,
          focusedClaim.location.characterEnd,
        ),
        after: reviewedText.slice(
          focusedClaim.location.characterEnd,
          Math.min(reviewedText.length, focusedClaim.location.characterEnd + 900),
        ),
      }
    : null;

  if (analysis) {
    const [verdictLabel, verdictTone] = VERDICTS[analysis.verdict] || VERDICTS.developing;
    const coverage = analysis.analysisCoverage || {};
    const pageCount = Math.max(1, Math.ceil(filteredClaims.length / CLAIMS_PER_PAGE));
    const safePage = Math.min(claimPage, pageCount - 1);
    const visibleClaims = filteredClaims.slice(
      safePage * CLAIMS_PER_PAGE,
      safePage * CLAIMS_PER_PAGE + CLAIMS_PER_PAGE,
    );
    return (
      <section className="soundness-page soundness-results-page">
        <header className="soundness-titlebar">
          <div>
            <span>SOUNDNESS REVIEW</span>
            <h1>{analysis.document.fileName}</h1>
            <p>
              {analysis.document.wordCount.toLocaleString()} words · {analysis.document.type} · {analysis.libraryCoverage.scope}
            </p>
          </div>
          <div className="soundness-title-actions">
            <button className="secondary" onClick={() => setAnalysis(null)}>
              <Icon name="SlidersHorizontal" /> Change review setup
            </button>
            <button className="primary" onClick={clearDocument}>
              <Icon name="FilePlus2" /> Review another document
            </button>
          </div>
        </header>

        <section className="soundness-hero-result">
          <div
            className={`soundness-score-ring ${verdictTone}`}
            style={{ "--score": `${analysis.overallScore * 3.6}deg` }}
          >
            <strong>{analysis.overallScore}</strong>
            <span>/100</span>
          </div>
          <div className="soundness-result-summary">
            <div><span className={`soundness-verdict ${verdictTone}`}>{verdictLabel}</span><small>{analysis.provider}{analysis.model ? ` · ${analysis.model}` : ""}</small></div>
            <h2>How sound is the document?</h2>
            <p>{analysis.summary}</p>
            {analysis.warning && <div className="soundness-warning"><Icon name="ShieldAlert" />{analysis.warning}</div>}
          </div>
          <div className="soundness-evidence-summary">
            <button onClick={() => showClaimResults("all")}><strong>{analysis.citationStats.substantiveClaims}</strong><small>claims checked</small><span>View results</span></button>
            <button className="red" onClick={() => showClaimResults("unsupported")}><strong>{analysis.citationStats.unsupportedClaims}</strong><small>unsupported</small><span>Show where</span></button>
            <button className="blue" onClick={() => showClaimResults("library-match")}><strong>{analysis.libraryCoverage.claimsWithCandidateEvidence}</strong><small>Library matches</small><span>Open matches</span></button>
          </div>
        </section>

        <section className={`soundness-coverage ${coverage.allAvailableTextReviewed ? "complete" : "limited"}`}>
          <Icon name={coverage.allAvailableTextReviewed ? "ScanText" : "TriangleAlert"} />
          <div>
            <b>{coverage.allAvailableTextReviewed ? "Entire available review text was scanned" : "The source exceeded the review-text safety limit"}</b>
            <span>
              {coverage.reviewedWords?.toLocaleString()} of {coverage.sourceWords?.toLocaleString()} words · {coverage.claimsReviewed?.toLocaleString()} substantive claims checked with no hidden claim-count cap.
              {analysis.provider === "OpenAI assisted review" && ` The AI contextual pass received ${coverage.aiDocumentCharacters?.toLocaleString()} characters and individually reassessed ${coverage.aiClaimsReviewed?.toLocaleString()} priority claims; all other claims retain the local cross-check.`}
            </span>
          </div>
          <button onClick={() => setFocusedClaim({ excerpt: "Reviewed document text", location: { characterStart: 0, characterEnd: Math.min(reviewedText.length, 1) } })}>View reviewed text</button>
        </section>

        <section className="soundness-dimension-grid">
          {analysis.dimensions.map((item) => (
            <article key={item.id}>
              <div><b>{item.label}</b><strong>{item.score}</strong></div>
              <div className="soundness-meter"><i style={{ width: `${item.score}%` }} /></div>
              <p>{item.finding}</p>
            </article>
          ))}
        </section>

        <section className="soundness-guidance-grid">
          <article>
            <h3><Icon name="BadgeCheck" /> What is working</h3>
            <ol>{analysis.strengths.map((item, index) => <li key={index}>{item}</li>)}</ol>
          </article>
          <article>
            <h3><Icon name="ListChecks" /> Priority revisions</h3>
            <ol>{analysis.priorities.map((item, index) => <li key={index}>{item}</li>)}</ol>
          </article>
          <article className="soundness-criteria-card">
            <h3><Icon name="LayoutList" /> Expected {analysis.document.type} elements</h3>
            <div>{analysis.criteria.map((criterion) => <span className={criterion.present ? "present" : "missing"} key={criterion.id}><Icon name={criterion.present ? "Check" : "Minus"} />{criterion.id}</span>)}</div>
          </article>
        </section>

        <section className="soundness-claims-section" ref={claimsRef}>
          <header>
            <div>
              <span>CLAIM-BY-CLAIM CHECK</span>
              <h2>Evidence, Library and external research cross-check</h2>
              <p>Every count opens the exact claim results. Library matches use saved evidence, abstracts or metadata; free external discovery uses Crossref and DataCite. Always verify the original passage.</p>
            </div>
            <div className="soundness-claim-filters">
              {FILTERS.map(([id, label]) => <button className={claimFilter === id ? "active" : ""} onClick={() => setClaimFilter(id)} key={id}>{label}</button>)}
            </div>
          </header>
          <div className="soundness-claim-toolbar">
            <label><Icon name="Search" /><input value={claimSearch} onChange={(event) => setClaimSearch(event.target.value)} placeholder="Search claim text, explanation or action…" /></label>
            <span>Showing {visibleClaims.length ? safePage * CLAIMS_PER_PAGE + 1 : 0}–{Math.min((safePage + 1) * CLAIMS_PER_PAGE, filteredClaims.length)} of {filteredClaims.length} matching claims</span>
          </div>
          <div className="soundness-external-note"><Icon name="Globe2" /><span><b>Need stronger evidence?</b> Use <em>Find journals &amp; theses</em> on any claim to search public Crossref and DataCite metadata. Google Scholar is not scraped because it has no supported public search API.</span></div>
          <div className="soundness-claim-list">
            {visibleClaims.map((claim) => {
              const [label, tone, icon] = CLAIM_STATUS[claim.status] || CLAIM_STATUS["needs-verification"];
              const originalIndex = analysis.claims.findIndex((item) => item.id === claim.id) + 1;
              const discovered = discoveryByClaim[claim.id];
              return (
                <article className={`soundness-claim ${tone}`} key={claim.id}>
                  <div className="soundness-claim-number">{originalIndex}</div>
                  <div className="soundness-claim-main">
                    <div className="soundness-claim-heading">
                      <span className={`soundness-claim-status ${tone}`}><Icon name={icon} />{label}</span>
                      <small>Paragraph {claim.location?.paragraph || "–"} · {claim.cited ? "Citation detected" : "No citation detected"}</small>
                    </div>
                    <blockquote>{claim.excerpt}</blockquote>
                    <p>{claim.explanation}</p>
                    <div className="soundness-claim-actions">
                      <button className="secondary" onClick={() => setFocusedClaim(claim)}><Icon name="LocateFixed" />View in reviewed text</button>
                      <button className="secondary" disabled={discoveryBusy === claim.id} onClick={() => discoverResearch(claim, discovered?.typeFilter || "all")}><Icon name={discoveryBusy === claim.id ? "LoaderCircle" : "Globe2"} className={discoveryBusy === claim.id ? "spin" : ""} />{discoveryBusy === claim.id ? "Searching…" : "Find journals & theses"}</button>
                    </div>
                    <div className="soundness-recommendation"><Icon name="Lightbulb" /><span><b>Recommended action</b>{claim.recommendation}</span></div>
                    {claim.sourceMatches.length > 0 && (
                      <div className="soundness-source-matches">
                        <b>Potential evidence in your Library</b>
                        {claim.sourceMatches.map((match) => (
                          <button key={match.sourceId} onClick={() => onOpenSource?.(sources.find((source) => Number(source.id) === Number(match.sourceId)))}>
                            <Icon name="BookMarked" />
                            <span><strong>{match.title}</strong><small>{[match.authors, match.year, match.basis].filter(Boolean).join(" · ")}</small></span>
                            <em>{match.score}% match</em>
                            <Icon name="ChevronRight" />
                          </button>
                        ))}
                      </div>
                    )}
                    {discovered && (
                      <div className="soundness-discovery-results">
                        <header>
                          <div><b>Research that may strengthen or challenge this claim</b><small>Search terms: {discovered.query}</small></div>
                          <select value={discovered.typeFilter} onChange={(event) => discoverResearch(claim, event.target.value)}><option value="all">All research</option><option value="articles">Journal articles</option><option value="theses">Theses / dissertations</option></select>
                        </header>
                        <div className="soundness-provider-status">{discovered.providers.map((provider) => <span className={provider.ok ? "ok" : "failed"} key={provider.id}><i />{provider.label}{provider.ok ? " connected" : " unavailable"}</span>)}</div>
                        {discovered.results.map((item) => (
                          <article key={item.id}>
                            <div className="soundness-discovery-icon"><Icon name={/thesis|dissertation/i.test(item.type) ? "GraduationCap" : "BookOpenText"} /></div>
                            <div>
                              <strong>{item.title}</strong>
                              <small>{[item.authors, item.year, item.type, item.publication].filter(Boolean).join(" · ")}</small>
                              <p>{item.abstract || item.relevance.reason}</p>
                              <span><b>{item.relevance.score}% topic match</b>{item.providers.join(" + ")}{item.doi ? ` · DOI ${item.doi}` : ""}</span>
                            </div>
                            <div className="soundness-discovery-actions">
                              {item.url && <a className="secondary" href={item.url} target="_blank" rel="noreferrer"><Icon name="ExternalLink" />Open</a>}
                              {item.inLibrarySourceId ? <button className="secondary" onClick={() => onOpenSource?.(sources.find((source) => Number(source.id) === Number(item.inLibrarySourceId)))}><Icon name="LibraryBig" />In Library</button> : <button className="primary" disabled={addingResult === item.id} onClick={() => addDiscoveredSource(claim.id, item)}><Icon name={addingResult === item.id ? "LoaderCircle" : "Plus"} className={addingResult === item.id ? "spin" : ""} />Add to Library</button>}
                            </div>
                          </article>
                        ))}
                        {!discovered.results.length && <div className="soundness-empty"><Icon name="SearchX" /><b>No matching public metadata records were found</b><span>Try a shorter claim or a broader research question.</span></div>}
                        <p className="soundness-discovery-guidance"><Icon name="ShieldCheck" />{discovered.guidance}</p>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
            {!visibleClaims.length && <div className="soundness-empty"><Icon name="SearchX" /><b>No claims match this filter</b></div>}
          </div>
          {pageCount > 1 && <footer className="soundness-pagination"><button disabled={safePage === 0} onClick={() => setClaimPage((page) => Math.max(0, page - 1))}><Icon name="ChevronLeft" />Previous</button><span>Page {safePage + 1} of {pageCount}</span><button disabled={safePage >= pageCount - 1} onClick={() => setClaimPage((page) => Math.min(pageCount - 1, page + 1))}>Next<Icon name="ChevronRight" /></button></footer>}
        </section>

        {focusedClaim && focusContext && (
          <div className="soundness-text-backdrop" role="dialog" aria-modal="true" onMouseDown={() => setFocusedClaim(null)}>
            <section className="soundness-text-viewer" onMouseDown={(event) => event.stopPropagation()}>
              <header><div><span>REVIEWED TEXT LOCATION</span><h2>{analysis.document.fileName}</h2><p>{focusedClaim.location.characterEnd > 1 ? `Claim ${analysis.claims.findIndex((item) => item.id === focusedClaim.id) + 1} · paragraph ${focusedClaim.location.paragraph}` : `Complete extracted review text · ${analysis.document.wordCount.toLocaleString()} words`}</p></div><button onClick={() => setFocusedClaim(null)}><Icon name="X" /></button></header>
              {focusedClaim.location.characterEnd > 1 ? <div className="soundness-text-context"><span>{focusContext.before}</span><mark>{focusContext.match}</mark><span>{focusContext.after}</span></div> : <div className="soundness-text-context soundness-full-text">{reviewedText}</div>}
              <footer><span><Icon name="Info" />This is the exact extracted text used by the review. The original file was not modified.</span><button className="primary" onClick={() => setFocusedClaim(null)}>Close</button></footer>
            </section>
          </div>
        )}
      </section>
    );
  }

  const previewText = document?.text || "";
  const shownPreview = previewExpanded ? previewText : previewText.slice(0, 6_000);
  return (
    <section className="soundness-page">
      <header className="soundness-titlebar">
        <div>
          <span>NEW · DOCUMENT REVIEW</span>
          <h1>Soundness Review</h1>
          <p>Check whether the argument is coherent, adequately evidenced and supported by sources already saved in ResearchFlow.</p>
        </div>
        <div className="soundness-privacy"><Icon name="ShieldCheck" /><span><b>Your file is not added to the Library</b><small>It is opened for this review only. ResearchFlow never rewrites it.</small></span></div>
      </header>

      {error && <div className="soundness-error"><Icon name="CircleAlert" />{error}<button onClick={() => setError("")}><Icon name="X" /></button></div>}

      <div className="soundness-setup-grid">
        <section className="soundness-document-panel">
          <div className="soundness-step"><span>1</span><div><b>Open the document</b><small>Proposal, essay, thesis, dissertation, report or article</small></div></div>
          {!document ? (
            <>
              <button
                className={`soundness-dropzone ${dragging ? "dragging" : ""}`}
                onClick={() => inputRef.current?.click()}
                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); extractFile(event.dataTransfer.files?.[0]); }}
                disabled={busy === "extract"}
              >
                <Icon name={busy === "extract" ? "LoaderCircle" : "FileSearch2"} className={busy === "extract" ? "spin" : ""} size={34} />
                <b>{busy === "extract" ? "Opening document…" : "Choose or drop a document"}</b>
                <span>PDF, DOCX, RTF, TXT or Markdown · up to 25 MB</span>
              </button>
              <input ref={inputRef} hidden type="file" accept=".pdf,.docx,.rtf,.txt,.md" onChange={(event) => extractFile(event.target.files?.[0])} />
              <div className="soundness-or"><span>or paste text</span></div>
              <textarea value={draftText} onChange={(event) => setDraftText(event.target.value)} placeholder="Paste the proposal, essay, thesis section or other academic text here…" rows="11" />
              <div className="soundness-paste-actions"><small>{countWords(draftText).toLocaleString()} words · only the pasted text will be reviewed</small><button className="secondary" onClick={usePastedText} disabled={countWords(draftText) < 80}><Icon name="ClipboardCheck" />Use pasted text</button></div>
            </>
          ) : (
            <div className="soundness-open-document">
              <div><Icon name="FileCheck2" size={27} /><span><b>{document.fileName}</b><small>{document.wordCount.toLocaleString()} words{document.pageCount ? ` · ${document.pageCount} pages` : ""}{document.truncated ? " · source text limit applied" : " · entire extracted text ready"}</small></span><button onClick={clearDocument}><Icon name="X" /></button></div>
              <div className="soundness-preview-scope"><Icon name="ScanText" /><span><b>{document.inputMode === "pasted" ? "Review scope: pasted text only" : document.truncated ? "Review scope: extracted text up to the 240,000-character safety limit" : "Review scope: the entire extracted document"}</b><small>The box below is only a preview. The scan uses all {document.wordCount.toLocaleString()} available words, not only the visible lines.</small></span><button className="secondary" onClick={() => setPreviewExpanded((value) => !value)}>{previewExpanded ? "Collapse preview" : "Show full extracted text"}</button></div>
              <pre className={previewExpanded ? "expanded" : ""}>{shownPreview}{!previewExpanded && previewText.length > 6_000 ? "…" : ""}</pre>
            </div>
          )}
        </section>

        <aside className="soundness-review-panel">
          <div className="soundness-step"><span>2</span><div><b>Set the review focus</b><small>The criteria change with the document type</small></div></div>
          <label>Document type<select value={documentType} onChange={(event) => setDocumentType(event.target.value)}>{TYPES.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
          <label>Research question, central claim or proposal aim <small>Optional, but improves the relevance check and external source suggestions</small><textarea rows="5" value={researchQuestion} onChange={(event) => setResearchQuestion(event.target.value)} placeholder="What are you trying to establish, explain or secure support for?" /></label>

          <div className="soundness-step soundness-library-step"><span>3</span><div><b>Choose Library evidence</b><small>ResearchFlow will cross-check detected claims</small></div></div>
          <label>Source scope<select value={scope} onChange={(event) => setScope(event.target.value)}><option value="all">All Library sources</option><option value="unfiled">Library only — no project</option>{projects.map((project) => <option value={`project:${project.id}`} key={project.id}>Project: {project.name}</option>)}</select></label>
          <div className="soundness-library-status"><Icon name="LibraryBig" /><span><b>{scopeSources.length.toLocaleString()} sources available</b><small>Abstracts, saved evidence and metadata will be considered. Full attached files are not silently treated as evidence.</small></span></div>
          {openAIConfigured ? (
            <label className="soundness-ai-choice">
              <input type="checkbox" checked={useAI} onChange={(event) => setUseAI(event.target.checked)} />
              <span><b>Use AI-assisted contextual review</b><small>Sends the complete available review text and shortlisted Library evidence to your configured OpenAI account with store disabled. Every detected claim is still retained in the local results.</small></span>
            </label>
          ) : (
            <div className="soundness-ai-setup">
              <Icon name="Sparkles" />
              <span><b>AI-assisted contextual review is not configured</b><small>The whole document can still be reviewed locally. Add your own OpenAI API key to enable the optional contextual pass; the free Crossref/DataCite research search does not require it.</small></span>
              <div className="soundness-ai-setup-actions"><button className="secondary" onClick={() => setShowAISetup((value) => !value)}><Icon name="KeyRound" />{showAISetup ? "Cancel" : "Configure AI here"}</button><button className="secondary" onClick={onOpenSettings}>Open Settings</button></div>
              {showAISetup && <div className="soundness-ai-inline-key"><input autoFocus type="password" autoComplete="off" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="OpenAI API key (sk-…)" /><button className="primary" disabled={savingAI || !apiKey.trim()} onClick={configureAI}><Icon name={savingAI ? "LoaderCircle" : "ShieldCheck"} className={savingAI ? "spin" : ""} />Save securely &amp; enable</button><small>The installed desktop app encrypts the key with Windows. It is not stored in the ResearchFlow database.</small></div>}
            </div>
          )}
          <button className="soundness-run primary" disabled={busy === "analyse" || countWords(document?.text || draftText) < 80} onClick={runReview}>
            <Icon name={busy === "analyse" ? "LoaderCircle" : "ScanSearch"} className={busy === "analyse" ? "spin" : ""} />
            {busy === "analyse" ? "Reviewing argument and evidence…" : document?.inputMode === "pasted" ? "Scan pasted text soundness" : "Scan document soundness"}
          </button>
          <p className="soundness-disclaimer"><Icon name="Info" />This is a critical-review aid, not a truth certificate or a substitute for reading the sources.</p>
        </aside>
      </div>
    </section>
  );
}
