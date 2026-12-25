import crypto from "node:crypto";
import { doiResolverUrl, normalizeDoi } from "../shared/doi.js";

const STOP_WORDS = new Set(
  "a an and are as at be been being by can could did do does for from had has have how if in into is it its may might more most not of on or our should so than that the their then there these they this those to was we were what when where which who why will with would you your study research proposal paper document claim results shows show using used use based between through within about after before during such also therefore however".split(
    " ",
  ),
);

const cache = new Map();
const CACHE_MS = 20 * 60 * 1_000;

const clean = (value = "", limit = 4_000) =>
  String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);

const tokens = (value) =>
  clean(value, 20_000)
    .toLowerCase()
    .match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)
    ?.filter((word) => word.length > 2 && !STOP_WORDS.has(word)) || [];

const normalizeTitle = (value) =>
  clean(value, 1_000).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const safeUrl = (value) => {
  try {
    const parsed = new URL(String(value || ""));
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.toString() : "";
  } catch {
    return "";
  }
};

const dateParts = (value) => {
  const parts = value?.["date-parts"]?.[0] || [];
  const year = Number(parts[0]) || "";
  return {
    year: year ? String(year) : "",
    date: parts.length
      ? [parts[0], parts[1] && String(parts[1]).padStart(2, "0"), parts[2] && String(parts[2]).padStart(2, "0")]
          .filter(Boolean)
          .join("-")
      : "",
  };
};

const creatorName = (creator) =>
  clean(
    creator?.name ||
      [creator?.given, creator?.family].filter(Boolean).join(" ") ||
      [creator?.givenName, creator?.familyName].filter(Boolean).join(" "),
    300,
  );

const creatorsFromCrossref = (authors = []) =>
  authors
    .map((author) => ({
      given: clean(author?.given, 150),
      family: clean(author?.family, 150),
      literal: clean(author?.name, 300),
      orcid: clean(author?.ORCID, 200).replace(/^https?:\/\/orcid\.org\//i, ""),
    }))
    .filter((creator) => creator.family || creator.given || creator.literal);

const creatorsFromDatacite = (creators = []) =>
  creators
    .map((creator) => ({
      given: clean(creator?.givenName, 150),
      family: clean(creator?.familyName, 150),
      literal: clean(creator?.name, 300),
      orcid: clean(
        (creator?.nameIdentifiers || []).find((item) =>
          /orcid/i.test(`${item?.nameIdentifierScheme || ""} ${item?.schemeUri || ""}`),
        )?.nameIdentifier,
        200,
      ).replace(/^https?:\/\/orcid\.org\//i, ""),
    }))
    .filter((creator) => creator.family || creator.given || creator.literal);

const authorLine = (creators) =>
  creators.map((creator) => creatorName(creator)).filter(Boolean).join("; ");

const sourceType = (value) => {
  const type = String(value || "").toLowerCase();
  if (/journal.?article/.test(type)) return "Journal article";
  if (/dissertation|thesis/.test(type)) return "Thesis / dissertation";
  if (/preprint/.test(type)) return "Preprint";
  if (/conference|proceeding/.test(type)) return "Conference paper";
  if (/book|chapter|monograph/.test(type)) return "Book / chapter";
  if (/report/.test(type)) return "Report";
  return clean(value, 120) || "Other";
};

const relevance = (claim, item) => {
  const query = [...new Set(tokens(claim))];
  const titleTokens = new Set(tokens(item.title));
  const bodyTokens = new Set(tokens([item.title, item.abstract, ...(item.subjects || [])].join(" ")));
  const shared = query.filter((token) => bodyTokens.has(token));
  const titleShared = query.filter((token) => titleTokens.has(token));
  const coverage = query.length ? shared.length / query.length : 0;
  const titleCoverage = query.length ? titleShared.length / query.length : 0;
  const score = Math.max(0, Math.min(100, Math.round(coverage * 68 + titleCoverage * 27 + (item.abstract ? 5 : 0))));
  return {
    score,
    label: score >= 65 ? "Strong topic match" : score >= 40 ? "Promising match" : "Explore cautiously",
    reason: shared.length
      ? `Overlapping concepts: ${shared.slice(0, 7).join(", ")}. Check the abstract or full text before citing.`
      : "The record is related by the scholarly search ranking, but direct wording overlap is limited.",
  };
};

const resultId = (provider, doi, title) =>
  `${provider.toLowerCase()}:${crypto
    .createHash("sha256")
    .update(`${normalizeDoi(doi)}|${normalizeTitle(title)}`)
    .digest("hex")
    .slice(0, 18)}`;

const crossrefRecord = (item) => {
  const creators = creatorsFromCrossref(item?.author);
  const published = dateParts(item?.published || item?.issued || item?.created);
  const doi = normalizeDoi(item?.DOI);
  const title = clean(item?.title?.[0], 1_000);
  return {
    id: resultId("Crossref", doi, title),
    provider: "Crossref",
    providers: ["Crossref"],
    title,
    authors: authorLine(creators),
    creators,
    year: published.year,
    date: published.date,
    type: sourceType(item?.type),
    publication: clean(item?.["container-title"]?.[0], 500),
    publisher: clean(item?.publisher, 400),
    doi,
    url: safeUrl(item?.URL || doiResolverUrl(doi)),
    abstract: clean(item?.abstract, 6_000),
    subjects: (item?.subject || []).map((subject) => clean(subject, 150)).filter(Boolean).slice(0, 12),
    citationCount: Number(item?.["is-referenced-by-count"]) || 0,
    openAccess: false,
    metadataSource: "Crossref public REST API",
  };
};

const dataciteRecord = (entry) => {
  const item = entry?.attributes || {};
  const creators = creatorsFromDatacite(item.creators);
  const doi = normalizeDoi(item.doi || entry?.id);
  const title = clean(item.titles?.[0]?.title, 1_000);
  const abstract = clean(
    item.descriptions?.find((description) => /abstract/i.test(description?.descriptionType || ""))?.description ||
      item.descriptions?.[0]?.description,
    6_000,
  );
  const typeValue = item.types?.resourceTypeGeneral || item.types?.resourceType || "Other";
  const publication = clean(
    item.container?.title ||
      item.relatedItems?.find((related) => related?.relationType === "IsPublishedIn")?.titles?.[0]?.title,
    500,
  );
  const subjects = (item.subjects || [])
    .map((subject) => clean(subject?.subject || subject, 150))
    .filter(Boolean)
    .slice(0, 12);
  return {
    id: resultId("DataCite", doi, title),
    provider: "DataCite",
    providers: ["DataCite"],
    title,
    authors: authorLine(creators),
    creators,
    year: clean(item.publicationYear, 20),
    date: clean(item.dates?.[0]?.date, 40),
    type: sourceType(typeValue),
    publication,
    publisher: clean(item.publisher?.name || item.publisher, 400),
    doi,
    url: safeUrl(item.url || doiResolverUrl(doi)),
    abstract,
    subjects,
    citationCount: 0,
    openAccess: Array.isArray(item.rightsList)
      ? item.rightsList.some((right) => /open|creative commons|cc[- ]?by/i.test(`${right?.rights || ""} ${right?.rightsUri || ""}`))
      : false,
    metadataSource: "DataCite public REST API",
  };
};

const requestJson = async (url, fetchImpl) => {
  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "ResearchFlow/3.8.9 scholarly-discovery",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

const crossrefUrl = (query, typeFilter, limit) => {
  const endpoint =
    typeFilter === "articles"
      ? "https://api.crossref.org/types/journal-article/works"
      : typeFilter === "theses"
        ? "https://api.crossref.org/types/dissertation/works"
        : "https://api.crossref.org/works";
  const params = new URLSearchParams({
    "query.bibliographic": query,
    rows: String(limit),
    select:
      "DOI,title,author,published,issued,container-title,type,URL,abstract,publisher,subject,is-referenced-by-count",
  });
  return `${endpoint}?${params}`;
};

const dataciteUrl = (query, typeFilter, limit) => {
  const params = new URLSearchParams({ query, "page[size]": String(limit) });
  if (typeFilter === "articles") params.set("resource-type-id", "JournalArticle");
  if (typeFilter === "theses") params.set("resource-type-id", "Dissertation");
  return `https://api.datacite.org/dois?${params}`;
};

export const buildScholarlyQuery = (claim, researchQuestion = "") => {
  const counts = new Map();
  for (const token of tokens(`${researchQuestion} ${claim}`)) counts.set(token, (counts.get(token) || 0) + 1);
  return [...counts]
    .sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)
    .slice(0, 12)
    .map(([token]) => token)
    .join(" ");
};

const existingMatch = (item, existingSources) => {
  const doi = normalizeDoi(item.doi);
  const title = normalizeTitle(item.title);
  return (existingSources || []).find((source) => {
    const sourceDoi = normalizeDoi(source.doi);
    if (doi && sourceDoi && doi === sourceDoi) return true;
    const sourceTitle = normalizeTitle(source.title);
    return title.length > 20 && sourceTitle === title;
  });
};

const importRecord = (item) => ({
  title: item.title,
  authors: item.authors,
  creators: item.creators,
  year: item.year,
  date: item.date,
  type: item.type,
  publication: item.publication,
  publisher: item.publisher,
  doi: item.doi || null,
  url: item.url || null,
  abstract: item.abstract,
  tags: ["Discovered in Soundness Review", ...item.providers.map((provider) => `source: ${provider}`)],
  evidence: [],
  verificationNotes: [
    {
      label: "External metadata suggestion",
      detail: "Open and read the original work before treating it as evidence for the reviewed claim.",
    },
  ],
  metadataSource: item.providers.join(" + "),
  complete: item.doi && item.title && item.authors && item.year ? 90 : 70,
  status: "Needs Review",
  progress: 0,
  rating: 0,
});

export async function discoverScholarlySources({
  claim,
  researchQuestion = "",
  typeFilter = "all",
  existingSources = [],
  limit = 12,
  fetchImpl = fetch,
  useCache = true,
}) {
  const safeClaim = clean(claim, 3_000);
  if (tokens(safeClaim).length < 3) {
    const error = new Error("Choose a substantive claim before searching for research");
    error.code = "SCHOLARLY_QUERY_TOO_SHORT";
    throw error;
  }
  const filter = ["all", "articles", "theses"].includes(typeFilter) ? typeFilter : "all";
  const query = buildScholarlyQuery(safeClaim, researchQuestion);
  const cacheKey = `${filter}|${query}`;
  const cached = cache.get(cacheKey);
  if (useCache && cached && Date.now() - cached.at < CACHE_MS) {
    return markExisting({ ...cached.value, cached: true }, existingSources);
  }
  const perProvider = Math.max(4, Math.min(12, Number(limit) || 12));
  const [crossref, datacite] = await Promise.allSettled([
    requestJson(crossrefUrl(query, filter, perProvider), fetchImpl),
    requestJson(dataciteUrl(query, filter, perProvider), fetchImpl),
  ]);
  const providers = [
    {
      id: "crossref",
      label: "Crossref",
      ok: crossref.status === "fulfilled",
      error: crossref.status === "rejected" ? clean(crossref.reason?.message, 300) : "",
    },
    {
      id: "datacite",
      label: "DataCite",
      ok: datacite.status === "fulfilled",
      error: datacite.status === "rejected" ? clean(datacite.reason?.message, 300) : "",
    },
  ];
  const raw = [
    ...(crossref.status === "fulfilled"
      ? (crossref.value?.message?.items || []).map(crossrefRecord)
      : []),
    ...(datacite.status === "fulfilled" ? (datacite.value?.data || []).map(dataciteRecord) : []),
  ].filter((item) => item.title);
  const deduplicated = new Map();
  for (const item of raw) {
    const key = item.doi ? `doi:${normalizeDoi(item.doi)}` : `title:${normalizeTitle(item.title)}`;
    const current = deduplicated.get(key);
    if (!current) {
      deduplicated.set(key, item);
      continue;
    }
    deduplicated.set(key, {
      ...current,
      providers: [...new Set([...current.providers, ...item.providers])],
      abstract: current.abstract || item.abstract,
      url: current.url || item.url,
      subjects: [...new Set([...(current.subjects || []), ...(item.subjects || [])])].slice(0, 12),
      openAccess: current.openAccess || item.openAccess,
    });
  }
  const results = [...deduplicated.values()]
    .map((item) => ({ ...item, relevance: relevance(`${researchQuestion} ${safeClaim}`, item) }))
    .sort((left, right) => right.relevance.score - left.relevance.score || right.citationCount - left.citationCount)
    .slice(0, Math.max(1, Math.min(25, Number(limit) || 12)));
  const value = {
    query,
    claim: safeClaim,
    typeFilter: filter,
    providers,
    searchedAt: new Date().toISOString(),
    cached: false,
    results,
    guidance:
      "These are metadata-based discovery suggestions, not proof. Open the abstract or full text and confirm the exact passage before citing.",
  };
  if (useCache) cache.set(cacheKey, { at: Date.now(), value });
  return markExisting(value, existingSources);
}

function markExisting(value, existingSources) {
  return {
    ...value,
    results: value.results.map((item) => {
      const existing = existingMatch(item, existingSources);
      return {
        ...item,
        inLibrarySourceId: existing ? Number(existing.id) : null,
        importRecord: importRecord(item),
      };
    }),
  };
}

export const clearScholarlyDiscoveryCache = () => cache.clear();
