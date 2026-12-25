import { sourcePortableAliases } from "./portableCitations.js";
import { normalizeDoi } from "../shared/doi.js";

const normalizeIsbn = (value) =>
  String(value || "")
    .replace(/[^0-9x]/gi, "")
    .toUpperCase();

const duplicateKind = (alias = "") => {
  if (alias.startsWith("doi:")) return "doi";
  if (alias.startsWith("isbn:")) return "isbn";
  if (alias.startsWith("key:")) return "citation-key";
  if (alias.startsWith("rfid:")) return "researchflow-id";
  return "metadata";
};

const duplicateLabel = (kind) => ({
  doi: "DOI",
  isbn: "ISBN",
  "citation-key": "citation key",
  "researchflow-id": "ResearchFlow ID",
  metadata: "title, author and year",
}[kind] || "identity");

const isTrashed = (source) =>
  Boolean(source?.trashed || source?.deletedAt || source?.deleted_at);

const duplicateMessage = (kind, value, source) => {
  const label = duplicateLabel(kind);
  const title = source?.title ? `“${source.title}”` : "an existing library record";
  if (isTrashed(source)) {
    return `Not imported: a matching ${label}${value ? ` (${value})` : ""} already belongs to ${title} in Trash. Restore that record or delete it permanently before importing it again.`;
  }
  return `Not imported: a matching ${label}${value ? ` (${value})` : ""} already belongs to ${title}.`;
};

const sourceResult = (source) =>
  source
    ? {
        id: source.id,
        title: source.title || "",
        doi: source.doi || "",
        isbn: source.isbn || "",
        globalId: source.globalId || source.global_id || "",
        trashed: isTrashed(source),
        deletedAt: source.deletedAt || source.deleted_at || null,
      }
    : null;

export function findDuplicateSource(candidate, sources = []) {
  const byAlias = new Map();
  for (const source of sources) {
    for (const alias of sourcePortableAliases(source)) {
      if (!byAlias.has(alias)) byAlias.set(alias, source);
    }
  }
  for (const alias of sourcePortableAliases(candidate)) {
    const source = byAlias.get(alias);
    if (source) {
      const kind = duplicateKind(alias);
      return {
        alias,
        kind,
        value: kind === "metadata" ? "" : alias.slice(alias.indexOf(":") + 1),
        source,
      };
    }
  }
  return null;
}

export function importSourcesIndividually(
  items,
  { insertSource, getExistingSources },
) {
  const batch = Array.isArray(items) ? items.slice(0, 500) : [];
  const aliasSources = new Map();

  const remember = (source) => {
    for (const alias of sourcePortableAliases(source)) {
      if (!aliasSources.has(alias)) aliasSources.set(alias, source);
    }
  };
  for (const source of getExistingSources()) remember(source);

  const results = batch.map((item, index) => {
    const clientId = item?.importId ?? item?.id ?? index;
    const matchedAlias = sourcePortableAliases(item).find((alias) => aliasSources.has(alias));
    const duplicate = matchedAlias ? aliasSources.get(matchedAlias) : null;
    const kind = duplicateKind(matchedAlias);
    const duplicateValue = kind === "metadata"
      ? ""
      : matchedAlias?.slice(matchedAlias.indexOf(":") + 1) || "";

    if (duplicate) {
      return {
        index,
        clientId,
        status: "duplicate",
        reason: isTrashed(duplicate) ? `duplicate-trash-${kind}` : `duplicate-${kind}`,
        message: duplicateMessage(kind, duplicateValue, duplicate),
        existing: sourceResult(duplicate),
      };
    }

    try {
      const source = insertSource(item || {});
      remember(source);
      return {
        index,
        clientId,
        status: "added",
        message: `Added “${source.title}” to the library.`,
        source,
      };
    } catch (error) {
      if (error?.code?.startsWith("SQLITE_CONSTRAINT")) {
        for (const source of getExistingSources()) remember(source);
        const alias = sourcePortableAliases(item).find((key) => aliasSources.has(key));
        const existing = alias ? aliasSources.get(alias) : null;
        const conflictKind = duplicateKind(alias);
        const value = conflictKind === "metadata"
          ? ""
          : alias?.slice(alias.indexOf(":") + 1) || "";
        if (existing) {
          return {
            index,
            clientId,
            status: "duplicate",
            reason: isTrashed(existing)
              ? `duplicate-trash-${conflictKind}`
              : `duplicate-${conflictKind}`,
            message: duplicateMessage(conflictKind, value, existing),
            existing: sourceResult(existing),
          };
        }
      }
      return {
        index,
        clientId,
        status: "failed",
        reason:
          error?.code === "SOURCE_TITLE_REQUIRED"
            ? "missing-title"
            : "database-error",
        message:
          error?.code === "SOURCE_TITLE_REQUIRED"
            ? "Not added: this reference has no title or original reference."
            : `Not added: ${error?.message || "the record could not be saved"}.`,
      };
    }
  });

  const summary = {
    received: batch.length,
    added: results.filter((result) => result.status === "added").length,
    duplicates: results.filter((result) => result.status === "duplicate").length,
    trashedDuplicates: results.filter(
      (result) => result.status === "duplicate" && result.existing?.trashed,
    ).length,
    failed: results.filter((result) => result.status === "failed").length,
  };
  return {
    summary,
    results,
    sources: results
      .filter((result) => result.status === "added")
      .map((result) => result.source),
  };
}

export { normalizeDoi, normalizeIsbn };
