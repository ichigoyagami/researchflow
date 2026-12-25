import React, { useMemo, useRef, useState } from "react";
import { normalizeDoi } from "../shared/doi.js";
import {
  CITATION_STYLE_OPTIONS,
  DEFAULT_CITATION_STYLE,
} from "../shared/citations.js";
import {
  FileText,
  FileSpreadsheet,
  ClipboardPaste,
  UploadCloud,
  ShieldCheck,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ExternalLink,
  Download,
  BookmarkPlus,
  ChevronRight,
  ChevronLeft,
  LoaderCircle,
  FileInput,
  Link2,
  Check,
  Trash2,
  Info,
  ToggleLeft,
  ToggleRight,
  Library,
  FolderOpen,
  FolderPlus,
} from "lucide-react";

const API = "/api/references";
const sample = `Shneiderman, B. (2022). Human-centered AI. Oxford University Press. https://doi.org/10.1093/oso/9780192845290.001.0001

Schön, D. A. (1983). The Reflective Practitioner: How Professionals Think in Action. Basic Books. ISBN 9780465068784

Eaton, S. E. (2023). Generative Artificial Intelligence: Academic Integrity and Postplagiarism. https://doi.org/10.11575/PRISM/40596`;
const Badge = ({ children, tone = "" }) => (
  <span className={"badge " + tone}>{children}</span>
);
const statusMeta = {
  verified: ["Verified", "green", CheckCircle2],
  review: ["Review needed", "amber", AlertTriangle],
  uncertain: ["Uncertain", "amber", AlertTriangle],
  "not-found": ["No match", "red", XCircle],
  unverified: ["Not checked", "", Search],
};
const normalizeIsbn = (value) =>
  String(value || "")
    .replace(/[^0-9x]/gi, "")
    .toUpperCase();
const normalizeIdentityText = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const duplicateKeys = (source) => {
  const title = normalizeIdentityText(source?.title);
  const authors = normalizeIdentityText(source?.authors);
  const year = String(source?.year || "").trim().toLowerCase();
  return [
    source?.globalId && `global:${String(source.globalId).trim().toLowerCase()}`,
    normalizeDoi(source?.doi) && `doi:${normalizeDoi(source.doi)}`,
    normalizeIsbn(source?.isbn) && `isbn:${normalizeIsbn(source.isbn)}`,
    normalizeIdentityText(source?.citationKey) &&
      `key:${normalizeIdentityText(source.citationKey)}`,
    title.length >= 8 && `metadata:${title}|${authors}|${year}`,
  ].filter(Boolean);
};

export default function ImportReferences({
  existing,
  onSave,
  onCreateProject,
  projects = [],
  defaultProjectId = null,
}) {
  const [step, setStep] = useState(1),
    [mode, setMode] = useState("file"),
    [text, setText] = useState(""),
    [file, setFile] = useState(null),
    [refs, setRefs] = useState([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [style, setStyle] = useState(DEFAULT_CITATION_STYLE),
    [format, setFormat] = useState("csv"),
    [targetProject, setTargetProject] = useState(
      defaultProjectId ? String(defaultProjectId) : "",
    ),
    [destinationMode, setDestinationMode] = useState(
      defaultProjectId ? "existing" : "library",
    ),
    [destinationConfirmed, setDestinationConfirmed] = useState(false),
    [destinationOpen, setDestinationOpen] = useState(false),
    [destinationDraftMode, setDestinationDraftMode] = useState(
      defaultProjectId ? "existing" : "library",
    ),
    [destinationDraftProject, setDestinationDraftProject] = useState(
      defaultProjectId ? String(defaultProjectId) : "",
    ),
    [newProjectName, setNewProjectName] = useState(""),
    [newProjectDescription, setNewProjectDescription] = useState(""),
    [pendingSave, setPendingSave] = useState(null),
    [creatingProject, setCreatingProject] = useState(false),
    [parsedFormat, setParsedFormat] = useState(""),
    [preserveCollections, setPreserveCollections] = useState(true),
    [saveReport, setSaveReport] = useState(null),
    [showVerificationDetails, setShowVerificationDetails] = useState(true);
  const input = useRef();
  const selected = refs.filter((r) => r.selected),
    verified = refs.filter((r) => r.status === "verified").length,
    review = refs.filter((r) =>
      ["review", "uncertain", "not-found"].includes(r.status),
    ).length;
  const existingDuplicates = useMemo(
    () => {
      const byKey = new Map();
      existing.forEach((source) =>
        duplicateKeys(source).forEach((key) => {
          if (!byKey.has(key)) byKey.set(key, source);
        }),
      );
      return new Map(
        refs
          .map((reference) => [
            reference.id,
            duplicateKeys(reference).map((key) => byKey.get(key)).find(Boolean),
          ])
          .filter(([, source]) => source),
      );
    },
    [refs, existing],
  );
  const isSubmitted = (r) => ["added", "duplicate"].includes(r.importStatus);
  const isSaveable = (r) => !existingDuplicates.has(r.id) && !isSubmitted(r);
  const saveableCount = selected.filter(isSaveable).length;
  const verifiedSaveableCount = selected.filter(
    (r) => isSaveable(r) && r.status === "verified",
  ).length;
  const selectedProject = projects.find(
    (project) => String(project.id) === String(targetProject),
  );
  const destinationLabel = !destinationConfirmed
    ? "Choose before saving"
    : destinationMode === "library"
      ? "Library only"
      : destinationMode === "new"
        ? `New project: ${selectedProject?.name || "Created project"}`
        : `Existing project: ${selectedProject?.name || "Choose a project"}`;
  async function parse() {
    setLoading(true);
    setError("");
    try {
      const body = new FormData();
      if (mode === "file" && file) body.append("file", file);
      else body.append("text", text);
      const res = await fetch(`${API}/parse`, { method: "POST", body });
      if (!res.ok)
        throw new Error(
          (await res.json()).error || "Could not read the bibliography",
        );
      const data = await res.json();
      if (!data.count)
        throw new Error(
          "No references were found. Try placing each reference on a separate line.",
        );
      setRefs(data.references);
      setParsedFormat(data.format || "");
      setSaveReport(null);
      setStep(2);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  async function verify() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ references: refs }),
      });
      if (!res.ok) throw new Error("The verification service is unavailable");
      const data = await res.json();
      setRefs(data.results);
      setSaveReport(null);
      setStep(3);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  function edit(id, field, value) {
    const metadataEdit = field !== "selected";
    if (metadataEdit) setSaveReport(null);
    setRefs(
      refs.map((r) =>
        r.id === id
          ? {
              ...r,
              [field]: value,
              ...(field === "authors" ? { creators: [] } : {}),
              status:
                metadataEdit && r.status === "verified" ? "review" : r.status,
              verificationNotes: metadataEdit
                ? [
                    {
                      code: "manual-edit",
                      label:
                        "Metadata was edited manually; review it before saving",
                      tone: "amber",
                    },
                    ...(r.verificationNotes || []).filter(
                      (note) => note.code !== "manual-edit",
                    ),
                  ]
                : r.verificationNotes,
              ...(metadataEdit
                ? {
                    importStatus: undefined,
                    importMessage: undefined,
                    existingSource: undefined,
                    librarySourceId: undefined,
                  }
                : {}),
            }
          : r,
      ),
    );
  }
  function selectReferences(mode) {
    setRefs((current) =>
      current.map((reference) => ({
        ...reference,
        selected:
          mode === "none"
            ? false
            : isSaveable(reference) &&
              (mode === "all" || reference.status === "verified"),
      })),
    );
  }
  function openDestination(scope = null, onlyId = null) {
    setPendingSave(scope ? { scope, onlyId } : null);
    setDestinationDraftMode(destinationMode);
    setDestinationDraftProject(targetProject);
    setDestinationOpen(true);
    setError("");
  }
  async function confirmDestination() {
    let resolved = {
      mode: destinationDraftMode,
      projectId: destinationDraftProject,
    };
    if (resolved.mode === "existing" && !resolved.projectId) {
      setError("Choose an existing project, or select Library only.");
      return;
    }
    if (resolved.mode === "new") {
      if (!newProjectName.trim()) {
        setError("Enter a name for the new project.");
        return;
      }
      if (typeof onCreateProject !== "function") {
        setError("A new project could not be created from this import.");
        return;
      }
      setCreatingProject(true);
      try {
        const project = await onCreateProject({
          name: newProjectName.trim(),
          description: newProjectDescription.trim(),
          icon: "◇",
          color: "#6558d9",
          progress: 0,
          due: "",
        });
        resolved = { mode: "new", projectId: String(project.id) };
        setNewProjectName("");
        setNewProjectDescription("");
      } catch (projectError) {
        setError(projectError.message || "The new project could not be created.");
        return;
      } finally {
        setCreatingProject(false);
      }
    }
    setDestinationMode(resolved.mode);
    setTargetProject(
      resolved.mode === "library" ? "" : String(resolved.projectId || ""),
    );
    setDestinationConfirmed(true);
    setDestinationOpen(false);
    setError("");
    const queued = pendingSave;
    setPendingSave(null);
    if (queued) await save(queued.scope, queued.onlyId, resolved);
  }
  async function save(
    scope = "verified",
    onlyId = null,
    destinationOverride = null,
  ) {
    if (!destinationConfirmed && !destinationOverride) {
      openDestination(scope, onlyId);
      return;
    }
    const destination = destinationOverride || {
      mode: destinationMode,
      projectId: targetProject,
    };
    const candidates =
      onlyId === null ? selected : refs.filter((reference) => reference.id === onlyId);
    const items = candidates
      .filter(
        (r) =>
          isSaveable(r) &&
          (onlyId === null || r.id === onlyId) &&
          (scope === "all" || r.status === "verified"),
      )
      .map((r) => {
        const tags = [
          "bibliography import",
          ...(Array.isArray(r.tags) ? r.tags : []),
        ];
        if (r.status !== "verified") tags.push(`verification: ${r.status}`);
        if (!r.doi && !r.isbn && !r.pmid)
          tags.push("no persistent identifier");
        if (!r.authors) tags.push("missing author");
        if (!r.year) tags.push("missing year");
        if (!r.publication) tags.push("missing publication");
        return {
          importId: r.id,
          title: r.title || r.original,
          authors: r.authors || "",
          creators: r.creators || [],
          year: r.year || "",
          date: r.date || "",
          type: r.type || "Other",
          publication: r.publication || "",
          publisher: r.publisher || "",
          volume: r.volume || "",
          issue: r.issue || "",
          pages: r.pages || "",
          edition: r.edition || "",
          language: r.language || "",
          accessed: r.accessed || "",
          shortTitle: r.shortTitle || "",
          issn: r.issn || "",
          place: r.place || "",
          articleNumber: r.articleNumber || "",
          citationKey: r.citationKey || "",
          globalId: r.globalId || "",
          status: r.status === "verified" ? "Inbox" : "Needs Review",
          progress: 0,
          tags,
          rating: 0,
          doi: r.doi || "",
          isbn: r.isbn || "",
          url: r.url || "",
          project:
            destination.mode === "library" || !destination.projectId
              ? null
              : Number(destination.projectId),
          added: "Just now",
          complete: Number.isFinite(Number(r.confidence))
            ? Number(r.confidence)
            : 0,
          abstract: r.abstract || "",
          evidence: [],
          verificationNotes: r.verificationNotes || [],
          metadataSource: r.source || "",
          originalReference: r.original,
          rdfCollections: r.rdfCollections || [],
        };
      });
    if (!items.length) {
      setError(
        scope === "verified"
          ? "Select at least one verified reference, or use Add all selected."
          : "Select at least one new reference before saving.",
      );
      return;
    }
    setLoading(true);
    setError("");
    try {
      const outcome = await onSave(items, {
        preserveCollections:
          parsedFormat === "zotero-rdf" && preserveCollections,
        destinationMode: destination.mode,
      });
      const results = Array.isArray(outcome?.results) ? outcome.results : [];
      const byId = new Map(
        results.map((result) => [String(result.clientId), result]),
      );
      setRefs((current) =>
        current.map((reference) => {
          const result = byId.get(String(reference.id));
          if (!result) return reference;
          return {
            ...reference,
            selected: result.status === "failed" ? reference.selected : false,
            importStatus: result.status,
            importMessage: result.message,
            existingSource: result.existing || null,
            librarySourceId: result.source?.id || null,
          };
        }),
      );
      setSaveReport(outcome);
    } catch (saveError) {
      setError(saveError.message || "The references could not be saved");
    } finally {
      setLoading(false);
    }
  }
  async function download() {
    setError("");
    try {
      const exportItems = refs.some((reference) => reference.importStatus)
        ? refs.filter((reference) => reference.importStatus === "added")
        : selected;
      const res = await fetch(`${API}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: exportItems, format, style }),
      });
      if (!res.ok) throw new Error("The reference export could not be created");
      const blob = await res.blob(),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = `researchflow-references.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (exportError) {
      setError(exportError.message);
    }
  }
  return (
    <div className="import-workspace">
      <div className="page-title">
        <div>
          <h1>Import References</h1>
          <p>
            Import Word, Excel, text, or Zotero RDF references into your library.
          </p>
        </div>
        <Badge tone="green">
          <ShieldCheck size={13} /> No invented citations
        </Badge>
      </div>
      <div className="import-steps">
        {[
          ["1", "Upload"],
          ["2", "Extract"],
          ["3", "Verify & review"],
          ["4", "Save & export"],
        ].map(([n, label], i) => (
          <React.Fragment key={n}>
            <div className={step >= +n ? "active" : ""}>
              <i>{step > +n ? <Check size={13} /> : n}</i>
              <span>{label}</span>
            </div>
            {i < 3 && <ChevronRight />}
          </React.Fragment>
        ))}
      </div>
      {error && (
        <div className="import-error">
          <AlertTriangle />
          <span>{error}</span>
          <button onClick={() => setError("")}>
            <XCircle />
          </button>
        </div>
      )}
      {step === 1 && (
        <section className="card import-card">
          <div className="import-intro">
            <div>
              <FileInput />
              <h2>Bring in your bibliography</h2>
              <p>
                Upload an existing bibliography or Zotero RDF export. Structured
                creators, tags, and collection names are preserved.
              </p>
            </div>
            <div className="privacy-note">
              <ShieldCheck />
              <span>
                <b>Private by design</b>Files are processed for this import and
                are not used to train AI.
              </span>
            </div>
          </div>
          <div className="mode-tabs">
            <button
              className={mode === "file" ? "active" : ""}
              onClick={() => setMode("file")}
            >
              <UploadCloud /> Upload a file
            </button>
            <button
              className={mode === "paste" ? "active" : ""}
              onClick={() => setMode("paste")}
            >
              <ClipboardPaste /> Paste references
            </button>
          </div>
          {mode === "file" ? (
            <div
              className={"import-drop " + (file ? "has-file" : "")}
              onClick={() => input.current.click()}
            >
              <input
                ref={input}
                hidden
                type="file"
                accept=".docx,.xlsx,.xls,.csv,.txt,.rdf"
                onChange={(e) => setFile(e.target.files[0])}
              />
              {file ? (
                <>
                  <CheckCircle2 />
                  <h3>{file.name}</h3>
                  <p>{(file.size / 1024).toFixed(1)} KB · Ready to extract</p>
                  <button className="secondary">Choose another file</button>
                </>
              ) : (
                <>
                  <UploadCloud />
                  <h3>Drop a bibliography or Zotero RDF file here</h3>
                  <p>
                    or click to browse · RDF, DOCX, XLSX, XLS, CSV or TXT · maximum
                    15 MB
                  </p>
                  <div className="file-types">
                    <span>
                      <FileText /> Word
                    </span>
                    <span>
                      <FileSpreadsheet /> Excel
                    </span>
                    <span>
                      <FileText /> CSV
                    </span>
                    <span>
                      <FileInput /> Zotero RDF
                    </span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="paste-box">
              <label>Paste one reference per line or paragraph</label>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={sample}
              />
              <button onClick={() => setText(sample)}>
                Use sample references
              </button>
            </div>
          )}
          <div className="import-actions">
            <span>
              <Link2 /> DOI, ISBN, PMID and web links are detected automatically
            </span>
            <button
              className="primary"
              disabled={
                loading ||
                (!file && mode === "file") ||
                (!text.trim() && mode === "paste")
              }
              onClick={parse}
            >
              {loading ? <LoaderCircle className="spin" /> : <FileInput />}{" "}
              Extract references
            </button>
          </div>
        </section>
      )}
      {step === 2 && (
        <section className="card import-card">
          <div className="review-head">
            <div>
              <Badge tone="green">{refs.length} FOUND</Badge>
              <h2>We separated your references</h2>
              <p>
                Check the boundaries before matching them with academic records.
              </p>
            </div>
            <button className="secondary" onClick={() => setStep(1)}>
              <ChevronLeft /> Back
            </button>
          </div>
          {parsedFormat === "zotero-rdf" && (
            <label className="rdf-collection-choice">
              <input
                type="checkbox"
                checked={preserveCollections}
                onChange={(event) => setPreserveCollections(event.target.checked)}
              />
              <span>
                <b>Preserve Zotero collections</b>
                Keep all collection names as searchable source tags. Your import
                destination will decide whether the references remain unfiled or
                are added to a project.
              </span>
            </label>
          )}
          <div className="extracted-list">
            {refs.map((r, i) => (
              <div key={r.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={r.selected}
                    onChange={(e) => edit(r.id, "selected", e.target.checked)}
                  />
                  <b>{i + 1}</b>
                </label>
                <textarea
                  value={r.original}
                  onChange={(e) => edit(r.id, "original", e.target.value)}
                />
                <div>
                  {r.doi && <Badge tone="violet">DOI {r.doi}</Badge>}
                  {r.isbn && <Badge>ISBN {r.isbn}</Badge>}
                  {r.pmid && <Badge>PMID {r.pmid}</Badge>}
                  {r.url && !r.doi && <Badge>URL found</Badge>}
                  <button
                    onClick={() => setRefs(refs.filter((x) => x.id !== r.id))}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="import-actions">
            <span>
              {selected.length} of {refs.length} selected
            </span>
            <button
              className="primary"
              onClick={verify}
              disabled={loading || !selected.length}
            >
              {loading ? <LoaderCircle className="spin" /> : <Search />} Verify
              selected references
            </button>
          </div>
        </section>
      )}
      {step === 3 && (
        <>
          <div className="verify-summary">
            <div className="card">
              <CheckCircle2 />
              <span>
                <b>{verified}</b>Verified matches
              </span>
            </div>
            <div className="card">
              <AlertTriangle />
              <span>
                <b>{review}</b>Need your review
              </span>
            </div>
            <div className="card">
              <BookmarkPlus />
              <span>
                <b>{saveableCount}</b>Ready to bookmark
              </span>
            </div>
            <div className="card">
              <FileInput />
              <span>
                <b>{existingDuplicates.size}</b>Already saved / in Trash
              </span>
            </div>
          </div>
          {saveReport && (
            <div className="card import-save-report" role="status">
              <div>
                <CheckCircle2 />
                <span>
                  <b>{saveReport.summary?.added || 0}</b> added
                </span>
              </div>
              <div>
                <AlertTriangle />
                <span>
                  <b>{saveReport.summary?.duplicates || 0}</b> duplicates
                  {saveReport.summary?.trashedDuplicates > 0 && (
                    <small>{saveReport.summary.trashedDuplicates} found in Trash</small>
                  )}
                </span>
              </div>
              <div>
                <XCircle />
                <span>
                  <b>{saveReport.summary?.failed || 0}</b> failed
                </span>
              </div>
              <p>
                Every reference has its own result below. Duplicate or failed
                records did not stop the other references from being added.
              </p>
              {saveReport.summary?.added > 0 && (
                <button className="secondary" onClick={() => setStep(4)}>
                  Finish import <ChevronRight />
                </button>
              )}
            </div>
          )}
          <section className="card results">
            <div className="results-head">
              <div>
                <h2>Review matches</h2>
                <p>
                  Nothing is corrected silently. Edit any field or remove
                  uncertain entries.
                </p>
                <div className="import-destination-summary">
                  <span>Import destination</span>
                  <b>{destinationLabel}</b>
                  <button
                    className="secondary"
                    onClick={() => openDestination()}
                  >
                    {destinationConfirmed ? "Change destination" : "Choose destination"}
                  </button>
                </div>
              </div>
              <div>
                <div className="selection-actions" aria-label="Bulk selection">
                  <button
                    className="secondary"
                    onClick={() => selectReferences("all")}
                  >
                    Select all
                  </button>
                  <button
                    className="secondary"
                    onClick={() => selectReferences("verified")}
                  >
                    Select verified
                  </button>
                  <button
                    className="secondary"
                    onClick={() => selectReferences("none")}
                  >
                    Select none
                  </button>
                </div>
                <button
                  className={`secondary verification-toggle ${showVerificationDetails ? "active" : ""}`}
                  onClick={() =>
                    setShowVerificationDetails((visible) => !visible)
                  }
                  aria-pressed={showVerificationDetails}
                  title="Show or hide verification explanations"
                >
                  {showVerificationDetails ? <ToggleRight /> : <ToggleLeft />}
                  Reasons {showVerificationDetails ? "on" : "off"}
                </button>
                <button className="secondary" onClick={() => setStep(2)}>
                  <ChevronLeft /> Edit extraction
                </button>
                <button
                  className="primary"
                  onClick={() => save("verified")}
                  disabled={!verifiedSaveableCount || loading}
                >
                  {loading ? <LoaderCircle className="spin" /> : <BookmarkPlus />}
                  Add verified ({verifiedSaveableCount})
                </button>
                <button
                  className="secondary add-all-selected"
                  onClick={() => save("all")}
                  disabled={!saveableCount || loading}
                >
                  <BookmarkPlus /> Add all selected ({saveableCount})
                </button>
              </div>
            </div>
            {refs.map((r, i) => {
              const meta = statusMeta[r.status] || statusMeta.unverified,
                S = meta[2],
                existingDuplicate = existingDuplicates.get(r.id),
                dup = Boolean(existingDuplicate) || r.importStatus === "duplicate",
                submitted = isSubmitted(r),
                importTone =
                  r.importStatus === "added"
                    ? "green"
                    : r.importStatus === "failed"
                      ? "red"
                      : "amber";
              return (
                <article
                  className={
                    "match-row " +
                    (dup ? "duplicate " : "") +
                    (r.importStatus ? `import-${r.importStatus}` : "")
                  }
                  key={r.id}
                >
                  <div className="match-check">
                    <input
                      type="checkbox"
                      disabled={Boolean(existingDuplicate) || submitted}
                      checked={r.selected && !existingDuplicate && !submitted}
                      onChange={(e) => edit(r.id, "selected", e.target.checked)}
                    />
                    <b>{i + 1}</b>
                  </div>
                  <div className="original-ref">
                    <span>ORIGINAL REFERENCE</span>
                    <p>{r.original}</p>
                    {existingDuplicate && (
                      <Badge tone="amber">
                        {existingDuplicate.deleted_at
                          ? "Matching source is in Trash"
                          : "Already in your library"}
                      </Badge>
                    )}
                    {r.importStatus && (
                      <div className={`import-item-result ${importTone}`}>
                        {r.importStatus === "added" ? (
                          <CheckCircle2 />
                        ) : r.importStatus === "failed" ? (
                          <XCircle />
                        ) : (
                          <AlertTriangle />
                        )}
                        <span>
                          <b>
                            {r.importStatus === "added"
                              ? "Added to library"
                              : r.importStatus === "duplicate"
                                ? "Not added — duplicate"
                                : "Could not add"}
                          </b>
                          {r.importMessage}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="match-arrow">
                    <ChevronRight />
                  </div>
                  <div className="matched-ref">
                    <div>
                      <Badge tone={meta[1]}>
                        <S />
                        {meta[0]} {r.confidence ? `· ${r.confidence}%` : ""}
                      </Badge>
                      {r.source && <small>via {r.source}</small>}
                    </div>
                    {showVerificationDetails && (
                      <div className="verification-notes">
                        <b>
                          <Info /> Verification information
                        </b>
                        {dup && (
                          <span className="verification-note amber">
                            {r.importMessage ||
                              `A matching reference already exists ${
                                existingDuplicate?.deleted_at
                                  ? "in Trash"
                                  : "in your library"
                              }${
                                existingDuplicate?.title
                                  ? ` as “${existingDuplicate.title}”`
                                  : ""
                              }. It will not be imported again.`}
                          </span>
                        )}
                        {(r.verificationNotes || []).map((note) => (
                          <span
                            className={`verification-note ${note.tone || "amber"}`}
                            key={note.code}
                          >
                            {note.label}
                          </span>
                        ))}
                        {!dup && !(r.verificationNotes || []).length && (
                          <span className="verification-note amber">
                            No verification explanation was returned; review the
                            record before saving
                          </span>
                        )}
                      </div>
                    )}
                    <label>
                      Title
                      <input
                        value={r.title || ""}
                        onChange={(e) => edit(r.id, "title", e.target.value)}
                        placeholder="No verified title found"
                      />
                    </label>
                    <div className="field-pair">
                      <label>
                        Authors
                        <input
                          value={r.authors || ""}
                          onChange={(e) =>
                            edit(r.id, "authors", e.target.value)
                          }
                          placeholder="No verified authors found"
                        />
                      </label>
                      <label>
                        Year
                        <input
                          value={r.year || ""}
                          onChange={(e) => edit(r.id, "year", e.target.value)}
                          placeholder="No year"
                        />
                      </label>
                    </div>
                    <label>
                      Publication
                      <input
                        value={r.publication || ""}
                        onChange={(e) =>
                          edit(r.id, "publication", e.target.value)
                        }
                        placeholder="No verified journal or publisher found"
                      />
                    </label>
                    <div className="identifier-line">
                      <span>
                        {r.doi
                          ? `DOI: ${r.doi}`
                          : r.isbn
                            ? `ISBN: ${r.isbn}`
                            : "No persistent identifier verified"}
                      </span>
                      {r.url && (
                        <a href={r.url} target="_blank" rel="noreferrer">
                          <ExternalLink /> Open record
                        </a>
                      )}
                    </div>
                    <button
                      className="secondary import-one-button"
                      disabled={Boolean(existingDuplicate) || submitted || loading}
                      onClick={() => save("all", r.id)}
                    >
                      <BookmarkPlus />
                      {r.importStatus === "failed"
                        ? "Try adding this source again"
                        : "Add this source"}
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        </>
      )}
      {step === 4 && (
        <section className="card import-complete">
          <CheckCircle2 />
          <h2>References saved to your library</h2>
          <p>
            Your approved records are now bookmarked. Items requiring attention
            are clearly marked “Needs Review”.
          </p>
          <div>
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
            <label>
              Export format
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                <option value="csv">Excel-compatible CSV</option>
                <option value="bibtex">BibTeX</option>
                <option value="ris">RIS</option>
                <option value="rdf">Zotero RDF</option>
                <option value="txt">Formatted bibliography</option>
              </select>
            </label>
          </div>
          <button className="primary" onClick={download}>
            <Download /> Download corrected references
          </button>
          <button
            className="secondary"
            onClick={() => {
              setStep(1);
              setRefs([]);
              setFile(null);
              setText("");
            }}
          >
            Import another bibliography
          </button>
        </section>
      )}
      {destinationOpen && (
        <div
          className="import-destination-backdrop"
          onMouseDown={() => {
            if (!creatingProject) {
              setDestinationOpen(false);
              setPendingSave(null);
            }
          }}
        >
          <section
            className="import-destination-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-destination-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span>Before references are saved</span>
                <h2 id="import-destination-title">Where should this import go?</h2>
                <p>
                  This choice applies to the current bulk import and to sources
                  added one by one.
                </p>
              </div>
              <button
                className="secondary"
                onClick={() => {
                  setDestinationOpen(false);
                  setPendingSave(null);
                }}
                disabled={creatingProject}
              >
                Cancel
              </button>
            </header>
            <div className="import-destination-options">
              <button
                className={destinationDraftMode === "library" ? "active" : ""}
                onClick={() => setDestinationDraftMode("library")}
              >
                <Library />
                <span>
                  <b>Import to Library only</b>
                  <small>Keep the references unfiled so they can be organised later.</small>
                </span>
                {destinationDraftMode === "library" && <CheckCircle2 />}
              </button>
              <button
                className={destinationDraftMode === "existing" ? "active" : ""}
                onClick={() => setDestinationDraftMode("existing")}
              >
                <FolderOpen />
                <span>
                  <b>Add to an existing project</b>
                  <small>File every newly added reference into one saved project.</small>
                </span>
                {destinationDraftMode === "existing" && <CheckCircle2 />}
              </button>
              <button
                className={destinationDraftMode === "new" ? "active" : ""}
                onClick={() => setDestinationDraftMode("new")}
              >
                <FolderPlus />
                <span>
                  <b>Create a new project</b>
                  <small>Create it now and continue the import without leaving this page.</small>
                </span>
                {destinationDraftMode === "new" && <CheckCircle2 />}
              </button>
            </div>
            {destinationDraftMode === "library" && (
              <div className="import-destination-detail">
                <Library />
                <span>
                  <b>Library only</b>
                  <small>
                    Zotero collection names are retained as tags, but no project is
                    created automatically.
                  </small>
                </span>
              </div>
            )}
            {destinationDraftMode === "existing" && (
              <label className="import-destination-field">
                Existing project
                <select
                  value={destinationDraftProject}
                  onChange={(event) =>
                    setDestinationDraftProject(event.target.value)
                  }
                  autoFocus
                >
                  <option value="">Choose a project…</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
                {!projects.length && (
                  <small>
                    No projects exist yet. Choose Create a new project instead.
                  </small>
                )}
              </label>
            )}
            {destinationDraftMode === "new" && (
              <div className="import-new-project-fields">
                <label>
                  Project name
                  <input
                    value={newProjectName}
                    onChange={(event) => setNewProjectName(event.target.value)}
                    placeholder="e.g. Literature review"
                    autoFocus
                  />
                </label>
                <label>
                  Description <small>Optional</small>
                  <textarea
                    value={newProjectDescription}
                    onChange={(event) =>
                      setNewProjectDescription(event.target.value)
                    }
                    placeholder="What is this project investigating?"
                  />
                </label>
              </div>
            )}
            <footer>
              <span>
                You can move or add imported references to another project later.
              </span>
              <button
                className="primary"
                onClick={confirmDestination}
                disabled={
                  creatingProject ||
                  (destinationDraftMode === "existing" &&
                    !destinationDraftProject) ||
                  (destinationDraftMode === "new" && !newProjectName.trim())
                }
              >
                {creatingProject ? (
                  <LoaderCircle className="spin" />
                ) : destinationDraftMode === "new" ? (
                  <FolderPlus />
                ) : (
                  <Check />
                )}
                {pendingSave
                  ? destinationDraftMode === "new"
                    ? "Create project and import"
                    : "Continue import"
                  : destinationDraftMode === "new"
                    ? "Create and use project"
                    : "Use this destination"}
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
