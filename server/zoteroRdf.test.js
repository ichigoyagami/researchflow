import test from "node:test";
import assert from "node:assert/strict";
import { exportZoteroRdf, parseZoteroRdf } from "./zoteroRdf.js";

const sample = `<?xml version="1.0"?>
<rdf:RDF
 xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
 xmlns:bib="http://purl.org/net/biblio#"
 xmlns:dc="http://purl.org/dc/elements/1.1/"
 xmlns:dcterms="http://purl.org/dc/terms/"
 xmlns:prism="http://prismstandard.org/namespaces/1.2/basic/"
 xmlns:foaf="http://xmlns.com/foaf/0.1/"
 xmlns:z="http://www.zotero.org/namespaces/export#">
 <bib:Article rdf:about="#item_1">
  <z:itemType>journalArticle</z:itemType>
  <dc:title>Administrative burden and access</dc:title>
  <bib:authors><rdf:Seq>
   <rdf:li><foaf:Person><foaf:surname>Bisaillon</foaf:surname><foaf:givenName>Laura</foaf:givenName></foaf:Person></rdf:li>
   <rdf:li><foaf:Person><foaf:surname>Rankin</foaf:surname><foaf:givenName>Janet</foaf:givenName></foaf:Person></rdf:li>
  </rdf:Seq></bib:authors>
  <dc:date>2013</dc:date>
  <dcterms:abstract>Evidence about administrative processes.</dcterms:abstract>
  <dcterms:isPartOf><bib:Journal><dc:title>Critical Social Policy</dc:title><prism:volume>33</prism:volume><prism:number>2</prism:number></bib:Journal></dcterms:isPartOf>
  <bib:pages>184-203</bib:pages>
  <dc:identifier>DOI 10.1000/example</dc:identifier>
  <dc:subject>policy</dc:subject>
 </bib:Article>
 <z:Collection rdf:about="#collection_1">
  <dc:title>UKRI</dc:title>
  <dcterms:hasPart rdf:resource="#item_1"/>
 </z:Collection>
</rdf:RDF>`;

test("imports structured Zotero RDF creators, metadata, tags, and collections", () => {
  const [reference] = parseZoteroRdf(sample);
  assert.equal(reference.title, "Administrative burden and access");
  assert.equal(reference.type, "Journal Article");
  assert.equal(reference.creators.length, 2);
  assert.equal(reference.creators[0].family, "Bisaillon");
  assert.equal(reference.authors, "Bisaillon, Laura; Rankin, Janet");
  assert.equal(reference.publication, "Critical Social Policy");
  assert.equal(reference.volume, "33");
  assert.equal(reference.issue, "2");
  assert.equal(reference.pages, "184-203");
  assert.equal(reference.doi, "10.1000/example");
  assert.deepEqual(reference.tags, ["policy"]);
  assert.deepEqual(reference.rdfCollections, ["UKRI"]);
});

test("exports Zotero RDF that round-trips core metadata and projects", () => {
  const rdf = exportZoteroRdf(
    [
      {
        id: 4,
        globalId: "rfid:shared-book-4",
        title: "Human-centered AI",
        type: "Book",
        creators: [{ given: "Ben", family: "Shneiderman", role: "author" }],
        year: "2022",
        publisher: "Oxford University Press",
        isbn: "9780192845290",
        tags: ["AI"],
        project: 8,
      },
    ],
    [{ id: 8, name: "Thesis" }],
  );
  const [roundTrip] = parseZoteroRdf(rdf);
  assert.equal(roundTrip.title, "Human-centered AI");
  assert.equal(roundTrip.globalId, "rfid:shared-book-4");
  assert.equal(roundTrip.type, "Book");
  assert.equal(roundTrip.creators[0].family, "Shneiderman");
  assert.equal(roundTrip.isbn, "9780192845290");
  assert.deepEqual(roundTrip.rdfCollections, ["Thesis"]);
});

test("rejects RDF entity declarations", () => {
  assert.throws(
    () =>
      parseZoteroRdf(
        `<!DOCTYPE rdf:RDF [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">&xxe;</rdf:RDF>`,
      ),
    /DTD or entity declaration/,
  );
});
