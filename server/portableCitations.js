import crypto from "node:crypto";
import { primaryCreatorFamily } from "../shared/citations.js";
import { normalizeDoi } from "../shared/doi.js";
import { detectWordCitationCandidates } from "./wordCitationMatcher.js";

const clean = (value, limit = 500) =>
  String(value || "")
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);

const fold = (value) =>
  clean(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const normalizedDoi = normalizeDoi;

const normalizedIsbn = (value) =>
  clean(value).replace(/[^0-9x]/gi, "").toLowerCase();

const fingerprintKey = (source) => {
  const title = fold(source?.title);
  const creator = fold(primaryCreatorFamily(source));
  const year = clean(source?.year, 20).toLowerCase();
  if (!title || title.length < 8) return "";
  const canonical = [title, creator, year].join("|");
  return `fp:${crypto.createHash("sha256").update(canonical).digest("base64url").slice(0, 24)}`;
};

const normalizedGlobalId = (value) => {
  const id = clean(value, 180).toLowerCase();
  if (!id) return "";
  return id.startsWith("rfid:") ? id : `rfid:${id}`;
};

export function sourceGlobalId(source) {
  const existing = normalizedGlobalId(source?.globalId || source?.global_id);
  if (existing) return existing;
  const doi = normalizedDoi(source?.doi);
  if (doi) return `rfid:doi:${doi}`;
  const isbn = normalizedIsbn(source?.isbn);
  if (isbn) return `rfid:isbn:${isbn}`;
  const fingerprint = fingerprintKey(source).replace(/^fp:/, "");
  return fingerprint ? `rfid:meta:${fingerprint}` : "";
}

export function sourcePortableAliases(source) {
  return [...new Set([
    normalizedDoi(source?.doi) && `doi:${normalizedDoi(source.doi)}`,
    normalizedIsbn(source?.isbn) && `isbn:${normalizedIsbn(source.isbn)}`,
    fold(source?.citationKey || source?.citation_key) &&
      `key:${fold(source.citationKey || source.citation_key)}`,
    fingerprintKey(source),
    sourceGlobalId(source),
  ].filter(Boolean))];
}

export function sourcePortableKey(source) {
  return sourcePortableAliases(source)[0] || "";
}

export function portableSourceIndex(sources = []) {
  const index = new Map();
  for (const source of sources) {
    for (const key of sourcePortableAliases(source)) {
      const matches = index.get(key) || [];
      matches.push(source);
      index.set(key, matches);
    }
  }
  return index;
}

const snapshot = (source = {}) => ({
  title: clean(source.title, 1_000),
  authors: clean(source.authors, 1_000),
  year: clean(source.year, 40),
  date: clean(source.date, 80),
  type: clean(source.type, 120),
  publication: clean(source.publication, 500),
  publisher: clean(source.publisher, 500),
  doi: normalizedDoi(source.doi),
  isbn: normalizedIsbn(source.isbn),
  url: clean(source.url, 1_000),
  volume: clean(source.volume, 80),
  issue: clean(source.issue, 80),
  pages: clean(source.pages, 120),
  edition: clean(source.edition, 120),
  citationKey: clean(source.citationKey || source.citation_key, 180),
});

export function sourceDocumentIdentity(source) {
  return {
    version: 1,
    globalId: sourceGlobalId(source),
    aliases: sourcePortableAliases(source),
    source: snapshot(source),
  };
}

export function sourceDocumentIdentityToken(source) {
  const identity = sourceDocumentIdentity(source);
  if (!identity.globalId && !identity.aliases.length && !identity.source.title) return "";
  return `rf3:${Buffer.from(JSON.stringify(identity), "utf8").toString("base64url")}`;
}

export function parseSourceDocumentIdentityToken(value) {
  const token = clean(value, 12_000);
  if (!token.startsWith("rf3:")) return null;
  try {
    const parsed = JSON.parse(Buffer.from(token.slice(4), "base64url").toString("utf8"));
    if (Number(parsed?.version) !== 1 || !parsed?.source) return null;
    return {
      version: 1,
      globalId: normalizedGlobalId(parsed.globalId),
      aliases: [...new Set((Array.isArray(parsed.aliases) ? parsed.aliases : [])
        .map((alias) => clean(alias, 180).toLowerCase())
        .filter(Boolean))],
      source: snapshot(parsed.source),
    };
  } catch {
    return null;
  }
}

const citationParts = (citationText, sources) => {
  const detected = detectWordCitationCandidates(citationText, sources);
  return detected.length === 1 ? detected[0].parts : [];
};

export function resolvePortableCitationItems(
  items = [],
  sources = [],
  citationText = "",
) {
  const sourceById = new Map(
    sources.map((source) => [Number(source.id), source]),
  );
  const sourceByPortableKey = portableSourceIndex(sources);
  const parts = citationParts(citationText, sources);
  const resolved = [];
  const unresolved = [];
  const renderItems = new Array(items.length);

  items.forEach((item, index) => {
    const portableKey = clean(item?.portableKey, 180);
    const documentIdentity = parseSourceDocumentIdentityToken(item?.identityToken);
    let source = null;
    let method = "";
    let ambiguous = false;

    const storedAliases = [...new Set([
      portableKey.toLowerCase(),
      documentIdentity?.globalId,
      ...(documentIdentity?.aliases || []),
    ].filter(Boolean))];

    if (storedAliases.length) {
      const candidates = new Map();
      for (const alias of storedAliases) {
        for (const match of sourceByPortableKey.get(alias) || []) {
          candidates.set(Number(match.id), match);
        }
      }
      if (candidates.size === 1) {
        [source] = candidates.values();
        method = documentIdentity?.globalId ? "global" : "portable";
      } else if (candidates.size > 1) {
        ambiguous = true;
      }
    } else {
      const part = parts[index];
      const suggestedId = Number(part?.selectedSourceId);
      const suggestionIsSafe =
        suggestedId > 0 &&
        !part?.ambiguous &&
        ["full", "semi"].includes(part?.level);
      const local = sourceById.get(Number(item?.id)) || null;

      if (suggestionIsSafe) {
        source = sourceById.get(suggestedId) || null;
        method = source && Number(source.id) === Number(item?.id)
          ? "legacy-verified"
          : "text-match";
      } else if (!part && local) {
        source = local;
        method = "legacy-id";
      } else if (part?.ambiguous) {
        ambiguous = true;
      }
    }

    if (!source) {
      if (documentIdentity?.source?.title) {
        renderItems[index] = {
          ...item,
          source: documentIdentity.source,
          method: "embedded",
          globalId: documentIdentity.globalId,
        };
      }
      unresolved.push({
        index,
        id: Number(item?.id) || null,
        portableKey,
        identityToken: clean(item?.identityToken, 12_000),
        embeddedSource: documentIdentity?.source || null,
        globalId: documentIdentity?.globalId || "",
        ambiguous,
        citationPart: parts[index] || null,
      });
      return;
    }

    const resolvedItem = {
      ...item,
      index,
      id: Number(source.id),
      portableKey: sourcePortableKey(source),
      identityToken: sourceDocumentIdentityToken(source),
      source,
      method,
      originalId: Number(item?.id) || null,
      changed:
        Number(item?.id) !== Number(source.id) ||
        !portableKey ||
        !documentIdentity,
    };
    resolved.push(resolvedItem);
    renderItems[index] = resolvedItem;
  });

  return {
    items: resolved,
    unresolved,
    parts,
    complete: resolved.length === items.length && unresolved.length === 0,
    renderItems: renderItems.filter(Boolean),
    renderable: renderItems.filter(Boolean).length === items.length,
    relinkSuggested: resolved.some((item) => item.changed),
    portable: resolved.length > 0 && resolved.every((item) => item.portableKey && item.identityToken),
  };
}
