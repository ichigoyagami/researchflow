const DOI_PATTERN = /10\.\d{4,9}\/\S+/i;

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const stripUnbalancedClosers = (value) => {
  let result = value;
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
    while (result.endsWith(close)) {
      const opens = [...result].filter((character) => character === open).length;
      const closes = [...result].filter((character) => character === close).length;
      if (closes <= opens) break;
      result = result.slice(0, -1);
    }
  }
  return result;
};

export function normalizeDoi(value = "") {
  let candidate = String(value || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();
  if (!candidate) return "";

  const resolverPrefix = /^\s*https?:\/\/(?:dx\.)?doi\.org\//i;
  if (resolverPrefix.test(candidate)) {
    candidate = candidate.replace(resolverPrefix, "").split(/[?#]/, 1)[0];
  }
  candidate = safeDecode(candidate)
    .replace(/^\s*(?:doi\s*:\s*)/i, "")
    .trim();

  const match = candidate.match(DOI_PATTERN)?.[0] || "";
  if (!match) return "";
  candidate = match
    .replace(/[<>"']/g, "")
    .replace(/[\s\u00A0]+$/g, "")
    .replace(/[.,;:!?]+$/g, "");
  candidate = stripUnbalancedClosers(candidate);

  if (!/^10\.\d{4,9}\/\S+$/i.test(candidate) || candidate.length > 512) return "";
  return candidate.toLowerCase();
}

export function extractDoi(value = "") {
  return normalizeDoi(value);
}

export function doiResolverUrl(value = "") {
  const doi = normalizeDoi(value);
  if (!doi) return "";
  const slash = doi.indexOf("/");
  return `https://doi.org/${doi.slice(0, slash)}/${encodeURIComponent(doi.slice(slash + 1))}`;
}

export function doiIdentity(value = "") {
  const doi = normalizeDoi(value);
  return doi ? `doi:${doi}` : "";
}
