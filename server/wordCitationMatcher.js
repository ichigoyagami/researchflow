import {
  normalizeCreators,
  primaryCreatorFamily,
} from "../shared/citations.js";

const clean = (value, limit = 260) =>
  String(value || "")
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);

const fold = (value) =>
  clean(value, 500)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const words = (value) =>
  fold(value)
    .split(" ")
    .filter((word) => word.length > 1 && !["and", "the", "see", "also", "et", "al"].includes(word));

const initials = (value) =>
  words(value)
    .map((word) => word[0])
    .join("");

const creatorNames = (source) => {
  const creators = normalizeCreators(source?.creators, source?.authors);
  const names = creators
    .map((creator) => clean(creator.literal || creator.family))
    .filter(Boolean);
  if (!names.length) {
    const primary = clean(primaryCreatorFamily(source));
    if (primary && primary.toLowerCase() !== "anon") names.push(primary);
  }
  return names;
};

const aliasMatches = (citation, name) => {
  const haystack = ` ${fold(citation)} `;
  const needle = fold(name);
  if (!needle) return false;
  if (haystack.includes(` ${needle} `)) return true;
  const abbreviation = initials(name);
  return abbreviation.length >= 3 && words(citation).includes(abbreviation);
};

export function parseCitationPart(value, index = 0) {
  const original = clean(value);
  const qualifier = original.match(
    /^\s*(see(?:\s+also)?|e\.?g\.?|eg|cf\.?)\s+/i,
  );
  const withoutQualifier = qualifier
    ? original.slice(qualifier[0].length)
    : original;
  const yearMatch = withoutQualifier.match(/\b((?:18|19|20)\d{2}[a-z]?)\b/i);
  if (!yearMatch) return null;
  const authorText = clean(
    withoutQualifier
      .slice(0, yearMatch.index)
      .replace(/^[\s,;:]+|[\s,;:]+$/g, ""),
  );
  if (!/[A-ZÀ-ÖØ-Þ]/.test(authorText)) return null;
  const afterYear = withoutQualifier.slice(
    yearMatch.index + yearMatch[0].length,
  );
  const locatorMatch = afterYear.match(
    /(?:^|,)\s*(pp?\.?|para\.?|chap\.?|chapter)\s*([0-9A-Za-z]+(?:\s*[-–—]\s*[0-9A-Za-z]+)?(?:\s*,\s*[0-9A-Za-z]+)*)/i,
  );
  return {
    id: `part-${index + 1}`,
    original,
    authorText,
    year: yearMatch[1].toLowerCase(),
    locator: clean(locatorMatch?.[2] || "", 80),
    prefix: clean(qualifier?.[1] || "", 80),
    suffix: "",
  };
}

export function scoreCitationPart(part, source) {
  const names = creatorNames(source);
  const matchingNames = names.filter((name) =>
    aliasMatches(part.authorText, name),
  );
  const firstMatches = names.length > 0 && aliasMatches(part.authorText, names[0]);
  const sourceYear = clean(source?.year, 20).toLowerCase();
  const yearMatches = Boolean(sourceYear) && sourceYear === part.year;
  const explicitMultiple = /\band\b|&/i.test(part.authorText);
  const etAl = /\bet\s+al\.?/i.test(part.authorText);
  const citationWordSet = new Set(words(part.authorText));
  const sourceWordSet = new Set(words(`${source?.authors || ""} ${names.join(" ")}`));
  const tokenOverlap = [...citationWordSet].filter((word) => sourceWordSet.has(word)).length;

  let score = 0;
  const reasons = [];
  if (firstMatches) {
    score += 50;
    reasons.push("First creator matches");
  } else if (matchingNames.length) {
    score += 34;
    reasons.push("A recorded creator matches");
  }
  if (yearMatches) {
    score += 35;
    reasons.push("Year matches");
  } else if (sourceYear) {
    reasons.push(`Year differs (${sourceYear})`);
  }
  if (matchingNames.length > 1) {
    score += Math.min(15, (matchingNames.length - 1) * 7);
    reasons.push(`${matchingNames.length} creators match`);
  } else if (!firstMatches && tokenOverlap) {
    score += Math.min(15, tokenOverlap * 5);
    reasons.push("Creator wording partly overlaps");
  }

  let level = "unmatched";
  if (firstMatches && yearMatches) {
    const authorCoverage =
      names.length <= 1 || etAl || (explicitMultiple && matchingNames.length >= 2);
    level = authorCoverage ? "full" : "semi";
  } else if (firstMatches || matchingNames.length || (yearMatches && tokenOverlap)) {
    level = "partial";
  }
  return { score: Math.min(100, score), level, reasons };
}

const suggestion = (source, match) => ({
  sourceId: source.id,
  title: source.title || "Untitled source",
  authors: source.authors || "Unknown creator",
  year: source.year || "n.d.",
  publication: source.publication || source.publisher || "",
  type: source.type || "Other",
  doi: source.doi || "",
  score: match.score,
  level: match.level,
  reasons: match.reasons,
});

export function matchCitationPart(part, sources) {
  const ranked = sources
    .map((source) => ({ source, match: scoreCitationPart(part, source) }))
    .filter(({ match }) => match.score >= 20)
    .sort(
      (left, right) =>
        right.match.score - left.match.score ||
        String(left.source.title || "").localeCompare(
          String(right.source.title || ""),
        ),
    )
    .slice(0, 8)
    .map(({ source, match }) => suggestion(source, match));
  const top = ranked[0] || null;
  const ambiguous = Boolean(
    top && ranked[1] && top.score - ranked[1].score < 6,
  );
  const level = !top
    ? "unmatched"
    : ambiguous && top.level === "full"
      ? "semi"
      : top.level;
  return {
    ...part,
    suggestions: ranked,
    level,
    ambiguous,
    selectedSourceId:
      top && ["full", "semi"].includes(level) ? top.sourceId : null,
  };
}

const candidateLevel = (parts) => {
  if (!parts.length || parts.some((part) => part.level === "unmatched"))
    return "unmatched";
  if (parts.some((part) => part.level === "partial")) return "partial";
  if (parts.some((part) => part.level === "semi")) return "semi";
  return "full";
};

export function detectWordCitationCandidates(documentText, sources = []) {
  const text = String(documentText || "");
  const patterns = [
    /\((?=[^()\r\n]{1,240}\b(?:18|19|20)\d{2}[a-z]?\b)(?=[^()\r\n]*[A-Za-zÀ-ÖØ-öø-ÿ])[^()\r\n]{1,240}\)/giu,
    /\[(?=[^\[\]\r\n]{1,240}\b(?:18|19|20)\d{2}[a-z]?\b)(?=[^\[\]\r\n]*[A-Za-zÀ-ÖØ-öø-ÿ])[^\[\]\r\n]{1,240}\]/giu,
  ];
  const found = [];
  const occupied = [];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index || 0;
      const end = start + match[0].length;
      if (occupied.some(([left, right]) => start < right && end > left)) continue;
      const inner = match[0].slice(1, -1);
      const parsedParts = inner
        .split(/\s*;\s*/)
        .map((part, index) => parseCitationPart(part, index))
        .filter(Boolean)
        .map((part) => matchCitationPart(part, sources));
      if (!parsedParts.length) continue;
      occupied.push([start, end]);
      const level = candidateLevel(parsedParts);
      found.push({
        id: `citation-${found.length + 1}`,
        start,
        end,
        text: clean(match[0]),
        level,
        parts: parsedParts,
        approved:
          level === "full" &&
          parsedParts.every(
            (part) => part.selectedSourceId && !part.ambiguous,
          ),
      });
      if (found.length >= 250) break;
    }
    if (found.length >= 250) break;
  }
  return found.sort((left, right) => left.start - right.start);
}

export function citationMatchSummary(candidates) {
  return ["full", "semi", "partial", "unmatched"].reduce(
    (summary, level) => ({
      ...summary,
      [level]: candidates.filter((candidate) => candidate.level === level)
        .length,
    }),
    { total: candidates.length },
  );
}
