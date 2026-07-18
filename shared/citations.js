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

export function harvardReferenceAuthors(source = {}) {
  return joinNames(
    normalizeCreators(source.creators, source.authors).map(referenceName),
  );
}

export function inTextAuthors(source = {}, style = "Harvard") {
  const creators = normalizeCreators(source.creators, source.authors);
  if (!creators.length) return "Anon";
  const families = creators.map((creator) => creator.literal || creator.family || "Anon");
  if (families.length === 1) return families[0];
  if (families.length === 2)
    return `${families[0]} ${style === "APA 7th" ? "&" : "and"} ${families[1]}`;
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

const onlineDetails = (source = {}) => {
  const link = source.doi
    ? `https://doi.org/${String(source.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")}`
    : clean(source.url);
  if (!link) return "";
  const accessed = dateParts(source.accessed);
  return `[Online].${accessed ? ` [Accessed ${accessed}].` : ""} Available from: ${link}`;
};

const pages = (value = "") => {
  const cleanPages = clean(value).replace(/^pp?\.\s*/i, "");
  return cleanPages ? `${pageLabel(cleanPages)}${cleanPages}` : "";
};

const ending = (parts) =>
  parts
    .map((part) => clean(part))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+([,.)])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .trim();

export function formatReference(source = {}, style = "Harvard") {
  const title = withoutTrailingPunctuation(source.title || source.original || "Untitled");
  const publication = withoutTrailingPunctuation(source.publication);
  const publisher = withoutTrailingPunctuation(source.publisher);
  const year = yearForReference(source);
  const volumeIssue = source.volume
    ? `${clean(source.volume)}${source.issue ? `(${clean(source.issue)})` : ""}`
    : source.issue
      ? `(${clean(source.issue)})`
      : "";
  const embeddedArticleNumber = clean(source.pages).match(/^(?:art(?:icle)?\.?|article\s+no\.?:?)\s*(.+)$/i)?.[1] || "";
  const articleNumber = clean(source.articleNumber || embeddedArticleNumber);
  const pagePart = articleNumber ? "" : pages(source.pages);
  const articlePart = articleNumber ? `article no: ${articleNumber} [no pagination]` : "";
  const online = onlineDetails(source);
  const type = clean(source.type).toLowerCase();
  const creators = normalizeCreators(source.creators, source.authors);

  if (style === "APA 7th") {
    const names = creators.map(referenceName);
    const author = joinNames(names, "&");
    return ending([
      `${author} (${year}).`,
      `${title}.`,
      publication ? `${publication}${volumeIssue ? `, ${volumeIssue}` : ""}${articlePart ? `, ${articlePart}` : pagePart ? `, ${pagePart}` : ""}.` : "",
      online ? online.replace("[Online]. ", "") : "",
    ]);
  }
  if (style === "IEEE") {
    const author = creatorsToDisplay(creators, source.authors) || "Anon";
    return ending([
      `${author}, “${title},”`,
      publication ? `${publication},` : "",
      volumeIssue ? `${volumeIssue},` : "",
      articlePart ? `${articlePart},` : pagePart ? `${pagePart},` : "",
      `${year}.`,
      online ? `[Online]. Available: ${source.doi ? `https://doi.org/${source.doi}` : source.url}` : "",
    ]);
  }
  if (style === "MLA 9th") {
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

  const author = harvardReferenceAuthors(source);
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

export function formatCitation(sources = [], items = [], style = "Harvard") {
  const entries = sources.map((source, index) => ({ source, item: items[index] || {}, index }));
  if (style === "Harvard")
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
    if (style === "IEEE")
      return `${prefix ? `${prefix} ` : ""}[${item.number || index + 1}${locatorText ? `, ${locatorText}` : ""}]${suffix ? ` ${suffix}` : ""}`;
    const core = `${inTextAuthors(source, style)}, ${yearForCitation(source)}${locatorText ? `, ${locatorText}` : ""}`;
    return `${prefix ? `${prefix} ` : ""}${core}${suffix ? `, ${suffix}` : ""}`;
  });
  return style === "IEEE" ? pieces.join(" ") : `(${pieces.join("; ")})`;
}
