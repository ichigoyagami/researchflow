import test from "node:test";
import assert from "node:assert/strict";
import {
  assessDocumentSoundness,
  localSoundnessReview,
  matchLibrarySources,
} from "./soundness.js";

const source = {
  id: 12,
  title: "Generative AI feedback and student learning in higher education",
  authors: "Rahman, Z.; Smith, A.",
  creators: [{ family: "Rahman", given: "Z." }],
  year: "2025",
  publication: "Journal of Digital Education",
  abstract:
    "Structured generative AI feedback can improve formative learning when teachers verify accuracy and students retain critical judgement.",
  evidence: [
    "Students receiving structured formative feedback revised their work more effectively, but unverified automated advice introduced errors.",
  ],
  tags: ["generative AI", "formative feedback", "higher education"],
};

const proposal = `
Research problem
Generative AI feedback is increasingly used in higher education, but its effect on students' critical judgement remains uncertain. This proposal argues that structured teacher oversight can improve the educational value of automated feedback while reducing the risk of unverified advice (Rahman, 2025).

Aim and research question
The study will examine how structured generative AI feedback affects revision quality and critical judgement among undergraduate students. The research question asks whether teacher-verified AI feedback improves revision quality compared with ordinary written feedback.

Method and analysis
A mixed-method design will compare two student groups over twelve weeks. Revision scores will be analysed alongside interviews about trust, usefulness and decision making. However, self-selection and prior digital confidence may affect the findings, so these limitations will be measured and reported.

Contribution, feasibility and ethics
The study will contribute evidence for responsible assessment practice. Participants will provide informed consent, data will be anonymised, and a staged timeline will support recruitment, analysis and reporting. The results may help institutions design safer feedback guidance, although conclusions will be limited to the participating programmes.
`;

test("library matching reports the evidence basis and citation match", () => {
  const matches = matchLibrarySources(
    "Teacher-verified generative AI feedback can improve revision quality (Rahman, 2025).",
    [source],
  );
  assert.equal(matches[0].sourceId, 12);
  assert.equal(matches[0].basis, "saved evidence");
  assert.equal(matches[0].citationMatch, true);
});

test("local soundness review is document-type aware and cross-checks the Library", () => {
  const result = localSoundnessReview({
    text: proposal,
    documentType: "proposal",
    researchQuestion: "Does teacher-verified generative AI feedback improve revision quality?",
    sources: [source],
    fileName: "proposal.docx",
    libraryScope: "Project: AI education",
  });
  assert.equal(result.document.type, "proposal");
  assert.equal(result.libraryCoverage.scope, "Project: AI education");
  assert.ok(result.criteria.find((item) => item.id === "method")?.present);
  assert.ok(result.claims.some((claim) => claim.sourceMatches.some((match) => match.sourceId === 12)));
  assert.ok(result.claims.every((claim) => Number.isInteger(claim.location?.characterStart)));
  assert.equal(result.analysisCoverage.claimLimitApplied, false);
  assert.equal(result.analysisCoverage.claimsReviewed, result.citationStats.substantiveClaims);
  assert.ok(result.dimensions.every((item) => item.score >= 0 && item.score <= 100));
});

test("the local review does not silently stop after forty substantive claims", () => {
  const manyClaims = Array.from(
    { length: 55 },
    (_, index) => `Evidence statement ${index + 1} shows that structured review improves decision quality for participants.`,
  ).join("\n");
  const result = localSoundnessReview({ text: manyClaims, documentType: "report", sources: [] });
  assert.equal(result.claims.length, 55);
  assert.equal(result.analysisCoverage.claimsDetected, 55);
  assert.equal(result.analysisCoverage.allAvailableTextReviewed, true);
});

test("uncited claims without Library evidence are clearly identified", () => {
  const result = localSoundnessReview({
    text: `${proposal}\nUniversities will always eliminate assessment misconduct by adopting a single automated detector.`,
    documentType: "proposal",
    sources: [],
  });
  assert.ok(result.claims.some((claim) => claim.status === "unsupported"));
  assert.ok(result.citationStats.unsupportedClaims > 0);
});

test("soundness assessment rejects documents too short for a meaningful review", async () => {
  await assert.rejects(
    () => assessDocumentSoundness({ text: "A brief unsupported statement.", sources: [] }),
    /at least 80 words/,
  );
});

test("soundness assessment remains available without an OpenAI key", async () => {
  const result = await assessDocumentSoundness({
    text: proposal,
    documentType: "proposal",
    sources: [source],
    apiKey: "",
  });
  assert.equal(result.provider, "Local structured review");
  assert.match(result.warning, /does not.*prove/i);
});
