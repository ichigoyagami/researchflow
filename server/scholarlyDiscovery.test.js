import test from "node:test";
import assert from "node:assert/strict";
import {
  buildScholarlyQuery,
  discoverScholarlySources,
} from "./scholarlyDiscovery.js";

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
});

test("scholarly discovery builds a focused query from a substantive claim", () => {
  const query = buildScholarlyQuery(
    "Generative artificial intelligence can alter creative decision-making and professional authorship.",
    "How should ethical AI be integrated into creative production?",
  );
  assert.match(query, /generative|artificial|intelligence/);
  assert.match(query, /ethical|creative/);
  assert.ok(query.split(" ").length <= 12);
});

test("Crossref and DataCite results are normalised, ranked, and marked when already saved", async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes("crossref.org")) {
      return jsonResponse({
        message: {
          items: [
            {
              DOI: "10.1234/ethical-ai",
              title: ["Ethical artificial intelligence in creative production"],
              author: [{ given: "Amina", family: "Khan" }],
              published: { "date-parts": [[2025, 4, 2]] },
              type: "journal-article",
              "container-title": ["Journal of Creative AI"],
              URL: "https://doi.org/10.1234/ethical-ai",
              abstract: "<jats:p>Human oversight supports ethical creative decision-making.</jats:p>",
              "is-referenced-by-count": 12,
            },
          ],
        },
      });
    }
    return jsonResponse({
      data: [
        {
          id: "10.5678/thesis-ai",
          attributes: {
            doi: "10.5678/thesis-ai",
            titles: [{ title: "Human-centred AI for digital creative practice" }],
            creators: [{ givenName: "Lee", familyName: "Morgan", name: "Morgan, Lee" }],
            publicationYear: 2024,
            types: { resourceTypeGeneral: "Dissertation", resourceType: "PhD thesis" },
            publisher: "Example University",
            descriptions: [{ descriptionType: "Abstract", description: "A thesis on human oversight and authorship in creative AI." }],
            url: "https://example.edu/thesis-ai",
            subjects: [{ subject: "creative artificial intelligence" }],
          },
        },
      ],
    });
  };
  const found = await discoverScholarlySources({
    claim: "Ethical artificial intelligence requires human oversight in creative production and authorship decisions.",
    researchQuestion: "How can ethical AI support digital creative practice?",
    existingSources: [{ id: 41, doi: "10.1234/ethical-ai", title: "Saved title" }],
    fetchImpl,
    useCache: false,
  });
  assert.equal(found.providers.every((provider) => provider.ok), true);
  assert.equal(found.results.length, 2);
  assert.equal(found.results.some((item) => item.title.includes("Ethical artificial intelligence")), true);
  assert.equal(found.results.find((item) => item.doi === "10.1234/ethical-ai").inLibrarySourceId, 41);
  assert.equal(found.results.find((item) => item.doi === "10.5678/thesis-ai").type, "Thesis / dissertation");
  assert.match(found.results.find((item) => item.doi === "10.1234/ethical-ai").importRecord.verificationNotes[0].detail, /read the original work/i);
});

test("one unavailable scholarly provider does not cancel useful results from the other", async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes("crossref.org")) throw new Error("temporary timeout");
    return jsonResponse({
      data: [
        {
          id: "10.9999/open-thesis",
          attributes: {
            titles: [{ title: "Responsible AI systems" }],
            creators: [{ name: "Researcher, R" }],
            publicationYear: 2023,
            types: { resourceTypeGeneral: "Dissertation" },
          },
        },
      ],
    });
  };
  const found = await discoverScholarlySources({
    claim: "Responsible artificial intelligence systems should be evaluated for fairness and accountability.",
    fetchImpl,
    useCache: false,
  });
  assert.equal(found.results.length, 1);
  assert.equal(found.providers.find((provider) => provider.id === "crossref").ok, false);
  assert.equal(found.providers.find((provider) => provider.id === "datacite").ok, true);
});
