import crypto from "node:crypto";
import { creatorsToStorage, normalizeCreators, primaryCreatorFamily } from "../shared/citations.js";
import { doiResolverUrl, normalizeDoi } from "../shared/doi.js";

const clean = (value = "") => String(value || "").replace(/\s+/g, " ").trim();
const words = (value = "") => new Set(
  clean(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2),
);

export function titleSimilarity(left = "", right = "") {
  const a = words(left), b = words(right);
  if (!a.size || !b.size) return 0;
  const overlap = [...a].filter((word) => b.has(word)).length;
  return overlap / Math.max(a.size, b.size);
}

const yearValue = (value) => Number(String(value || "").match(/(?:18|19|20)\d{2}/)?.[0]) || 0;
const family = (source) => clean(primaryCreatorFamily(source)).toLowerCase();

export function metadataMatchScore(source = {}, candidate = {}) {
  const parts = [];
  if (clean(source.title)) parts.push([75, titleSimilarity(source.title, candidate.title)]);
  const sourceFamily = family(source);
  if (sourceFamily && sourceFamily !== "anon") {
    const candidateFamily = family(candidate);
    parts.push([15, candidateFamily && (candidateFamily === sourceFamily || candidateFamily.includes(sourceFamily) || sourceFamily.includes(candidateFamily)) ? 1 : 0]);
  }
  const sourceYear = yearValue(source.year || source.date);
  if (sourceYear) {
    const candidateYear = yearValue(candidate.year || candidate.date);
    parts.push([10, candidateYear === sourceYear ? 1 : Math.abs(candidateYear - sourceYear) === 1 ? 0.5 : 0]);
  }
  if (!parts.length) return 0;
  const possible = parts.reduce((sum, [weight]) => sum + weight, 0);
  return Math.round(parts.reduce((sum, [weight, value]) => sum + weight * value, 0) / possible * 100);
}

export function selectBestCandidate(source, candidates = []) {
  const ranked = candidates
    .map((candidate) => ({ candidate, score: metadataMatchScore(source, candidate), titleScore: titleSimilarity(source.title, candidate.title) }))
    .sort((left, right) => right.score - left.score);
  const best = ranked[0];
  if (!best || best.score < 78 || (source.title && best.titleScore < 0.62)) return null;
  if (ranked[1] && best.score - ranked[1].score < 7) return null;
  return best;
}

const fieldValue = (candidate, source, key) => clean(candidate[key]) || source[key] || "";

export function refreshedSource(source, candidate, reason = "verified") {
  const doi = normalizeDoi(candidate.doi || source.doi);
  const creators = normalizeCreators(candidate.creators, candidate.authors);
  const verificationNotes = [
    {
      code: reason === "corrected" ? "doi-corrected" : "library-refreshed",
      label: reason === "corrected"
        ? `DOI corrected and metadata confirmed against Crossref on ${new Date().toISOString().slice(0, 10)}`
        : `DOI and metadata confirmed against Crossref on ${new Date().toISOString().slice(0, 10)}`,
      tone: "green",
    },
  ];
  return {
    id: source.id,
    title: fieldValue(candidate, source, "title"),
    authors: creators.length ? creatorsToStorage(creators) : source.authors || "",
    creators: creators.length ? creators : normalizeCreators(source.creators, source.authors),
    year: fieldValue(candidate, source, "year"),
    date: fieldValue(candidate, source, "date"),
    type: fieldValue(candidate, source, "type") || "Other",
    publication: fieldValue(candidate, source, "publication"),
    publisher: fieldValue(candidate, source, "publisher"),
    volume: fieldValue(candidate, source, "volume"),
    issue: fieldValue(candidate, source, "issue"),
    pages: fieldValue(candidate, source, "pages"),
    articleNumber: fieldValue(candidate, source, "articleNumber"),
    language: fieldValue(candidate, source, "language"),
    shortTitle: fieldValue(candidate, source, "shortTitle"),
    issn: fieldValue(candidate, source, "issn"),
    doi: doi || null,
    url: doiResolverUrl(doi) || candidate.url || source.url || null,
    abstract: source.abstract || candidate.abstract || "",
    complete: Math.max(Number(source.complete) || 0, doi ? 90 : 75),
    metadataSource: "Crossref refresh",
    verificationNotes,
  };
}

const changedFields = (source, update) => [
  "title", "authors", "year", "date", "type", "publication", "publisher", "volume", "issue",
  "pages", "articleNumber", "language", "shortTitle", "issn", "doi", "url", "abstract",
].filter((key) => clean(source[key]) !== clean(update[key]));

export function createLibraryRecalibrationManager({
  listSources,
  fetchByDoi,
  searchCandidates,
  saveSource,
}) {
  const jobs = new Map();
  let activeId = null;

  const publicJob = (job) => job && ({
    id: job.id,
    status: job.status,
    total: job.total,
    processed: job.processed,
    currentTitle: job.currentTitle,
    summary: { ...job.summary },
    results: job.results.slice(-100),
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
  });

  const run = async (job, sources) => {
    for (const source of sources) {
      if (job.status === "cancelled") break;
      job.currentTitle = source.title || "Untitled source";
      const savedDoi = normalizeDoi(source.doi);
      try {
        let direct = savedDoi ? await fetchByDoi(savedDoi) : null;
        const directScore = direct ? metadataMatchScore(source, direct) : 0;
        const directIsSafe = direct && (!source.title || (directScore >= 62 && titleSimilarity(source.title, direct.title) >= 0.55));
        let chosen = directIsSafe ? { candidate: direct, score: directScore } : null;

        if (!chosen) {
          const matches = await searchCandidates(source);
          chosen = selectBestCandidate(source, matches);
        }

        if (!chosen) {
          const outcome = savedDoi ? "needs-review" : "no-doi-found";
          job.summary[outcome === "needs-review" ? "needsReview" : "noDoiFound"] += 1;
          job.results.push({ id: source.id, title: source.title, outcome, doi: savedDoi });
        } else {
          const candidateDoi = normalizeDoi(chosen.candidate.doi);
          const corrected = Boolean(savedDoi && candidateDoi && savedDoi !== candidateDoi);
          const update = refreshedSource(source, chosen.candidate, corrected ? "corrected" : "verified");
          const fields = changedFields(source, update);
          if (fields.length) {
            await saveSource(update, source);
            job.summary.updated += 1;
            if (corrected) job.summary.correctedDoi += 1;
            job.results.push({ id: source.id, title: source.title, outcome: corrected ? "doi-corrected" : "updated", doi: update.doi, fields });
          } else {
            job.summary.unchanged += 1;
            job.results.push({ id: source.id, title: source.title, outcome: "confirmed", doi: update.doi });
          }
        }
      } catch (error) {
        const duplicate = String(error?.code || "").startsWith("SQLITE_CONSTRAINT");
        if (duplicate) job.summary.needsReview += 1;
        else job.summary.failed += 1;
        job.results.push({
          id: source.id,
          title: source.title,
          outcome: duplicate ? "duplicate-conflict" : "failed",
          message: duplicate ? "Another Library record already uses the confirmed DOI." : error.message,
        });
      } finally {
        job.processed += 1;
      }
    }
    if (job.status !== "cancelled") job.status = "complete";
    job.currentTitle = "";
    job.finishedAt = new Date().toISOString();
    activeId = null;
  };

  return {
    start() {
      if (activeId && jobs.get(activeId)?.status === "running") return { existing: true, job: publicJob(jobs.get(activeId)) };
      const sources = listSources();
      const job = {
        id: crypto.randomUUID(),
        status: "running",
        total: sources.length,
        processed: 0,
        currentTitle: "",
        summary: { updated: 0, correctedDoi: 0, unchanged: 0, needsReview: 0, noDoiFound: 0, failed: 0 },
        results: [],
        startedAt: new Date().toISOString(),
        finishedAt: null,
      };
      jobs.set(job.id, job);
      activeId = job.id;
      for (const [id, oldJob] of jobs) {
        if (id !== job.id && oldJob.finishedAt && jobs.size > 12) jobs.delete(id);
      }
      setImmediate(() => run(job, sources).catch((error) => {
        job.status = "failed";
        job.summary.failed += Math.max(1, job.total - job.processed);
        job.results.push({ outcome: "failed", message: error.message });
        job.finishedAt = new Date().toISOString();
        activeId = null;
      }));
      return { existing: false, job: publicJob(job) };
    },
    get(id) {
      return publicJob(jobs.get(id));
    },
    cancel(id) {
      const job = jobs.get(id);
      if (!job || job.status !== "running") return false;
      job.status = "cancelled";
      return true;
    },
  };
}
