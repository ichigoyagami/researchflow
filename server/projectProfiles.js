import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { findDuplicateSource } from "./bulkImport.js";
import {
  attachmentsDir,
  db,
  insertSource,
  projectRows,
  sourceFromRow,
  sourceRows,
} from "./db.js";
import { sourceGlobalId } from "./portableCitations.js";

export const PROJECT_PROFILE_FORMAT = "researchflow-profile";
export const PROJECT_PROFILE_SCHEMA_VERSION = 1;

const MAX_PROJECTS = 1_000;
const MAX_SOURCES = 10_000;
const MAX_NOTES = 25_000;
const MAX_ATTACHMENTS = 5_000;
const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 500 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;

const clean = (value, limit = 2_000) =>
  String(value ?? "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, limit);

const safeArray = (value, limit = 1_000) =>
  Array.isArray(value) ? value.slice(0, limit) : [];

const sha256 = (buffer) =>
  crypto.createHash("sha256").update(buffer).digest("hex");

const portableProjectId = (value) => {
  const candidate = clean(value, 180).toLowerCase();
  if (/^rfp:[a-z0-9][a-z0-9:._-]{5,175}$/.test(candidate)) return candidate;
  return `rfp:${crypto.randomUUID()}`;
};

const safeFilename = (value, fallback = "ResearchFlow-Profile") => {
  const result = clean(value, 100)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  return result || fallback;
};

const ensureProjectGlobalId = (project) => {
  const existing = clean(project?.global_id || project?.globalId, 180).toLowerCase();
  if (existing) return existing;
  const globalId = portableProjectId();
  db.prepare("UPDATE projects SET global_id=? WHERE id=?").run(globalId, project.id);
  return globalId;
};

const ensureSourceGlobalId = (source) => {
  const existing = sourceGlobalId(source);
  if (existing) return existing;
  const globalId = `rfid:uuid:${crypto.randomUUID()}`;
  db.prepare("UPDATE sources SET global_id=? WHERE id=?").run(globalId, source.id);
  return globalId;
};

const serialiseProject = (project) => ({
  globalId: ensureProjectGlobalId(project),
  name: clean(project.name, 300) || "Imported project",
  description: clean(project.description, 20_000),
  icon: clean(project.icon, 20) || "✦",
  color: /^#[0-9a-f]{6}$/i.test(project.color || "")
    ? project.color
    : "#6558d9",
  progress: Math.max(0, Math.min(100, Number(project.progress) || 0)),
  due: clean(project.due, 60),
  createdAt: clean(project.created_at, 80),
  updatedAt: clean(project.updated_at, 80),
});

const serialiseSource = (source, projectGlobalId = "") => ({
  globalId: ensureSourceGlobalId(source),
  projectGlobalId,
  title: clean(source.title, 2_000),
  authors: clean(source.authors, 2_000),
  creators: safeArray(source.creators, 250),
  year: clean(source.year, 40),
  date: clean(source.date, 80),
  type: clean(source.type, 120) || "Other",
  publication: clean(source.publication, 1_000),
  status: clean(source.status, 120) || "Inbox",
  progress: Math.max(0, Math.min(100, Number(source.progress) || 0)),
  rating: Math.max(0, Math.min(5, Number(source.rating) || 0)),
  doi: clean(source.doi, 500),
  isbn: clean(source.isbn, 100),
  url: clean(source.url, 4_000),
  abstract: clean(source.abstract, 200_000),
  tags: safeArray(source.tags, 2_000).map((tag) => clean(tag, 300)).filter(Boolean),
  evidence: safeArray(source.evidence, 5_000),
  verificationNotes: safeArray(source.verificationNotes, 1_000),
  metadataSource: clean(source.metadata_source || source.metadataSource, 500),
  originalReference: clean(source.original_reference || source.originalReference, 20_000),
  complete: Math.max(0, Math.min(100, Number(source.complete) || 0)),
  favorite: Boolean(source.favorite),
  publisher: clean(source.publisher, 1_000),
  volume: clean(source.volume, 100),
  issue: clean(source.issue, 100),
  pages: clean(source.pages, 200),
  edition: clean(source.edition, 200),
  language: clean(source.language, 100),
  accessed: clean(source.accessed, 80),
  shortTitle: clean(source.shortTitle || source.short_title, 1_000),
  issn: clean(source.issn, 200),
  place: clean(source.place, 500),
  articleNumber: clean(source.articleNumber || source.article_number, 200),
  citationKey: clean(source.citationKey || source.citation_key, 300),
  createdAt: clean(source.created_at, 80),
  updatedAt: clean(source.updated_at, 80),
});

const profileRows = ({ scope, projectId }) => {
  const allProjects = projectRows();
  const selectedProjects = scope === "project"
    ? allProjects.filter((project) => Number(project.id) === Number(projectId))
    : allProjects;
  if (scope === "project" && !selectedProjects.length) {
    const error = new Error("The selected project no longer exists");
    error.code = "PROFILE_PROJECT_NOT_FOUND";
    throw error;
  }

  const projectGlobalIds = new Map(
    selectedProjects.map((project) => [
      Number(project.id),
      ensureProjectGlobalId(project),
    ]),
  );
  const sources = sourceRows().filter((source) =>
    scope === "project"
      ? Number(source.project) === Number(projectId)
      : true,
  );
  const sourceGlobalIds = new Map(
    sources.map((source) => [Number(source.id), ensureSourceGlobalId(source)]),
  );
  const sourceIds = new Set(sources.map((source) => Number(source.id)));
  const projectIds = new Set(selectedProjects.map((project) => Number(project.id)));
  const notes = db
    .prepare("SELECT * FROM notes ORDER BY created_at,id")
    .all()
    .filter((note) =>
      scope === "all"
        ? (!note.source_id || sourceIds.has(Number(note.source_id))) &&
          (!note.project_id || projectIds.has(Number(note.project_id)))
        : sourceIds.has(Number(note.source_id)) ||
          projectIds.has(Number(note.project_id)),
    );
  const attachments = sources.length
    ? db
        .prepare("SELECT * FROM attachments ORDER BY created_at,id")
        .all()
        .filter((attachment) => sourceIds.has(Number(attachment.source_id)))
    : [];
  const relations = sources.length
    ? db
        .prepare("SELECT * FROM source_relations ORDER BY created_at,source_id,related_source_id")
        .all()
        .filter(
          (relation) =>
            sourceIds.has(Number(relation.source_id)) &&
            sourceIds.has(Number(relation.related_source_id)),
        )
    : [];

  return {
    projects: selectedProjects.map(serialiseProject),
    sources: sources.map((source) =>
      serialiseSource(source, projectGlobalIds.get(Number(source.project)) || ""),
    ),
    notes: notes.map((note) => ({
      title: clean(note.title, 2_000),
      body: clean(note.body, 500_000),
      kind: clean(note.kind, 200) || "Standalone note",
      sourceGlobalId: sourceGlobalIds.get(Number(note.source_id)) || "",
      projectGlobalId: projectGlobalIds.get(Number(note.project_id)) || "",
      createdAt: clean(note.created_at, 80),
      updatedAt: clean(note.updated_at, 80),
    })),
    attachments,
    relations: relations.map((relation) => ({
      sourceGlobalId: sourceGlobalIds.get(Number(relation.source_id)) || "",
      relatedSourceGlobalId:
        sourceGlobalIds.get(Number(relation.related_source_id)) || "",
    })),
    sourceGlobalIds,
  };
};

export async function createProjectProfileArchive({
  scope = "all",
  projectId = null,
  appVersion = "",
} = {}) {
  const selectedScope = scope === "project" ? "project" : "all";
  const rows = profileRows({ scope: selectedScope, projectId });
  const zip = new JSZip();
  const warnings = [];
  const attachmentRecords = [];

  rows.attachments.forEach((attachment, index) => {
    const sourceGlobalId = rows.sourceGlobalIds.get(Number(attachment.source_id));
    const filePath = path.join(attachmentsDir, attachment.stored_name);
    if (!sourceGlobalId || !fs.existsSync(filePath)) {
      warnings.push(`Attachment “${attachment.original_name}” was listed but its local file was missing.`);
      return;
    }
    const buffer = fs.readFileSync(filePath);
    const extension = path.extname(attachment.original_name).toLowerCase().slice(0, 12);
    const archivePath = `attachments/${String(index + 1).padStart(5, "0")}${extension}`;
    zip.file(archivePath, buffer, { binary: true, compression: "DEFLATE" });
    attachmentRecords.push({
      sourceGlobalId,
      originalName: safeFilename(attachment.original_name, "attachment"),
      mimeType: clean(attachment.mime_type, 300) || "application/octet-stream",
      sizeBytes: buffer.length,
      sha256: sha256(buffer),
      archivePath,
      createdAt: clean(attachment.created_at, 80),
    });
  });

  const selectedName =
    selectedScope === "project"
      ? rows.projects[0]?.name || "Project"
      : "Complete Library";
  const manifest = {
    format: PROJECT_PROFILE_FORMAT,
    schemaVersion: PROJECT_PROFILE_SCHEMA_VERSION,
    appVersion: clean(appVersion, 40),
    exportedAt: new Date().toISOString(),
    scope: selectedScope,
    name: selectedName,
    privacy: {
      includesTrash: false,
      includesSecureKeys: false,
      includesConnectorTokens: false,
    },
    projects: rows.projects,
    sources: rows.sources,
    notes: rows.notes,
    relations: rows.relations,
    attachments: attachmentRecords,
    warnings,
    counts: {
      projects: rows.projects.length,
      sources: rows.sources.length,
      notes: rows.notes.length,
      relations: rows.relations.length,
      attachments: attachmentRecords.length,
    },
  };
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  zip.file(
    "README.txt",
    [
      "ResearchFlow portable profile",
      "",
      `Name: ${selectedName}`,
      `Exported: ${manifest.exportedAt}`,
      `Projects: ${manifest.counts.projects}`,
      `Sources: ${manifest.counts.sources}`,
      `Notes: ${manifest.counts.notes}`,
      `Attachments: ${manifest.counts.attachments}`,
      "",
      "Import this .rfprofile file from ResearchFlow > Projects > Import profile.",
      "Trash, API keys, browser tokens, and other private connector settings are not included.",
    ].join("\r\n"),
  );
  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    platform: "DOS",
  });
  const filename = `${safeFilename(selectedName)}-${new Date().toISOString().slice(0, 10)}.rfprofile`;
  return { buffer, filename, manifest };
}

const checkManifest = (manifest) => {
  if (!manifest || manifest.format !== PROJECT_PROFILE_FORMAT) {
    throw new Error("This is not a ResearchFlow project profile");
  }
  if (Number(manifest.schemaVersion) !== PROJECT_PROFILE_SCHEMA_VERSION) {
    throw new Error(
      Number(manifest.schemaVersion) > PROJECT_PROFILE_SCHEMA_VERSION
        ? "This profile was created by a newer ResearchFlow version"
        : "This ResearchFlow profile format is no longer supported",
    );
  }
  const limits = [
    [manifest.projects, MAX_PROJECTS, "projects"],
    [manifest.sources, MAX_SOURCES, "sources"],
    [manifest.notes, MAX_NOTES, "notes"],
    [manifest.attachments, MAX_ATTACHMENTS, "attachments"],
  ];
  for (const [items, limit, label] of limits) {
    if (!Array.isArray(items)) throw new Error(`The profile has no valid ${label} list`);
    if (items.length > limit) throw new Error(`The profile contains too many ${label}`);
  }
  if (!Array.isArray(manifest.relations)) manifest.relations = [];
};

const readProfileArchive = async (buffer) => {
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true, createFolders: false });
  const manifestEntry = zip.file("manifest.json");
  if (!manifestEntry) throw new Error("The profile manifest is missing");
  const declaredManifestSize = Number(manifestEntry?._data?.uncompressedSize || 0);
  if (declaredManifestSize > MAX_MANIFEST_BYTES) throw new Error("The profile manifest is too large");
  const manifestText = await manifestEntry.async("string");
  if (Buffer.byteLength(manifestText, "utf8") > MAX_MANIFEST_BYTES)
    throw new Error("The profile manifest is too large");
  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch {
    throw new Error("The profile manifest is not valid JSON");
  }
  checkManifest(manifest);

  let totalBytes = 0;
  const attachments = [];
  for (const record of manifest.attachments) {
    const archivePath = clean(record?.archivePath, 500).replace(/\\/g, "/");
    if (!/^attachments\/[a-z0-9._/-]+$/i.test(archivePath) || archivePath.includes(".."))
      throw new Error("The profile contains an unsafe attachment path");
    const entry = zip.file(archivePath);
    if (!entry) throw new Error(`A profile attachment is missing: ${archivePath}`);
    const declaredSize = Number(entry?._data?.uncompressedSize || record?.sizeBytes || 0);
    if (declaredSize > MAX_ATTACHMENT_BYTES)
      throw new Error(`Attachment “${clean(record?.originalName, 240)}” exceeds the 100 MB limit`);
    totalBytes += Math.max(0, declaredSize);
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES)
      throw new Error("The profile contains more than 500 MB of attachment data");
    const attachmentBuffer = await entry.async("nodebuffer");
    if (attachmentBuffer.length > MAX_ATTACHMENT_BYTES)
      throw new Error(`Attachment “${clean(record?.originalName, 240)}” exceeds the 100 MB limit`);
    const expectedHash = clean(record?.sha256, 80).toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedHash) || sha256(attachmentBuffer) !== expectedHash)
      throw new Error(`Attachment “${clean(record?.originalName, 240)}” failed its integrity check`);
    attachments.push({ record, buffer: attachmentBuffer });
  }
  return { manifest, attachments };
};

const findProject = (globalId) =>
  db.prepare("SELECT * FROM projects WHERE global_id=?").get(globalId);

const attachmentAlreadyExists = (sourceId, record, buffer) => {
  const candidates = db
    .prepare("SELECT * FROM attachments WHERE source_id=? AND original_name=? AND size_bytes=?")
    .all(sourceId, clean(record.originalName, 240), buffer.length);
  return candidates.some((candidate) => {
    const candidatePath = path.join(attachmentsDir, candidate.stored_name);
    if (!fs.existsSync(candidatePath)) return false;
    return sha256(fs.readFileSync(candidatePath)) === clean(record.sha256, 80).toLowerCase();
  });
};

export async function importProjectProfileArchive(buffer) {
  const { manifest, attachments } = await readProfileArchive(buffer);
  const report = {
    profileName: clean(manifest.name, 300) || "ResearchFlow profile",
    scope: manifest.scope === "project" ? "project" : "all",
    projectsCreated: 0,
    projectsMatched: 0,
    sourcesAdded: 0,
    sourcesReused: 0,
    sourcesInTrash: 0,
    projectConflicts: 0,
    notesAdded: 0,
    notesSkipped: 0,
    attachmentsAdded: 0,
    attachmentsSkipped: 0,
    relationsAdded: 0,
    selectedProjectId: null,
    warnings: safeArray(manifest.warnings, 100).map((warning) => clean(warning, 1_000)),
  };
  const writtenFiles = [];
  try {
    db.transaction(() => {
      const projectIdMap = new Map();
      for (const project of manifest.projects) {
        const globalId = portableProjectId(project?.globalId);
        let saved = findProject(globalId);
        if (saved) {
          report.projectsMatched += 1;
        } else {
          const result = db
            .prepare(
              "INSERT INTO projects(global_id,name,description,icon,color,progress,due) VALUES(?,?,?,?,?,?,?)",
            )
            .run(
              globalId,
              clean(project?.name, 300) || "Imported project",
              clean(project?.description, 20_000),
              clean(project?.icon, 20) || "✦",
              /^#[0-9a-f]{6}$/i.test(project?.color || "") ? project.color : "#6558d9",
              Math.max(0, Math.min(100, Number(project?.progress) || 0)),
              clean(project?.due, 60),
            );
          saved = db.prepare("SELECT * FROM projects WHERE id=?").get(result.lastInsertRowid);
          report.projectsCreated += 1;
        }
        projectIdMap.set(globalId, Number(saved.id));
        if (!report.selectedProjectId) report.selectedProjectId = Number(saved.id);
      }

      const sourceIdMap = new Map();
      const knownSources = [...sourceRows(), ...sourceRows({ trash: true })];
      for (const source of manifest.sources) {
        const globalId = sourceGlobalId(source) || `rfid:uuid:${crypto.randomUUID()}`;
        const projectGlobalId = clean(source?.projectGlobalId, 180).toLowerCase();
        const projectId = projectIdMap.get(projectGlobalId) || null;
        const candidate = {
          ...source,
          globalId,
          project: projectId,
          title: clean(source?.title, 2_000),
          creators: safeArray(source?.creators, 250),
          tags: safeArray(source?.tags, 2_000),
          evidence: safeArray(source?.evidence, 5_000),
          verificationNotes: safeArray(source?.verificationNotes, 1_000),
        };
        const duplicate = findDuplicateSource(candidate, knownSources);
        if (duplicate?.source?.deleted_at || duplicate?.source?.deletedAt || duplicate?.source?.trashed) {
          report.sourcesInTrash += 1;
          report.warnings.push(`“${clean(source?.title, 300) || "Untitled source"}” was not imported because a matching source is in Trash.`);
          continue;
        }
        if (duplicate?.source) {
          const existing = duplicate.source;
          sourceIdMap.set(globalId, Number(existing.id));
          report.sourcesReused += 1;
          if (projectId && !existing.project) {
            db.prepare("UPDATE sources SET project_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(projectId, existing.id);
            existing.project = projectId;
          } else if (projectId && Number(existing.project) !== Number(projectId)) {
            report.projectConflicts += 1;
            report.warnings.push(`“${clean(source?.title, 300)}” already belongs to another local project and was not moved.`);
          }
          continue;
        }
        const saved = insertSource(candidate);
        knownSources.push(saved);
        sourceIdMap.set(globalId, Number(saved.id));
        report.sourcesAdded += 1;
      }

      for (const note of manifest.notes) {
        const sourceId = sourceIdMap.get(sourceGlobalId({ globalId: note?.sourceGlobalId })) || null;
        const projectId = projectIdMap.get(clean(note?.projectGlobalId, 180).toLowerCase()) || null;
        if (note?.sourceGlobalId && !sourceId) {
          report.notesSkipped += 1;
          continue;
        }
        if (note?.projectGlobalId && !projectId) {
          report.notesSkipped += 1;
          continue;
        }
        const title = clean(note?.title, 2_000) || "Imported note";
        const body = clean(note?.body, 500_000);
        const kind = clean(note?.kind, 200) || "Standalone note";
        const duplicate = db
          .prepare(
            "SELECT 1 FROM notes WHERE COALESCE(source_id,0)=COALESCE(?,0) AND COALESCE(project_id,0)=COALESCE(?,0) AND title=? AND body=? AND kind=? LIMIT 1",
          )
          .get(sourceId, projectId, title, body, kind);
        if (duplicate) {
          report.notesSkipped += 1;
          continue;
        }
        db.prepare("INSERT INTO notes(title,body,kind,source_id,project_id) VALUES(?,?,?,?,?)").run(title, body, kind, sourceId, projectId);
        report.notesAdded += 1;
      }

      for (const attachment of attachments) {
        const globalId = sourceGlobalId({ globalId: attachment.record?.sourceGlobalId });
        const sourceId = sourceIdMap.get(globalId);
        if (!sourceId) {
          report.attachmentsSkipped += 1;
          continue;
        }
        if (attachmentAlreadyExists(sourceId, attachment.record, attachment.buffer)) {
          report.attachmentsSkipped += 1;
          continue;
        }
        const originalName = safeFilename(attachment.record?.originalName, "attachment").slice(0, 240);
        const extension = path.extname(originalName).toLowerCase().slice(0, 12);
        const storedName = `${crypto.randomUUID()}${extension}`;
        const targetPath = path.join(attachmentsDir, storedName);
        fs.writeFileSync(targetPath, attachment.buffer, { flag: "wx" });
        writtenFiles.push(targetPath);
        db.prepare(
          "INSERT INTO attachments(source_id,original_name,stored_name,mime_type,size_bytes) VALUES(?,?,?,?,?)",
        ).run(
          sourceId,
          originalName,
          storedName,
          clean(attachment.record?.mimeType, 300) || "application/octet-stream",
          attachment.buffer.length,
        );
        report.attachmentsAdded += 1;
      }

      for (const relation of manifest.relations) {
        const sourceId = sourceIdMap.get(sourceGlobalId({ globalId: relation?.sourceGlobalId }));
        const relatedId = sourceIdMap.get(sourceGlobalId({ globalId: relation?.relatedSourceGlobalId }));
        if (!sourceId || !relatedId || sourceId === relatedId) continue;
        const first = Math.min(sourceId, relatedId);
        const second = Math.max(sourceId, relatedId);
        const result = db
          .prepare("INSERT OR IGNORE INTO source_relations(source_id,related_source_id) VALUES(?,?)")
          .run(first, second);
        report.relationsAdded += result.changes;
      }
    })();
  } catch (error) {
    writtenFiles.forEach((filePath) => {
      try {
        fs.unlinkSync(filePath);
      } catch {}
    });
    throw error;
  }
  return report;
}
