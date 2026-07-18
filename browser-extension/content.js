(() => {
  if (globalThis.__researchFlowContentReaderInstalled) return;
  globalThis.__researchFlowContentReaderInstalled = true;
  const clean = (value = "") => String(value || "").replace(/\s+/g, " ").trim();
  const meta = (names) => {
    const wanted = new Set(names.map((name) => name.toLowerCase()));
    return [...document.querySelectorAll("meta[name],meta[property]")]
      .filter((node) => wanted.has((node.getAttribute("name") || node.getAttribute("property") || "").toLowerCase()))
      .map((node) => clean(node.content))
      .filter(Boolean);
  };
  const first = (...values) => values.flat().find((value) => clean(value)) || "";
  const jsonLd = () => {
    const values = [];
    for (const node of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const parsed = JSON.parse(node.textContent);
        const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
        while (queue.length) {
          const value = queue.shift();
          if (!value || typeof value !== "object") continue;
          if (Array.isArray(value["@graph"])) queue.push(...value["@graph"]);
          const type = Array.isArray(value["@type"]) ? value["@type"].join(" ") : value["@type"] || "";
          if (/article|book|chapter|report|thesis|dataset|creativework/i.test(type)) values.push(value);
        }
      } catch {}
    }
    return values[0] || {};
  };
  const creator = (value) => {
    if (typeof value === "string") return value;
    if (!value || typeof value !== "object") return null;
    if (value.givenName || value.familyName)
      return { given: clean(value.givenName), family: clean(value.familyName), literal: "", role: "author" };
    return value.name ? { literal: clean(value.name), given: "", family: "", role: "author" } : null;
  };
  const extract = () => {
    const data = jsonLd();
    const dataAuthors = (Array.isArray(data.author) ? data.author : data.author ? [data.author] : []).map(creator).filter(Boolean);
    const metaAuthors = meta(["citation_author", "dc.creator", "dc.creator.personalname", "author"]);
    const date = first(meta(["citation_publication_date", "citation_date", "dc.date", "article:published_time"]), data.datePublished);
    const firstPage = first(meta(["citation_firstpage"]));
    const lastPage = first(meta(["citation_lastpage"]));
    const bodyText = document.body?.innerText || "";
    const doi = first(meta(["citation_doi", "dc.identifier", "dc.identifier.doi"]), data.identifier?.value, data.doi, bodyText.match(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/i)?.[0])
      .replace(/^doi:\s*/i, "")
      .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
      .replace(/[.,;)]+$/, "");
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    const typeValue = String(data["@type"] || "");
    const type = /book/i.test(typeValue)
      ? /chapter/i.test(typeValue) ? "Book Chapter" : "Book"
      : /dataset/i.test(typeValue) ? "Dataset"
        : /report/i.test(typeValue) ? "Report"
          : meta(["citation_journal_title"]).length || /article/i.test(typeValue) ? "Journal Article" : "Web Page";
    return {
      title: first(meta(["citation_title", "dc.title", "og:title"]), data.headline, data.name, document.title),
      shortTitle: first(data.alternativeHeadline),
      creators: dataAuthors.length ? dataAuthors : metaAuthors,
      date,
      year: String(date).match(/(?:19|20)\d{2}/)?.[0] || "",
      type,
      publication: first(meta(["citation_journal_title", "prism.publicationname"]), data.isPartOf?.name),
      publisher: first(meta(["citation_publisher", "dc.publisher"]), data.publisher?.name),
      volume: first(meta(["citation_volume", "prism.volume"]), data.volumeNumber),
      issue: first(meta(["citation_issue", "prism.number"]), data.issueNumber),
      pages: first(firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage, meta(["citation_pages"]), data.pagination),
      articleNumber: first(meta(["citation_article_number"])),
      doi,
      isbn: first(meta(["citation_isbn", "isbn"]), data.isbn),
      issn: first(meta(["citation_issn", "prism.issn"]), data.issn),
      abstract: first(meta(["citation_abstract", "dc.description", "description", "og:description"]), data.abstract, data.description),
      language: first(document.documentElement.lang, meta(["dc.language"]), data.inLanguage),
      url: first(canonical, data.url, location.href),
    };
  };
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "extract") sendResponse({ ok: true, metadata: extract() });
  });
})();
