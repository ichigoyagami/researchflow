import { doiResolverUrl, normalizeDoi } from "./doi.js";

const ORGANISATION_RE = /\b(?:university|department|ministry|organisation|organization|committee|council|institute|association|agency|government|company|corporation|inc\.?|ltd\.?|group|office|centre|center|society|service|team)\b/i;
const PARTICLES = new Set([
  "al",
  "da",
  "de",
  "del",
  "della",
  "den",
  "der",
  "di",
  "dos",
  "du",
  "la",
  "le",
  "van",
  "von",
]);

const clean = (value = "") => String(value).replace(/\s+/g, " ").trim();
const withoutTrailingPunctuation = (value = "") =>
  clean(value).replace(/[\s,;:.]+$/, "");

function personalName(value) {
  const name = withoutTrailingPunctuation(value);
  if (!name) return null;
  if (ORGANISATION_RE.test(name))
    return { given: "", family: "", literal: name, role: "author" };
  if (name.includes(",")) {
    const [family, ...given] = name.split(",");
    return {
      given: withoutTrailingPunctuation(given.join(" ")),
      family: withoutTrailingPunctuation(family),
      literal: "",
      role: "author",
    };
  }
  const words = name.split(/\s+/);
  if (words.length === 1)
    return { given: "", family: words[0], literal: "", role: "author" };
  let familyStart = words.length - 1;
  while (familyStart > 0 && PARTICLES.has(words[familyStart - 1].toLowerCase()))
    familyStart -= 1;
  return {
    given: words.slice(0, familyStart).join(" "),
    family: words.slice(familyStart).join(" "),
    literal: "",
    role: "author",
  };
}

export function parseCreators(value = "") {
  const text = clean(value);
  if (!text) return [];
  let parts = text
    .split(/\s*(?:;|\r?\n|\s+and\s+|\s*&\s*)\s*/i)
    .map(clean)
    .filter(Boolean);

  if (parts.length === 1) {
    const commaParts = text.split(/\s*,\s*/).map(clean).filter(Boolean);
    if (
      commaParts.length === 2 &&
      commaParts.every((part) => part.split(/\s+/).length > 1)
    ) {
      parts = commaParts;
    } else if (commaParts.length >= 4 && commaParts.length % 2 === 0) {
      parts = [];
      for (let index = 0; index < commaParts.length; index += 2)
        parts.push(`${commaParts[index]}, ${commaParts[index + 1]}`);
    }
  }

  return parts.map(personalName).filter(Boolean);
}

export function normalizeCreators(creators, authors = "") {
  const values = Array.isArray(creators) && creators.length ? creators : parseCreators(authors);
  const seen = new Set();
  const normalized = [];
  for (const value of values) {
    const literal = clean(value?.literal || value?.name || "");
    const family = clean(value?.family || value?.lastName || "");
    const given = clean(value?.given || value?.firstName || "");
    const creator = literal
      ? { given: "", family: "", literal, role: value?.role || value?.creatorType || "author" }
      : family || given
        ? { given, family, literal: "", role: value?.role || value?.creatorType || "author" }
        : typeof value === "string"
          ? personalName(value)
          : null;
    if (!creator) continue;
    const key = `${creator.literal}|${creator.family}|${creator.given}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(creator);
  }
  return normalized;
}

export function creatorsToStorage(creators, fallback = "") {
  const values = normalizeCreators(creators, fallback);
  return values
    .map((creator) =>
      creator.literal ||
      [creator.family, creator.given].filter(Boolean).join(", "),
    )
    .join("; ");
}

export function creatorsToDisplay(creators, fallback = "") {
  const values = normalizeCreators(creators, fallback);
  return values
    .map((creator) =>
      creator.literal || [creator.given, creator.family].filter(Boolean).join(" "),
    )
    .join("; ");
}

export function primaryCreatorFamily(source = {}) {
  const creator = normalizeCreators(source.creators, source.authors)[0];
  return creator?.literal || creator?.family || "Anon";
}

const initials = (given = "") =>
  clean(given)
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => {
      const existing = part.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || [];
      return existing.length && /^[A-Za-zÀ-ÖØ-öø-ÿ](?:\.|$)/.test(part)
        ? existing.map((letter) => `${letter.toUpperCase()}.`).join("")
        : existing[0]
          ? `${existing[0].toUpperCase()}.`
          : "";
    })
    .join("");

const referenceName = (creator) =>
  creator.literal ||
  [creator.family, initials(creator.given)].filter(Boolean).join(", ");

const joinNames = (names, conjunction = "and") => {
  if (!names.length) return "Anon";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} ${conjunction} ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} ${conjunction} ${names.at(-1)}`;
};

export const DEFAULT_CITATION_STYLE = "Cite Them Right Harvard";
export const CITATION_STYLE_OPTIONS = [
  "Cite Them Right Harvard",
  "Institution Harvard",
  "Generic Harvard",
  "APA 7th",
  "MLA 9th",
  "IEEE",
];

const HARVARD_STYLES = new Set([
  "Cite Them Right Harvard",
  "Institution Harvard",
  "Generic Harvard",
]);

export function normalizeCitationStyle(style = DEFAULT_CITATION_STYLE) {
  const value = clean(style);
  if (!value) return DEFAULT_CITATION_STYLE;
  if (value === "Harvard") return "Generic Harvard";
  return CITATION_STYLE_OPTIONS.includes(value) ? value : DEFAULT_CITATION_STYLE;
}

export function isHarvardStyle(style = DEFAULT_CITATION_STYLE) {
  return HARVARD_STYLES.has(normalizeCitationStyle(style));
}

export function harvardReferenceAuthors(source = {}, style = "Generic Harvard") {
  const normalizedStyle = normalizeCitationStyle(style);
  const names = normalizeCreators(source.creators, source.authors).map(referenceName);
  if (normalizedStyle === "Cite Them Right Harvard" && names.length >= 4)
    return `${names[0]} et al.`;
  return joinNames(names);
}

export function inTextAuthors(source = {}, style = DEFAULT_CITATION_STYLE) {
  const normalizedStyle = normalizeCitationStyle(style);
  const creators = normalizeCreators(source.creators, source.authors);
  if (!creators.length) return "Anon";
  const families = creators.map((creator) => creator.literal || creator.family || "Anon");
  if (families.length === 1) return families[0];
  if (families.length === 2)
    return `${families[0]} ${normalizedStyle === "APA 7th" ? "&" : "and"} ${families[1]}`;
  if (normalizedStyle === "Cite Them Right Harvard" && families.length === 3)
    return `${families[0]}, ${families[1]} and ${families[2]}`;
  return `${families[0]} et al.`;
}

const yearForCitation = (source = {}) => clean(source.year) || "no date";
const yearForReference = (source = {}) => clean(source.year) || "[no date]";
const pageLabel = (locator = "") =>
  /[-–,]/.test(locator) ? "pp." : "p.";

const dateParts = (value = "") => {
  const match = clean(value).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return clean(value);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
};

const onlineDetails = (source = {}, style = "Generic Harvard") => {
  const normalizedStyle = normalizeCitationStyle(style);
  const link = doiResolverUrl(source.doi) || clean(source.url);
  if (!link) return "";
  const accessed = dateParts(source.accessed);
  if (normalizedStyle === "Cite Them Right Harvard") {
    if (doiResolverUrl(source.doi)) return `Available at: ${link}`;
    return `Available at: ${link}${accessed ? ` (Accessed: ${accessed})` : ""}`;
  }
  if (normalizedStyle === "Institution Harvard")
    return `Available from: ${link}${accessed ? ` [Accessed ${accessed}]` : ""}`;
  return `[Online].${accessed ? ` [Accessed ${accessed}].` : ""} Available from: ${link}`;
};

const pages = (value = "") => {
  const cleanPages = clean(value).replace(/^pp?\.\s*/i, "");
  return cleanPages ? `${pageLabel(cleanPages)} ${cleanPages}` : "";
};

const ending = (parts) =>
  parts
    .map((part) => clean(part))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+([,.)])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .trim();

const sourceKey = (source = {}) =>
  sourceIdentityKeys(source)[0] ||
  `fallback:${fingerprintPart(source.title)}|${fingerprintPart(primaryCreatorFamily(source))}|${clean(source.year)}`;

const yearSuffixLetters = (index) => {
  let value = index + 1;
  let output = "";
  while (value > 0) {
    value -= 1;
    output = String.fromCharCode(97 + (value % 26)) + output;
    value = Math.floor(value / 26);
  }
  return output;
};

export function citationYearSuffixes(sources = [], style = DEFAULT_CITATION_STYLE) {
  const normalizedStyle = normalizeCitationStyle(style);
  const suffixes = new Map();
  if (!isHarvardStyle(normalizedStyle)) return suffixes;
  const groups = new Map();
  for (const source of deduplicateSources(sources)) {
    const groupKey = `${fingerprintPart(inTextAuthors(source, normalizedStyle))}|${fingerprintPart(yearForCitation(source))}`;
    const group = groups.get(groupKey) || [];
    group.push(source);
    groups.set(groupKey, group);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    [...group]
      .sort((left, right) =>
        fingerprintPart(left.title || left.original).localeCompare(
          fingerprintPart(right.title || right.original),
        ),
      )
      .forEach((source, index) => suffixes.set(sourceKey(source), yearSuffixLetters(index)));
  }
  return suffixes;
}

const displayedYear = (source, suffixes, reference = false) => {
  const base = reference ? yearForReference(source) : yearForCitation(source);
  return `${base}${suffixes.get(sourceKey(source)) || ""}`;
};

const normaliseEdition = (value = "") => {
  const edition = clean(value).replace(/\s*(?:ed\.?|edition|edn\.?)$/i, "");
  if (!edition) return "";
  if (/^\d+$/.test(edition)) {
    const number = Number(edition);
    const mod100 = number % 100;
    const suffix = mod100 >= 11 && mod100 <= 13 ? "th" : number % 10 === 1 ? "st" : number % 10 === 2 ? "nd" : number % 10 === 3 ? "rd" : "th";
    return `${number}${suffix} edn`;
  }
  return edition;
};

export function formatReference(
  source = {},
  style = DEFAULT_CITATION_STYLE,
  contextSources = [source],
) {
  const normalizedStyle = normalizeCitationStyle(style);
  const suffixes = citationYearSuffixes(contextSources, normalizedStyle);
  const title = withoutTrailingPunctuation(source.title || source.original || "Untitled");
  const publication = withoutTrailingPunctuation(source.publication);
  const publisher = withoutTrailingPunctuation(source.publisher);
  const year = displayedYear(source, suffixes, true);
  const volumeIssue = source.volume
    ? `${clean(source.volume)}${source.issue ? `(${clean(source.issue)})` : ""}`
    : source.issue
      ? `(${clean(source.issue)})`
      : "";
  const embeddedArticleNumber = clean(source.pages).match(/^(?:art(?:icle)?\.?|article\s+no\.?:?)\s*(.+)$/i)?.[1] || "";
  const articleNumber = clean(source.articleNumber || embeddedArticleNumber);
  const pagePart = articleNumber ? "" : pages(source.pages);
  const articlePart = articleNumber ? `article no: ${articleNumber} [no pagination]` : "";
  const online = onlineDetails(source, normalizedStyle);
  const type = clean(source.type).toLowerCase();
  const creators = normalizeCreators(source.creators, source.authors);

  if (normalizedStyle === "APA 7th") {
    const names = creators.map(referenceName);
    const author = joinNames(names, "&");
    return ending([
      `${author} (${year}).`,
      `${title}.`,
      publication ? `${publication}${volumeIssue ? `, ${volumeIssue}` : ""}${articlePart ? `, ${articlePart}` : pagePart ? `, ${pagePart}` : ""}.` : "",
      online ? online.replace("[Online]. ", "") : "",
    ]);
  }
  if (normalizedStyle === "IEEE") {
    const author = creatorsToDisplay(creators, source.authors) || "Anon";
    return ending([
      `${author}, “${title},”`,
      publication ? `${publication},` : "",
      volumeIssue ? `${volumeIssue},` : "",
      articlePart ? `${articlePart},` : pagePart ? `${pagePart},` : "",
      `${year}.`,
      online ? `[Online]. Available: ${doiResolverUrl(source.doi) || source.url}` : "",
    ]);
  }
  if (normalizedStyle === "MLA 9th") {
    const author = creators.length
      ? creatorsToDisplay(creators, source.authors)
      : "Anon";
    return ending([
      `${author}.`,
      `“${title}.”`,
      publication ? `${publication},` : "",
      volumeIssue ? `${volumeIssue},` : "",
      `${year}.`,
      online,
    ]);
  }

  const author = harvardReferenceAuthors(source, normalizedStyle);
  if (normalizedStyle === "Cite Them Right Harvard") {
    const yearPart = `(${year}).`;
    const access = online ? `${online}.` : "";
    const edition = normaliseEdition(source.edition);
    if (/book/.test(type) && !/chapter/.test(type))
      return ending([
        `${author} ${yearPart}`,
        `${title}.`,
        edition ? `${edition}.` : "",
        source.place && publisher
          ? `${clean(source.place)}: ${publisher}.`
          : publisher
            ? `${publisher}.`
            : "",
        access,
      ]);
    if (/web|page|website/.test(type))
      return ending([`${author} ${yearPart}`, `${title}.`, access]);
    if (/chapter/.test(type))
      return ending([
        `${author} ${yearPart}`,
        `'${title}',`,
        publication ? `in ${publication}.` : "",
        edition ? `${edition}.` : "",
        source.place && publisher
          ? `${clean(source.place)}: ${publisher},`
          : publisher
            ? `${publisher},`
            : "",
        pagePart ? `${pagePart}.` : "",
        access,
      ]);
    if (/thesis|dissertation/.test(type))
      return ending([
        `${author} ${yearPart}`,
        `${title}.`,
        source.genre ? `${clean(source.genre)}.` : "Thesis.",
        publisher ? `${publisher}.` : publication ? `${publication}.` : "",
        access,
      ]);
    if (/report/.test(type))
      return ending([
        `${author} ${yearPart}`,
        `${title}.`,
        source.place && publisher
          ? `${clean(source.place)}: ${publisher}.`
          : publisher
            ? `${publisher}.`
            : "",
        access,
      ]);
    return ending([
      `${author} ${yearPart}`,
      `'${title}',`,
      publication
        ? `${publication}${volumeIssue || articlePart || pagePart ? "," : "."}`
        : "",
      volumeIssue
        ? `${volumeIssue}${articlePart ? `, ${articlePart}` : pagePart ? `, ${pagePart}` : ""}.`
        : articlePart
          ? `${articlePart}.`
          : pagePart
            ? `${pagePart}.`
            : "",
      access,
    ]);
  }
  if (normalizedStyle === "Institution Harvard") {
    const yearPart = `(${year}).`;
    if (/book/.test(type) && !/chapter/.test(type))
      return ending([
        `${author} ${yearPart}`,
        `${title}.`,
        source.edition ? `${clean(source.edition)} ed.` : "",
        source.place && publisher ? `${clean(source.place)}: ${publisher}.` : publisher ? `${publisher}.` : "",
        online,
      ]);
    if (/web|page|website/.test(type))
      return ending([`${author} ${yearPart}`, `${title}.`, online]);
    return ending([
      `${author} ${yearPart}`,
      `'${title}',`,
      publication
        ? `${publication}${volumeIssue || articlePart || pagePart ? "," : "."}`
        : "",
      volumeIssue ? `${volumeIssue}${articlePart ? `, ${articlePart}` : pagePart ? `, ${pagePart}` : ""}.` : articlePart ? `${articlePart}.` : pagePart ? `${pagePart}.` : "",
      online,
    ]);
  }
  if (/book/.test(type) && !/chapter/.test(type))
    return ending([
      `${author} ${year}.`,
      `${title}.`,
      source.edition ? `${clean(source.edition)} ed.` : "",
      source.place && publisher ? `${clean(source.place)}: ${publisher}.` : publisher ? `${publisher}.` : "",
      online,
    ]);
  if (/web|page|website/.test(type))
    return ending([`${author} ${year}.`, `${title}.`, online]);
  return ending([
    `${author} ${year}.`,
    `${title}.`,
    publication ? `${publication}.` : "",
    volumeIssue ? `${volumeIssue}${articlePart ? `, ${articlePart}` : pagePart ? `, ${pagePart}` : ""}.` : articlePart ? `${articlePart}.` : pagePart ? `${pagePart}.` : "",
    online,
  ]);
}

export function formatCitation(
  sources = [],
  items = [],
  style = DEFAULT_CITATION_STYLE,
  options = {},
) {
  const normalizedStyle = normalizeCitationStyle(style);
  const contextSources = deduplicateSources([
    ...sources,
    ...(Array.isArray(options.contextSources) ? options.contextSources : []),
  ]);
  const suffixes = citationYearSuffixes(contextSources, normalizedStyle);
  const entries = sources.map((source, index) => ({ source, item: items[index] || {}, index }));
  if (isHarvardStyle(normalizedStyle))
    entries.sort((left, right) => {
      const leftYear = Number.parseInt(left.source.year, 10);
      const rightYear = Number.parseInt(right.source.year, 10);
      const yearDifference =
        (Number.isFinite(leftYear) ? leftYear : Number.MAX_SAFE_INTEGER) -
        (Number.isFinite(rightYear) ? rightYear : Number.MAX_SAFE_INTEGER);
      return yearDifference || primaryCreatorFamily(left.source).localeCompare(primaryCreatorFamily(right.source));
    });
  const pieces = entries.map(({ source, item, index }) => {
    const locator = clean(item.locator);
    const locatorText = locator ? `${pageLabel(locator)} ${locator}` : "";
    const prefix = clean(item.prefix);
    const suffix = clean(item.suffix);
    if (normalizedStyle === "IEEE")
      return `${prefix ? `${prefix} ` : ""}[${item.number || index + 1}${locatorText ? `, ${locatorText}` : ""}]${suffix ? ` ${suffix}` : ""}`;
    const core = `${inTextAuthors(source, normalizedStyle)}, ${displayedYear(source, suffixes)}${locatorText ? `, ${locatorText}` : ""}`;
    return `${prefix ? `${prefix} ` : ""}${core}${suffix ? `, ${suffix}` : ""}`;
  });
  return normalizedStyle === "IEEE" ? pieces.join(" ") : `(${pieces.join("; ")})`;
}

const fingerprintPart = (value = "") =>
  clean(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function sourceIdentityKeys(source = {}) {
  const keys = [];
  const doi = normalizeDoi(source.doi);
  if (doi) keys.push(`doi:${doi}`);
  const isbn = String(source.isbn || "").toLowerCase().replace(/[^0-9x]/g, "");
  if (isbn.length >= 10) keys.push(`isbn:${isbn}`);
  const globalId = clean(source.globalId || source.global_id).toLowerCase();
  if (globalId) keys.push(`global:${globalId}`);
  const title = fingerprintPart(source.title || source.original);
  const creator = fingerprintPart(primaryCreatorFamily(source));
  const year = String(source.year || "").match(/(?:18|19|20)\d{2}/)?.[0] || "";
  if (title.length >= 8 && creator && year) keys.push(`work:${title}|${creator}|${year}`);
  if (source.id != null) keys.push(`local:${source.id}`);
  return keys;
}

const sourceCompleteness = (source = {}) => [
  source.title,
  source.authors || source.creators?.length,
  source.year,
  source.publication,
  normalizeDoi(source.doi),
  source.volume,
  source.issue,
  source.pages || source.articleNumber,
  source.publisher,
  source.abstract,
].filter(Boolean).length;

export function deduplicateSources(sources = []) {
  const groups = [];
  const keyToGroup = new Map();
  for (const source of Array.isArray(sources) ? sources : []) {
    const keys = sourceIdentityKeys(source);
    const groupIndex = keys.map((key) => keyToGroup.get(key)).find((value) => value !== undefined);
    if (groupIndex === undefined) {
      const index = groups.length;
      groups.push(source);
      keys.forEach((key) => keyToGroup.set(key, index));
      continue;
    }
    if (sourceCompleteness(source) > sourceCompleteness(groups[groupIndex])) groups[groupIndex] = source;
    keys.forEach((key) => keyToGroup.set(key, groupIndex));
    sourceIdentityKeys(groups[groupIndex]).forEach((key) => keyToGroup.set(key, groupIndex));
  }
  return groups;
}

export function bibliographyEntries(
  sources = [],
  style = DEFAULT_CITATION_STYLE,
) {
  const normalizedStyle = normalizeCitationStyle(style);
  const unique = deduplicateSources(sources);
  if (normalizedStyle !== "IEEE")
    unique.sort(
      (left, right) =>
        primaryCreatorFamily(left).localeCompare(primaryCreatorFamily(right)) ||
        yearForCitation(left).localeCompare(yearForCitation(right)) ||
        clean(left.title || left.original).localeCompare(
          clean(right.title || right.original),
        ),
    );
  return unique.map((source, index) => ({
    source,
    text:
      normalizedStyle === "IEEE"
        ? `[${index + 1}] ${formatReference(source, normalizedStyle, unique)}`
        : formatReference(source, normalizedStyle, unique),
  }));
}
