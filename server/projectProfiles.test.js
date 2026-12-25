import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "researchflow-profile-"));
process.env.RESEARCHFLOW_DATA_DIR = testDataDir;

const { attachmentsDir, db, insertSource, projectRows, sourceRows } = await import("./db.js");
const {
  createProjectProfileArchive,
  importProjectProfileArchive,
  PROJECT_PROFILE_FORMAT,
} = await import("./projectProfiles.js");

after(() => {
  db.close();
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

test("project profiles round-trip projects, sources, notes, relations and attachments", async () => {
  const projectResult = db
    .prepare(
      "INSERT INTO projects(global_id,name,description,icon,color,progress,due) VALUES(?,?,?,?,?,?,?)",
    )
    .run(
      "rfp:test-project",
      "Portable evidence review",
      "A project that can move between users.",
      "◈",
      "#6558d9",
      45,
      "2027-01-15",
    );
  const projectId = Number(projectResult.lastInsertRowid);
  const first = insertSource({
    project: projectId,
    globalId: "rfid:test-source-one",
    title: "Portable citation identities in shared documents",
    authors: "Smith, Jane",
    year: "2025",
    doi: "10.1000/profile-one",
    tags: ["shared"],
    evidence: [{ page: "4", text: "Portable fields are required." }],
  });
  const second = insertSource({
    project: projectId,
    globalId: "rfid:test-source-two",
    title: "Project profile exchange for research teams",
    authors: "Rahman, Rifat",
    year: "2026",
  });
  db.prepare(
    "INSERT INTO notes(title,body,kind,source_id,project_id) VALUES(?,?,?,?,?)",
  ).run("Review note", "Check the methods section.", "Source note", first.id, projectId);
  db.prepare(
    "INSERT INTO source_relations(source_id,related_source_id) VALUES(?,?)",
  ).run(Math.min(first.id, second.id), Math.max(first.id, second.id));
  const storedName = "test-attachment.txt";
  const attachmentBody = Buffer.from("portable attachment", "utf8");
  fs.writeFileSync(path.join(attachmentsDir, storedName), attachmentBody);
  db.prepare(
    "INSERT INTO attachments(source_id,original_name,stored_name,mime_type,size_bytes) VALUES(?,?,?,?,?)",
  ).run(first.id, "evidence.txt", storedName, "text/plain", attachmentBody.length);

  const archive = await createProjectProfileArchive({
    scope: "project",
    projectId,
    appVersion: "test",
  });
  assert.equal(archive.buffer.subarray(0, 2).toString("ascii"), "PK");
  assert.equal(archive.manifest.format, PROJECT_PROFILE_FORMAT);
  assert.deepEqual(archive.manifest.counts, {
    projects: 1,
    sources: 2,
    notes: 1,
    relations: 1,
    attachments: 1,
  });
  assert.equal(archive.manifest.privacy.includesSecureKeys, false);

  db.exec(`
    DELETE FROM source_relations;
    DELETE FROM notes;
    DELETE FROM attachments;
    DELETE FROM sources;
    DELETE FROM projects;
  `);
  fs.rmSync(attachmentsDir, { recursive: true, force: true });
  fs.mkdirSync(attachmentsDir, { recursive: true });

  const imported = await importProjectProfileArchive(archive.buffer);
  assert.equal(imported.projectsCreated, 1);
  assert.equal(imported.sourcesAdded, 2);
  assert.equal(imported.notesAdded, 1);
  assert.equal(imported.attachmentsAdded, 1);
  assert.equal(imported.relationsAdded, 1);
  assert.equal(projectRows().length, 1);
  assert.equal(sourceRows().length, 2);

  const merged = await importProjectProfileArchive(archive.buffer);
  assert.equal(merged.projectsCreated, 0);
  assert.equal(merged.projectsMatched, 1);
  assert.equal(merged.sourcesAdded, 0);
  assert.equal(merged.sourcesReused, 2);
  assert.equal(merged.notesSkipped, 1);
  assert.equal(merged.attachmentsSkipped, 1);
  assert.equal(projectRows().length, 1);
  assert.equal(sourceRows().length, 2);
});

test("profile import rejects ordinary zip files", async () => {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("readme.txt", "not a ResearchFlow profile");
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  await assert.rejects(
    () => importProjectProfileArchive(buffer),
    /profile manifest is missing/i,
  );
});
