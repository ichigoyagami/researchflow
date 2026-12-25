const URL_RE = /https?:\/\/[^\s<>"]+/i;
const ISBN_RE = /(?:ISBN(?:-1[03])?:?\s*)?(97[89][\s-]?)?\d[\d\s-]{8,15}[\dX]/i;
const PMID_RE = /\bPMID\s*:?\s*(\d{6,9})\b/i;
import {
  bibliographyEntries,
  creatorsToStorage,
  DEFAULT_CITATION_STYLE,
  formatCitation,
  formatReference,
  normalizeCreators,
  parseCreators,
  primaryCreatorFamily,
} from "../shared/citations.js";
import { extractDoi, normalizeDoi } from "../shared/doi.js";

export {
  bibliographyEntries,
  creatorsToStorage,
  DEFAULT_CITATION_STYLE,
  formatCitation,
  formatReference,
  normalizeCreators,
  parseCreators,
  primaryCreatorFamily,
};

export function cleanReference(value = "") {
  return String(value)
    .replace(/^\s*(?:\[?\d+\]?|\d+[.)])\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function splitReferences(text = "") {
  const clean = String(text).replace(/\r/g, "").trim();
  if (!clean) return [];
  let parts = clean
    .split(/\n\s*\n+/)
    .map(cleanReference)
    .filter(Boolean);
  if (parts.length === 1) {
    const lines = clean
      .split("\n")
      .map(cleanReference)
      .filter((x) => x.length > 8);
    if (lines.length > 1) parts = lines;
  }
  return [...new Set(parts)].map((original, index) =>
    extractIdentifiers(original, index),
  );
}

export function extractIdentifiers(original, index = 0) {
  const doi = extractDoi(original) || undefined;
  const url = original.match(URL_RE)?.[0]?.replace(/[.,;)]+$/, "");
  const isbnRaw = original.match(ISBN_RE)?.[0];
  const isbn = isbnRaw
    ?.replace(/^ISBN(?:-1[03])?:?\s*/i, "")
    .replace(/[^\dX]/gi, "");
  const pmid = original.match(PMID_RE)?.[1];
  const year = original
    .match(/\((19|20)\d{2}[a-z]?\)|\b(19|20)\d{2}[a-z]?\b/i)?.[0]
    ?.replace(/[()]/g, "");
  const yearMatch = original.match(/\((?:19|20)\d{2}[a-z]?\)|\b(?:19|20)\d{2}[a-z]?\b/i);
  const authorText = yearMatch
    ? original.slice(0, yearMatch.index).replace(/[\s,(.]+$/, "").trim()
    : "";
  const creators = authorText && authorText.length < 300 ? parseCreators(authorText) : [];
  const afterYear = yearMatch
    ? original.slice((yearMatch.index || 0) + yearMatch[0].length).replace(/^[\s).,:;-]+/, "")
    : "";
  const quotedTitle = afterYear.match(/[‘'“"]([^’'”"]{4,})[’'”"]/u)?.[1];
  const title = (quotedTitle || afterYear.split(/\.\s+/)[0] || "")
    .replace(/[‘’'“”"]/g, "")
    .trim();
  return {
    id: `ref-${Date.now()}-${index}`,
    original,
    doi,
    url,
    isbn: isbn?.length >= 10 ? isbn : undefined,
    pmid,
    year,
    title,
    creators,
    authors: creatorsToStorage(creators),
    status: "unverified",
    selected: true,
  };
}

const dateValue = (item = {}) => {
  const parts =
    item.published?.["date-parts"]?.[0] ||
    item.issued?.["date-parts"]?.[0] ||
    item["published-print"]?.["date-parts"]?.[0] ||
    item["published-online"]?.["date-parts"]?.[0] ||
    [];
  return parts.filter(Boolean).map((part, index) => index ? String(part).padStart(2, "0") : part).join("-");
};
const stripMarkup = (value = "") =>
  String(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const sourceType = (value = "") => {
  if (/journal/i.test(value)) return "Journal Article";
  if (/book-chapter|book-section|chapter/i.test(value)) return "Book Chapter";
  if (/book/i.test(value)) return "Book";
  if (/proceedings|conference/i.test(value)) return "Conference Paper";
  if (/report/i.test(value)) return "Report";
  if (/dissertation|thesis/i.test(value)) return "Thesis";
  if (/dataset/i.test(value)) return "Dataset";
  return "Other";
};
export function crossrefToReference(item, original) {
  const date = dateValue(item);
  const creators = normalizeCreators(
    (item.author || []).map((author) => ({
      given: author.given || "",
      family: author.family || "",
      literal: author.name || "",
      role: "author",
    })),
  );
  return {
    original,
    title: item.title?.[0] || "",
    shortTitle: item["short-title"]?.[0] || "",
    creators,
    authors: creatorsToStorage(creators),
    date,
    year: date.slice(0, 4),
    publication: item["container-title"]?.[0] || item.publisher || "",
    publisher: item.publisher || "",
    volume: item.volume || "",
    issue: item.issue || "",
    pages: item.page || "",
    articleNumber: item["article-number"] || "",
    doi: normalizeDoi(item.DOI),
    isbn: item.ISBN?.[0] || "",
    issn: (item.ISSN || []).join("; "),
    url: item.URL,
    abstract: stripMarkup(item.abstract),
    language: item.language || "",
    accessed: new Date().toISOString().slice(0, 10),
    type: sourceType(item.type),
    source: "Crossref",
  };
}

export function recordsFromSpreadsheet(rows = []) {
  const aliases = {
    globalId: ["researchflow id", "researchflowid", "global id", "globalid"],
    title: ["title", "item title", "article title", "book title"],
    authors: ["authors", "author", "creators", "creator"],
    year: ["year", "publication year"],
    date: ["date", "publication date", "issued"],
    publication: ["publication", "journal", "journal title", "container title"],
    publisher: ["publisher"],
    volume: ["volume"],
    issue: ["issue", "number"],
    pages: ["pages", "page", "page range"],
    doi: ["doi"],
    isbn: ["isbn"],
    issn: ["issn"],
    url: ["url", "link"],
    abstract: ["abstract", "summary"],
    type: ["type", "item type", "reference type"],
    language: ["language"],
    accessed: ["accessed", "access date", "date accessed"],
  };
  const output = [];
  rows.forEach((row, index) => {
    if (!row || typeof row !== "object") return;
    const normalized = new Map(
      Object.entries(row).map(([key, value]) => [String(key).trim().toLowerCase(), value]),
    );
    const read = (field) => {
      for (const alias of aliases[field]) {
        const value = normalized.get(alias);
        if (value !== undefined && String(value).trim()) return String(value).trim();
      }
      return "";
    };
    const original = Object.values(row).map((value) => String(value || "").trim()).filter(Boolean).join(". ");
    const extracted = extractIdentifiers(original, index);
    const authors = read("authors") || extracted.authors || "";
    const creators = normalizeCreators([], authors);
    const date = read("date");
    const record = {
      ...extracted,
      globalId: read("globalId"),
      title: read("title") || extracted.title || "",
      authors: creatorsToStorage(creators, authors),
      creators,
      year: read("year") || date.slice(0, 4) || extracted.year || "",
      date,
      publication: read("publication"),
      publisher: read("publisher"),
      volume: read("volume"),
      issue: read("issue"),
      pages: read("pages"),
      doi: normalizeDoi(read("doi")) || extracted.doi,
      isbn: read("isbn") || extracted.isbn,
      issn: read("issn"),
      url: read("url") || extracted.url,
      abstract: read("abstract"),
      type: read("type") || "Other",
      language: read("language"),
      accessed: read("accessed"),
    };
    if (record.title || record.doi || record.isbn || record.url) output.push(record);
  });
  return output;
}

export function confidence(original, item) {
  if (!item) return 0;
  if (item.doi && original.toLowerCase().includes(item.doi.toLowerCase()))
    return 100;
  const words = (s) =>
    new Set(
      String(s)
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, "")
        .split(/\s+/)
        .filter((x) => x.length > 3),
    );
  const a = words(original),
    b = words(item.title);
  let overlap = 0;
  b.forEach((w) => a.has(w) && overlap++);
  return Math.min(
    98,
    Math.round((overlap / Math.max(1, b.size)) * 75) +
      (item.year && original.includes(item.year) ? 15 : 0) +
      (item.authors ? 8 : 0),
  );
}

export function verificationReasons(
  reference = {},
  item = null,
  score = 0,
  issue = "",
) {
  const notes = [];
  const add = (code, label, tone = "amber") =>
    notes.push({ code, label, tone });
  const importedYear = String(reference.year || "").slice(0, 4);
  const matchedYear = String(item?.year || "").slice(0, 4);

  if (!item) {
    if (issue === "service-unavailable") {
      add(
        "service-unavailable",
        "Crossref could not be reached, so this reference was not verified",
        "red",
      );
      if (reference.doi)
        add(
          "doi-unchecked",
          "A DOI was detected but could not be checked during this attempt",
        );
    } else if (reference.doi)
      add("doi-not-found", "The imported DOI was not found in Crossref", "red");
    else {
      add(
        "no-persistent-id",
        "No DOI was detected, so verification used the citation text",
      );
      add(
        "no-record",
        "Title and author searching did not find a reliable academic record",
        "red",
      );
    }
    if (!reference.year)
      add("missing-imported-year", "The imported reference has no clear publication year");
    return notes;
  }

  if (
    reference.doi &&
    item.doi &&
    reference.doi.toLowerCase() === item.doi.toLowerCase()
  )
    add("exact-doi", "Exact DOI match", "green");
  else if (!reference.doi)
    add(
      "text-match",
      score >= 85
        ? "Matched from title, author and year because no DOI was supplied"
        : "No DOI was supplied; this is an approximate text match",
      score >= 85 ? "green" : "amber",
    );

  if (score < 55)
    add("weak-title", "The title words overlap only weakly with the matched record", "red");
  else if (score < 85)
    add("partial-match", "Some title, author or year details could not be confirmed");

  if (importedYear && matchedYear && importedYear !== matchedYear)
    add(
      "year-mismatch",
      `Year differs: imported ${importedYear}, matched ${matchedYear}`,
      "red",
    );
  if (!item.title) add("missing-title", "The matched record has no title", "red");
  if (!item.authors) add("missing-authors", "The matched record has no author information");
  if (!item.year) add("missing-year", "The matched record has no publication year");
  if (!item.publication)
    add("missing-publication", "The matched record has no journal or publisher");
  if (notes.length === 0)
    add("complete-match", "Title, author, year and publication were confirmed", "green");
  return notes;
}

export function prepareReferencesForVerification(refs, limit = 500) {
  return Array.isArray(refs)
    ? refs.filter((reference) => reference?.selected !== false).slice(0, limit)
    : [];
}

export function exportReferences(items, format = "csv", style = DEFAULT_CITATION_STYLE) {
  if (format === "bibtex")
    return items
      .map(
        (r, i) =>
          `@article{researchflow${i + 1},\n  author = {${creatorsToStorage(r.creators, r.authors).replaceAll("; ", " and ")}},\n  title = {${r.title || r.original}},\n  year = {${r.year || ""}},\n  journal = {${r.publication || ""}},\n  doi = {${r.doi || ""}},\n  url = {${r.url || ""}}\n}`,
      )
      .join("\n\n");
  if (format === "ris")
    return items
      .map((r) => {
        const authorLines = normalizeCreators(r.creators, r.authors)
          .map((creator) => `AU  - ${creator.literal || [creator.family, creator.given].filter(Boolean).join(", ")}`)
          .join("\n");
        return `TY  - JOUR\nTI  - ${r.title || r.original}\n${authorLines}${authorLines ? "\n" : ""}PY  - ${r.year || ""}\nJO  - ${r.publication || ""}\nDO  - ${r.doi || ""}\nUR  - ${r.url || ""}\nER  -`;
      })
      .join("\n\n");
  if (format === "txt")
    return bibliographyEntries(items, style).map(({ text }) => text).join("\n\n");
  const esc = (v) => `"${String(v || "").replaceAll('"', '""')}"`;
  return [
    "ResearchFlowID,Original,Title,Authors,Year,Publication,DOI,URL,Status",
    ...items.map((r) =>
      [
        r.globalId,
        r.original,
        r.title,
        r.authors,
        r.year,
        r.publication,
        r.doi,
        r.url,
        r.status,
      ]
        .map(esc)
        .join(","),
    ),
  ].join("\n");
}
