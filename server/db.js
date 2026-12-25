import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { creatorsToStorage, normalizeCreators } from "../shared/citations.js";
import { normalizeDoi } from "../shared/doi.js";
import { sourceGlobalId } from "./portableCitations.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir =
  process.env.RESEARCHFLOW_DATA_DIR || path.resolve(here, "../data");
fs.mkdirSync(dataDir, { recursive: true });
const dbPath=path.join(dataDir,"researchflow.db");
const backupDir=path.join(dataDir,"backups");
export const attachmentsDir=path.join(dataDir,"attachments");
fs.mkdirSync(attachmentsDir,{recursive:true});
if(fs.existsSync(dbPath)){
 fs.mkdirSync(backupDir,{recursive:true});
 const stamp=new Date().toISOString().slice(0,10);
 const backupPath=path.join(backupDir,`researchflow-${stamp}.db`);
 if(!fs.existsSync(backupPath))fs.copyFileSync(dbPath,backupPath);
 const backups=fs.readdirSync(backupDir).filter(x=>/^researchflow-\d{4}-\d{2}-\d{2}\.db$/.test(x)).sort().reverse();
 backups.slice(7).forEach(name=>fs.unlinkSync(path.join(backupDir,name)));
}
export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS projects (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 global_id TEXT NOT NULL DEFAULT '',
 name TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 icon TEXT NOT NULL DEFAULT '✦',
 color TEXT NOT NULL DEFAULT '#6558d9',
 progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
 due TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sources (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
 title TEXT NOT NULL,
 authors TEXT NOT NULL DEFAULT '',
 creators TEXT NOT NULL DEFAULT '[]',
 year TEXT NOT NULL DEFAULT '',
 date TEXT NOT NULL DEFAULT '',
 type TEXT NOT NULL DEFAULT 'Other',
 publication TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'Inbox',
 progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
 rating INTEGER NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
 doi TEXT,
 isbn TEXT,
 url TEXT,
 abstract TEXT NOT NULL DEFAULT '',
 tags TEXT NOT NULL DEFAULT '[]',
 evidence TEXT NOT NULL DEFAULT '[]',
 verification_notes TEXT NOT NULL DEFAULT '[]',
 metadata_source TEXT,
 original_reference TEXT,
 metadata_complete INTEGER NOT NULL DEFAULT 0,
 favorite INTEGER NOT NULL DEFAULT 0,
 publisher TEXT NOT NULL DEFAULT '',
 volume TEXT NOT NULL DEFAULT '',
 issue TEXT NOT NULL DEFAULT '',
 pages TEXT NOT NULL DEFAULT '',
 edition TEXT NOT NULL DEFAULT '',
 language TEXT NOT NULL DEFAULT '',
 accessed TEXT NOT NULL DEFAULT '',
 short_title TEXT NOT NULL DEFAULT '',
 issn TEXT NOT NULL DEFAULT '',
 place TEXT NOT NULL DEFAULT '',
 article_number TEXT NOT NULL DEFAULT '',
 citation_key TEXT NOT NULL DEFAULT '',
 global_id TEXT NOT NULL DEFAULT '',
 deleted_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS source_doi_unique ON sources(lower(doi)) WHERE doi IS NOT NULL AND doi <> '' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS source_isbn_unique ON sources(isbn) WHERE isbn IS NOT NULL AND isbn <> '' AND deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS notes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL,
 project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
 title TEXT NOT NULL,
 body TEXT NOT NULL DEFAULT '',
 kind TEXT NOT NULL DEFAULT 'Standalone note',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS attachments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
 original_name TEXT NOT NULL,
 stored_name TEXT NOT NULL UNIQUE,
 mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
 size_bytes INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS source_relations (
 source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
 related_source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(source_id,related_source_id),
 CHECK(source_id < related_source_id)
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
`);

const projectColumns=new Set(db.prepare("PRAGMA table_info(projects)").all().map(column=>column.name));
if(!projectColumns.has("global_id"))db.exec("ALTER TABLE projects ADD COLUMN global_id TEXT NOT NULL DEFAULT ''");
const missingProjectGlobalIds=db.prepare("SELECT id FROM projects WHERE global_id IS NULL OR global_id='' ").all();
const saveProjectGlobalId=db.prepare("UPDATE projects SET global_id=? WHERE id=?");
for(const project of missingProjectGlobalIds)saveProjectGlobalId.run(`rfp:${crypto.randomUUID()}`,project.id);
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS project_global_id_unique ON projects(global_id) WHERE global_id <> ''");

const sourceColumns=new Set(db.prepare("PRAGMA table_info(sources)").all().map(column=>column.name));
for(const [name,definition] of Object.entries({
 publisher:"TEXT NOT NULL DEFAULT ''",
 volume:"TEXT NOT NULL DEFAULT ''",
 issue:"TEXT NOT NULL DEFAULT ''",
 pages:"TEXT NOT NULL DEFAULT ''",
 edition:"TEXT NOT NULL DEFAULT ''",
 language:"TEXT NOT NULL DEFAULT ''",
 citation_key:"TEXT NOT NULL DEFAULT ''",
 verification_notes:"TEXT NOT NULL DEFAULT '[]'",
 creators:"TEXT NOT NULL DEFAULT '[]'",
 date:"TEXT NOT NULL DEFAULT ''",
 accessed:"TEXT NOT NULL DEFAULT ''",
 short_title:"TEXT NOT NULL DEFAULT ''",
 issn:"TEXT NOT NULL DEFAULT ''",
 place:"TEXT NOT NULL DEFAULT ''",
 article_number:"TEXT NOT NULL DEFAULT ''",
 global_id:"TEXT NOT NULL DEFAULT ''",
})){
 if(!sourceColumns.has(name))db.exec(`ALTER TABLE sources ADD COLUMN ${name} ${definition}`);
}

const missingGlobalIds = db
  .prepare("SELECT * FROM sources WHERE global_id IS NULL OR global_id='' ")
  .all();
const saveGlobalId = db.prepare("UPDATE sources SET global_id=? WHERE id=?");
for (const source of missingGlobalIds) {
  const globalId = sourceGlobalId(source);
  if (globalId) saveGlobalId.run(globalId, source.id);
}

const parseArray = (value) => {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
const parse = (row) =>
  row
    ? {
        ...row,
        project: row.project_id,
        tags: parseArray(row.tags),
        evidence: parseArray(row.evidence),
        verificationNotes: parseArray(row.verification_notes),
        creators: normalizeCreators(parseArray(row.creators), row.authors),
        complete: row.metadata_complete,
        citationKey: row.citation_key || "",
        globalId: row.global_id || sourceGlobalId(row),
        shortTitle: row.short_title || "",
        articleNumber: row.article_number || "",
        favorite: Boolean(row.favorite),
        added: row.created_at,
        attachmentCount: Number(row.attachment_count || 0),
        noteCount: Number(row.note_count || 0),
        relatedCount: Number(row.related_count || 0),
      }
    : row;
export const sourceFromRow = parse;
export function projectRows() {
  return db
    .prepare(
      `SELECT p.*,COUNT(s.id) sources FROM projects p LEFT JOIN sources s ON s.project_id=p.id AND s.deleted_at IS NULL GROUP BY p.id ORDER BY p.updated_at DESC`,
    )
    .all()
    .map((project)=>({
      ...project,
      globalId:project.global_id,
    }));
}
export function sourceRows({ trash = false } = {}) {
  const rows=db
    .prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM attachments a WHERE a.source_id=s.id) attachment_count,
        (SELECT COUNT(*) FROM notes n WHERE n.source_id=s.id) note_count,
        (SELECT COUNT(*) FROM source_relations r WHERE r.source_id=s.id OR r.related_source_id=s.id) related_count
       FROM sources s WHERE s.deleted_at IS ${trash ? "NOT NULL" : "NULL"} ORDER BY s.created_at DESC,s.id DESC`,
    )
    .all()
    .map(parse);
  if(trash)return rows;
  const seen=new Map();
  for(const row of [...rows].reverse()){
    const title=String(row.title||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    const canonicalDoi=normalizeDoi(row.doi);
    const keys=[canonicalDoi&&`doi:${canonicalDoi}`,row.isbn&&`isbn:${String(row.isbn).replace(/[^0-9x]/gi,"")}`,title.length>12&&`title:${title}`].filter(Boolean);
    row.duplicateOf=keys.map(key=>seen.get(key)).find(Boolean)||null;
    const canonicalId=row.duplicateOf||row.id;
    keys.forEach(key=>{if(!seen.has(key))seen.set(key,canonicalId)});
  }
  return rows;
}
export function sourceById(id){return sourceRows().find(source=>source.id===Number(id))||null;}
export function insertSource(s) {
  const title = String(s.title || s.original || "").trim();
  if (!title) {
    const error = new Error("A source title or original reference is required");
    error.code = "SOURCE_TITLE_REQUIRED";
    throw error;
  }
  const creators = normalizeCreators(s.creators, s.authors);
  const authors = creatorsToStorage(creators, s.authors);
  const info = db
    .prepare(
      `INSERT INTO sources(project_id,title,authors,creators,year,date,type,publication,status,progress,rating,doi,isbn,url,abstract,tags,evidence,verification_notes,metadata_source,original_reference,metadata_complete,favorite,publisher,volume,issue,pages,edition,language,accessed,short_title,issn,place,article_number,citation_key,global_id) VALUES(@project,@title,@authors,@creators,@year,@date,@type,@publication,@status,@progress,@rating,@doi,@isbn,@url,@abstract,@tags,@evidence,@verificationNotes,@metadataSource,@originalReference,@complete,@favorite,@publisher,@volume,@issue,@pages,@edition,@language,@accessed,@shortTitle,@issn,@place,@articleNumber,@citationKey,@globalId)`,
    )
    .run({
      project: s.project || null,
      title,
      authors,
      creators: JSON.stringify(creators),
      year: String(s.year || ""),
      date: s.date || "",
      type: s.type || "Other",
      publication: s.publication || "",
      status: s.status || "Inbox",
      progress: Number(s.progress) || 0,
      rating: Number(s.rating) || 0,
      doi: normalizeDoi(s.doi) || null,
      isbn: s.isbn || null,
      url: s.url || null,
      abstract: s.abstract || "",
      tags: JSON.stringify(s.tags || []),
      evidence: JSON.stringify(s.evidence || []),
      verificationNotes: JSON.stringify(s.verificationNotes || []),
      metadataSource: s.metadataSource || s.source || null,
      originalReference: s.originalReference || s.original || null,
      complete: Number(s.complete || s.confidence) || 0,
      favorite: s.favorite ? 1 : 0,
      publisher: s.publisher || "",
      volume: s.volume || "",
      issue: s.issue || "",
      pages: s.pages || "",
      edition: s.edition || "",
      language: s.language || "",
      accessed: s.accessed || "",
      shortTitle: s.shortTitle || s.short_title || "",
      issn: s.issn || "",
      place: s.place || "",
      articleNumber: s.articleNumber || s.article_number || "",
      citationKey: s.citationKey || s.citation_key || "",
      globalId: sourceGlobalId(s),
    });
  return sourceById(info.lastInsertRowid);
}
