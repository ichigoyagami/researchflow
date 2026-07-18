import React, { useMemo, useRef, useState } from "react";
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

export default function ImportReferences({ existing, onSave }) {
  const [step, setStep] = useState(1),
    [mode, setMode] = useState("file"),
    [text, setText] = useState(""),
    [file, setFile] = useState(null),
    [refs, setRefs] = useState([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [style, setStyle] = useState("Harvard"),
    [format, setFormat] = useState("csv"),
    [showVerificationDetails, setShowVerificationDetails] = useState(true);
  const input = useRef();
  const selected = refs.filter((r) => r.selected),
    verified = refs.filter((r) => r.status === "verified").length,
    review = refs.filter((r) =>
      ["review", "uncertain", "not-found"].includes(r.status),
    ).length;
  const duplicates = useMemo(
    () =>
      new Set(
        refs
          .filter((r) =>
            existing.some(
              (e) =>
                (r.doi && e.doi?.toLowerCase() === r.doi.toLowerCase()) ||
                (r.isbn && e.isbn === r.isbn),
            ),
          )
          .map((r) => r.id),
      ),
    [refs, existing],
  );
  const saveableCount = selected.filter((r) => !duplicates.has(r.id)).length;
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
      setStep(3);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  function edit(id, field, value) {
    const metadataEdit = field !== "selected";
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
            }
          : r,
      ),
    );
  }
  async function save() {
    const items = selected
      .filter((r) => !duplicates.has(r.id))
      .map((r, i) => {
        const tags = ["bibliography import"];
        if (r.status !== "verified") tags.push(`verification: ${r.status}`);
        if (!r.doi && !r.isbn && !r.pmid)
          tags.push("no persistent identifier");
        if (!r.authors) tags.push("missing author");
        if (!r.year) tags.push("missing year");
        if (!r.publication) tags.push("missing publication");
        return {
          id: Date.now() + i,
          title: r.title || r.original,
          authors: r.authors || "",
          creators: r.creators || [],
          year: r.year || "",
          type: r.type || "Other",
          publication: r.publication || "",
          status: r.status === "verified" ? "Inbox" : "Needs Review",
          progress: 0,
          tags,
          rating: 0,
          doi: r.doi || "",
          isbn: r.isbn || "",
          url: r.url || "",
          project: null,
          added: "Just now",
          complete: Number.isFinite(Number(r.confidence))
            ? Number(r.confidence)
            : 0,
          abstract: "",
          evidence: [],
          verificationNotes: r.verificationNotes || [],
          metadataSource: r.source || "",
          originalReference: r.original,
        };
      });
    if (!items.length) {
      setError("Select at least one new reference before saving.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await onSave(items);
      setStep(4);
    } catch (saveError) {
      setError(saveError.message || "The references could not be saved");
    } finally {
      setLoading(false);
    }
  }
  async function download() {
    setError("");
    try {
      const res = await fetch(`${API}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: selected, format, style }),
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
            Turn a Word or Excel bibliography into verified, bookmarked sources.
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
                Upload an existing document or paste references. Your original
                wording is always preserved.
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
                accept=".docx,.xlsx,.xls,.csv,.txt"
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
                  <h3>Drop your Word or Excel bibliography here</h3>
                  <p>
                    or click to browse · DOCX, XLSX, XLS, CSV or TXT · maximum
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
                <b>{duplicates.size}</b>Already in library
              </span>
            </div>
          </div>
          <section className="card results">
            <div className="results-head">
              <div>
                <h2>Review matches</h2>
                <p>
                  Nothing is corrected silently. Edit any field or remove
                  uncertain entries.
                </p>
              </div>
              <div>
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
                  onClick={save}
                  disabled={!saveableCount || loading}
                >
                  {loading ? <LoaderCircle className="spin" /> : <BookmarkPlus />}
                  Save {saveableCount} sources
                </button>
              </div>
            </div>
            {refs.map((r, i) => {
              const meta = statusMeta[r.status] || statusMeta.unverified,
                S = meta[2],
                dup = duplicates.has(r.id);
              return (
                <article
                  className={"match-row " + (dup ? "duplicate" : "")}
                  key={r.id}
                >
                  <div className="match-check">
                    <input
                      type="checkbox"
                      disabled={dup}
                      checked={r.selected && !dup}
                      onChange={(e) => edit(r.id, "selected", e.target.checked)}
                    />
                    <b>{i + 1}</b>
                  </div>
                  <div className="original-ref">
                    <span>ORIGINAL REFERENCE</span>
                    <p>{r.original}</p>
                    {dup && <Badge tone="amber">Already in your library</Badge>}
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
                            A reference with the same DOI or ISBN already exists
                            in your library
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
                <option>Harvard</option>
                <option>APA 7th</option>
                <option>MLA 9th</option>
                <option>IEEE</option>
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
    </div>
  );
}
