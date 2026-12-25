import sax from "sax";
import { creatorsToStorage, normalizeCreators } from "../shared/citations.js";

const NS = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  bib: "http://purl.org/net/biblio#",
  dc: "http://purl.org/dc/elements/1.1/",
  dcterms: "http://purl.org/dc/terms/",
  prism: "http://prismstandard.org/namespaces/1.2/basic/",
  foaf: "http://xmlns.com/foaf/0.1/",
  vcard: "http://nwalsh.com/rdf/vCard#",
  z: "http://www.zotero.org/namespaces/export#",
  rf: "https://researchflow.app/ns/1.0/",
};

const clean = (value = "", limit = 20_000) =>
  String(value).replace(/\s+/g, " ").trim().slice(0, limit);
const xml = (value = "") =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
const child = (node, uri, local) =>
  node?.children?.find((entry) => entry.uri === uri && entry.local === local);
const children = (node, uri, local) =>
  node?.children?.filter((entry) => entry.uri === uri && entry.local === local) || [];
const descendants = (node, predicate, output = []) => {
  for (const entry of node?.children || []) {
    if (predicate(entry)) output.push(entry);
    descendants(entry, predicate, output);
  }
  return output;
};
const text = (node) =>
  clean(
    `${node?.text || ""} ${(node?.children || []).map((entry) => text(entry)).join(" ")}`,
  );
const attribute = (node, uri, local) =>
  Object.values(node?.attributes || {}).find(
    (entry) => entry.uri === uri && entry.local === local,
  )?.value || "";
const firstText = (node, uri, local) => text(child(node, uri, local));
const firstDescendantText = (node, uri, local) =>
  text(descendants(node, (entry) => entry.uri === uri && entry.local === local)[0]);

const TYPE_FROM_ZOTERO = {
  journalArticle: "Journal Article",
  book: "Book",
  bookSection: "Book Chapter",
  conferencePaper: "Conference Paper",
  report: "Report",
  thesis: "Thesis",
  webpage: "Web Page",
  blogPost: "Web Page",
  newspaperArticle: "Newspaper Article",
  magazineArticle: "Magazine Article",
  dataset: "Dataset",
  patent: "Patent",
};
const TYPE_TO_ZOTERO = {
  "journal article": "journalArticle",
  book: "book",
  "book chapter": "bookSection",
  "conference paper": "conferencePaper",
  report: "report",
  thesis: "thesis",
  "web page": "webpage",
  "newspaper article": "newspaperArticle",
  "magazine article": "magazineArticle",
  dataset: "dataset",
  patent: "patent",
};
const CLASS_FROM_TYPE = {
  journalArticle: "Article",
  newspaperArticle: "Article",
  magazineArticle: "Article",
  book: "Book",
  bookSection: "BookSection",
  conferencePaper: "Article",
  report: "Report",
  thesis: "Thesis",
  webpage: "Document",
  dataset: "Data",
  patent: "Patent",
};

function parseTree(source) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source))
    throw new Error("Zotero RDF containing a DTD or entity declaration is not supported");
  const parser = sax.parser(true, {
    xmlns: true,
    trim: false,
    normalize: false,
    lowercase: false,
  });
  const root = { local: "root", uri: "", children: [], attributes: {}, text: "" };
  const stack = [root];
  parser.onopentag = (tag) => {
    const node = {
      local: tag.local,
      uri: tag.uri,
      children: [],
      attributes: tag.attributes,
      text: "",
    };
    stack.at(-1).children.push(node);
    stack.push(node);
  };
  parser.ontext = (value) => {
    stack.at(-1).text += value;
  };
  parser.oncdata = parser.ontext;
  parser.onclosetag = () => stack.pop();
  let parseError = null;
  parser.onerror = (error) => {
    parseError = error;
    parser.resume();
  };
  parser.write(source).close();
  if (parseError) throw new Error(`The Zotero RDF file is not valid XML: ${parseError.message}`);
  return root;
}

function creatorRows(node) {
  const roles = [
    ["authors", "author"],
    ["editors", "editor"],
    ["translators", "translator"],
    ["contributors", "contributor"],
  ];
  const output = [];
  for (const [container, role] of roles) {
    const group = child(node, NS.bib, container);
    if (!group) continue;
    const people = descendants(
      group,
      (entry) =>
        (entry.uri === NS.foaf && entry.local === "Person") ||
        (entry.uri === NS.foaf && entry.local === "Organization"),
    );
    for (const person of people) {
      const literal =
        firstText(person, NS.foaf, "name") ||
        (person.local === "Organization" ? text(person) : "");
      const given = firstText(person, NS.foaf, "givenName");
      const family = firstText(person, NS.foaf, "surname");
      if (literal || given || family) output.push({ given, family, literal, role });
    }
  }
  return normalizeCreators(output);
}

function identifiers(node) {
  const result = { doi: "", isbn: "", issn: "", url: "" };
  for (const identifier of children(node, NS.dc, "identifier")) {
    const value = text(identifier);
    const uriValue = firstDescendantText(identifier, NS.rdf, "value");
    const candidate = uriValue || value;
    const doi = candidate.match(/(?:^|\b)DOI\s*:?\s*(10\.\d{4,9}\/\S+)/i)?.[1];
    const isbn = candidate.match(/(?:^|\b)ISBN\s*:?\s*([0-9Xx -]{10,20})/i)?.[1];
    const issn = candidate.match(/(?:^|\b)ISSN\s*:?\s*([0-9Xx-]{8,12})/i)?.[1];
    if (doi) result.doi = doi.replace(/[.,;)]+$/, "");
    else if (isbn) result.isbn = isbn.replace(/[^0-9X]/gi, "");
    else if (issn) result.issn = issn.trim();
    else if (/^https?:\/\//i.test(candidate)) result.url = candidate;
  }
  return result;
}

function containerMetadata(node) {
  const part = child(node, NS.dcterms, "isPartOf");
  if (!part) return {};
  const container =
    part.children?.find((entry) => entry.uri === NS.bib) || part.children?.[0] || part;
  return {
    publication:
      firstText(container, NS.dc, "title") ||
      firstDescendantText(container, NS.dc, "title"),
    volume:
      firstText(container, NS.prism, "volume") ||
      firstDescendantText(container, NS.prism, "volume"),
    issue:
      firstText(container, NS.prism, "number") ||
      firstDescendantText(container, NS.prism, "number"),
  };
}

function collectionMap(root) {
  const membership = new Map();
  for (const collection of descendants(
    root,
    (entry) => entry.uri === NS.z && entry.local === "Collection",
  )) {
    const name = firstText(collection, NS.dc, "title");
    if (!name) continue;
    for (const part of children(collection, NS.dcterms, "hasPart")) {
      const target = attribute(part, NS.rdf, "resource");
      if (!target) continue;
      if (!membership.has(target)) membership.set(target, []);
      membership.get(target).push(name);
    }
  }
  return membership;
}

export function parseZoteroRdf(input) {
  const source = Buffer.isBuffer(input) ? input.toString("utf8") : String(input || "");
  if (!source.trim()) return [];
  const root = parseTree(source);
  const memberships = collectionMap(root);
  const candidates = descendants(
    root,
    (entry) =>
      entry.uri === NS.bib &&
      entry.local !== "Journal" &&
      entry.local !== "Series" &&
      entry.local !== "Proceedings" &&
      entry.local !== "Memo",
  );
  const seen = new Set();
  const records = [];
  for (const node of candidates) {
    const about = attribute(node, NS.rdf, "about");
    if (!about || seen.has(about) || !child(node, NS.z, "itemType")) continue;
    seen.add(about);
    const zoteroType = firstText(node, NS.z, "itemType");
    const creators = creatorRows(node);
    const date = firstText(node, NS.dc, "date");
    const ids = identifiers(node);
    const container = containerMetadata(node);
    const tags = children(node, NS.dc, "subject").map(text).filter(Boolean);
    const rdfCollections = [...new Set(memberships.get(about) || [])];
    const title = firstText(node, NS.dc, "title");
    const original = [creatorsToStorage(creators), date, title, ids.doi]
      .filter(Boolean)
      .join(". ");
    records.push({
      id: `rdf-${records.length + 1}`,
      original: original || title || about,
      selected: true,
      status: "unverified",
      title,
      shortTitle: firstText(node, NS.z, "shortTitle"),
      creators,
      authors: creatorsToStorage(creators),
      date,
      year: date.match(/\b(?:19|20)\d{2}\b/)?.[0] || "",
      type: TYPE_FROM_ZOTERO[zoteroType] || "Other",
      publication: container.publication || "",
      publisher: firstDescendantText(child(node, NS.dc, "publisher"), NS.foaf, "name"),
      place:
        firstDescendantText(node, NS.vcard, "locality") ||
        firstText(node, NS.z, "place"),
      volume: container.volume || firstText(node, NS.prism, "volume"),
      issue: container.issue || firstText(node, NS.prism, "number"),
      pages: firstText(node, NS.bib, "pages"),
      edition: firstText(node, NS.z, "edition"),
      language: firstText(node, NS.dc, "language"),
      abstract: firstText(node, NS.dcterms, "abstract"),
      accessed: firstText(node, NS.z, "accessDate"),
      citationKey: firstText(node, NS.z, "key"),
      globalId: firstText(node, NS.rf, "globalId"),
      ...ids,
      tags,
      rdfCollections,
      source: "Zotero RDF",
      metadataSource: "Zotero RDF",
    });
  }
  return records;
}

function creatorXml(creators) {
  const authors = normalizeCreators(creators).filter(
    (creator) => !creator.role || creator.role === "author",
  );
  if (!authors.length) return "";
  return `<bib:authors><rdf:Seq>${authors
    .map(
      (creator) =>
        `<rdf:li><foaf:Person>${
          creator.literal
            ? `<foaf:name>${xml(creator.literal)}</foaf:name>`
            : `<foaf:surname>${xml(creator.family)}</foaf:surname><foaf:givenName>${xml(creator.given)}</foaf:givenName>`
        }</foaf:Person></rdf:li>`,
    )
    .join("")}</rdf:Seq></bib:authors>`;
}

function identifierXml(item) {
  return [
    item.doi && `<dc:identifier>DOI ${xml(String(item.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ""))}</dc:identifier>`,
    item.isbn && `<dc:identifier>ISBN ${xml(item.isbn)}</dc:identifier>`,
    item.issn && `<dc:identifier>ISSN ${xml(item.issn)}</dc:identifier>`,
    item.url &&
      `<dc:identifier><dcterms:URI><rdf:value>${xml(item.url)}</rdf:value></dcterms:URI></dc:identifier>`,
  ]
    .filter(Boolean)
    .join("");
}

export function exportZoteroRdf(items = [], projects = []) {
  const projectById = new Map(projects.map((project) => [Number(project.id), project.name]));
  const memberships = new Map();
  const itemXml = items.map((item, index) => {
    const id = `#item_${index + 1}`;
    const zoteroType = TYPE_TO_ZOTERO[String(item.type || "").toLowerCase()] || "document";
    const className = CLASS_FROM_TYPE[zoteroType] || "Document";
    const collectionNames = [
      ...(Array.isArray(item.rdfCollections) ? item.rdfCollections : []),
      item.projectName || projectById.get(Number(item.project)),
    ].filter(Boolean);
    for (const name of new Set(collectionNames)) {
      if (!memberships.has(name)) memberships.set(name, []);
      memberships.get(name).push(id);
    }
    const container =
      item.publication || item.volume || item.issue
        ? `<dcterms:isPartOf><bib:Journal><dc:title>${xml(item.publication)}</dc:title>${
            item.volume ? `<prism:volume>${xml(item.volume)}</prism:volume>` : ""
          }${item.issue ? `<prism:number>${xml(item.issue)}</prism:number>` : ""}</bib:Journal></dcterms:isPartOf>`
        : "";
    return `<bib:${className} rdf:about="${id}">
      <z:itemType>${xml(zoteroType)}</z:itemType>
      <dc:title>${xml(item.title || item.original || "Untitled")}</dc:title>
      ${item.shortTitle ? `<z:shortTitle>${xml(item.shortTitle)}</z:shortTitle>` : ""}
      ${creatorXml(item.creators?.length ? item.creators : normalizeCreators([], item.authors))}
      ${item.date || item.year ? `<dc:date>${xml(item.date || item.year)}</dc:date>` : ""}
      ${item.abstract ? `<dcterms:abstract>${xml(item.abstract)}</dcterms:abstract>` : ""}
      ${container}
      ${item.pages ? `<bib:pages>${xml(item.pages)}</bib:pages>` : ""}
      ${
        item.publisher
          ? `<dc:publisher><foaf:Organization><foaf:name>${xml(item.publisher)}</foaf:name></foaf:Organization></dc:publisher>`
          : ""
      }
      ${item.place ? `<z:place>${xml(item.place)}</z:place>` : ""}
      ${item.edition ? `<z:edition>${xml(item.edition)}</z:edition>` : ""}
      ${item.language ? `<dc:language>${xml(item.language)}</dc:language>` : ""}
      ${item.accessed ? `<z:accessDate>${xml(item.accessed)}</z:accessDate>` : ""}
      ${item.citationKey ? `<z:key>${xml(item.citationKey)}</z:key>` : ""}
      ${item.globalId ? `<rf:globalId>${xml(item.globalId)}</rf:globalId>` : ""}
      ${identifierXml(item)}
      ${(item.tags || []).map((tag) => `<dc:subject>${xml(tag)}</dc:subject>`).join("")}
    </bib:${className}>`;
  });
  const collectionXml = [...memberships.entries()]
    .map(
      ([name, ids], index) =>
        `<z:Collection rdf:about="#collection_${index + 1}"><dc:title>${xml(name)}</dc:title>${[
          ...new Set(ids),
        ]
          .map((id) => `<dcterms:hasPart rdf:resource="${id}"/>`)
          .join("")}</z:Collection>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="${NS.rdf}" xmlns:bib="${NS.bib}" xmlns:dc="${NS.dc}" xmlns:dcterms="${NS.dcterms}" xmlns:prism="${NS.prism}" xmlns:foaf="${NS.foaf}" xmlns:vcard="${NS.vcard}" xmlns:z="${NS.z}" xmlns:rf="${NS.rf}">
${itemXml.join("\n")}
${collectionXml}
</rdf:RDF>`;
}
