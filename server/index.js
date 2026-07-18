import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  splitReferences,
  crossrefToReference,
  confidence,
  creatorsToStorage,
  exportReferences,
  formatCitation,
  normalizeCreators,
  prepareReferencesForVerification,
  primaryCreatorFamily,
  recordsFromSpreadsheet,
  verificationReasons,
} from "./references.js";
import {
  db,
  attachmentsDir,
  projectRows,
  sourceById,
  sourceRows,
  sourceFromRow,
  insertSource,
} from "./db.js";
import { formatReference } from "./references.js";
import {
  clearDiagnostics,
  diagnosticEntries,
  diagnosticReport,
  isDeveloperMode,
  logDiagnostic,
  setDeveloperMode,
  systemDiagnostics,
} from "./diagnostics.js";
import {
  acknowledgeWordPickerSession,
  activeWordPickerSession,
  cancelWordPickerSession,
  completeWordPickerSession,
  consumeWordPickerSession,
  createWordPickerSession,
  parseWordCitationData,
  pendingWordPickerSession,
  setWordSessionLogger,
  visibleWordPickerSession,
  wordSessionDiagnostics,
} from "./wordSessions.js";

const app = express(),
  PORT = Number(process.env.PORT) || 8787;
let wordConnectorToken = process.env.RESEARCHFLOW_CONNECTOR_TOKEN || "";
let wordFocusHandler = null;
let wordLastSeenAt = 0;
let wordLastRoute = "";
let browserPairing = null;
const APP_VERSION = process.env.RESEARCHFLOW_APP_VERSION || "3.5.3";
const setting = (key) => db.prepare("SELECT value FROM settings WHERE key=?").get(key)?.value;
const saveSetting = (key, value) => db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)").run(key, String(value));
const validProjectId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && Boolean(db.prepare("SELECT 1 FROM projects WHERE id=?").get(id)) ? id : null;
};
const versionLessThan = (left, right) => {
  const a=String(left||"0").split(".").map(Number),b=String(right||"0").split(".").map(Number);
  for(let i=0;i<3;i+=1){if((a[i]||0)!==(b[i]||0))return (a[i]||0)<(b[i]||0)}
  return false;
};
const publicSettings = () => ({
  developerMode: setting("developer_mode") === "1",
  browserDefaultProjectId: validProjectId(setting("browser_default_project_id")),
  appVersion: APP_VERSION,
});
setDeveloperMode(publicSettings().developerMode);
setWordSessionLogger((event, details) => logDiagnostic("word", event, details));
const storedBrowserToken=db.prepare("SELECT value FROM settings WHERE key='browser_connector_token'").get()?.value;
const browserConnectorToken=storedBrowserToken||crypto.randomBytes(32).toString("hex");
if(!storedBrowserToken)db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('browser_connector_token',?)").run(browserConnectorToken);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    cb(null, /\.(docx|xlsx|xls|csv|txt)$/i.test(file.originalname)),
});
const attachmentUpload=multer({
  storage:multer.diskStorage({
    destination:(_req,_file,callback)=>callback(null,attachmentsDir),
    filename:(_req,file,callback)=>callback(null,`${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0,12)}`),
  }),
  limits:{fileSize:100*1024*1024,files:1},
  fileFilter:(_req,file,callback)=>callback(null,/\.(pdf|docx?|rtf|txt|md|epub|xlsx?|csv|png|jpe?g|gif|webp)$/i.test(file.originalname)),
});
app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'","https://fonts.googleapis.com"],fontSrc:["'self'","https://fonts.gstatic.com","data:"],imgSrc:["'self'","data:"],connectSrc:["'self'"]}}}));
app.use((req,res,next)=>cors({origin:(origin,callback)=>callback(null,!origin||/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(origin)||(/^\/(?:api\/)?browser\/(?:pairing\/complete|ping|capture|diagnostic)/.test(req.path)&&/^(?:chrome|moz)-extension:\/\//i.test(origin)))})(req,res,next));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false, limit: "2mb" }));
app.use((req,res,next)=>{
  if(!isDeveloperMode()||/^\/api\/(?:desktop\/word-status|word\/vba\/picker\/result|diagnostics)/.test(req.path))return next();
  const started=Date.now();
  res.on("finish",()=>logDiagnostic("http","request",{method:req.method,path:req.path,status:res.statusCode,durationMs:Date.now()-started},res.statusCode>=500?"error":res.statusCode>=400?"warn":"debug",{verbose:true}));
  next();
});
app.use((req,res,next)=>{const origin=req.get('origin'),browserExtension=/^\/api\/browser\/(?:pairing\/complete|ping|capture|diagnostic)/.test(req.path)&&/^(?:chrome|moz)-extension:\/\//i.test(origin||'');if(!['GET','HEAD','OPTIONS'].includes(req.method)&&origin&&!/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(origin)&&!browserExtension)return res.status(403).json({error:'Cross-origin changes are not permitted'});next()});
app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: 80,
    skip: (req) =>
      req.path === "/desktop/word-status" ||
      req.path === "/desktop/word-picker/pending" ||
      /^\/word\/vba\/picker\/result\//.test(req.path),
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);

app.get("/api/health", (_req, res) =>
  res.json({ ok: true, service: "ResearchFlow reference API" }),
);
app.get("/api/settings",(_req,res)=>res.json(publicSettings()));
app.patch("/api/settings",(req,res)=>{
  if(Object.prototype.hasOwnProperty.call(req.body||{},"developerMode")){
    const enabled=Boolean(req.body.developerMode);
    saveSetting("developer_mode",enabled?"1":"0");
    setDeveloperMode(enabled);
    logDiagnostic("settings",enabled?"developer-mode-enabled":"developer-mode-disabled");
  }
  if(Object.prototype.hasOwnProperty.call(req.body||{},"browserDefaultProjectId")){
    const requested=req.body.browserDefaultProjectId;
    const projectId=requested==null||requested===""?null:validProjectId(requested);
    if(requested!=null&&requested!==""&&!projectId)return res.status(422).json({error:"Choose a saved project"});
    saveSetting("browser_default_project_id",projectId||"");
    logDiagnostic("browser","default-project-changed",{projectId});
  }
  res.json(publicSettings());
});
app.get("/api/diagnostics",(req,res)=>{
  const entries=diagnosticEntries(req.query.limit);
  const context={
    word:{lastSeenAt:wordLastSeenAt?new Date(wordLastSeenAt).toISOString():null,lastRoute:wordLastRoute||null,sessions:wordSessionDiagnostics()},
    records:{projects:projectRows().length,sources:sourceRows().length},
  };
  res.json({system:systemDiagnostics(),context,entries,report:diagnosticReport(entries,context)});
});
app.post("/api/diagnostics/client",(req,res)=>{
  logDiagnostic("client",String(req.body?.event||"error"),{message:req.body?.message||"",stack:req.body?.stack||"",page:req.body?.page||""},"error");
  res.status(204).end();
});
app.delete("/api/diagnostics",(_req,res)=>{clearDiagnostics();logDiagnostic("diagnostics","cleared");res.status(204).end();});
app.post("/api/browser/pairing/start",(_req,res)=>{
  browserPairing={code:String(crypto.randomInt(100000,1000000)),expiresAt:Date.now()+5*60_000};
  logDiagnostic("browser","pairing-code-created",{expiresAt:new Date(browserPairing.expiresAt).toISOString()});
  res.json({code:browserPairing.code,expiresAt:new Date(browserPairing.expiresAt).toISOString()});
});
app.post("/api/browser/pairing/complete",(req,res)=>{
  const code=String(req.body?.code||"").trim();
  if(!browserPairing||browserPairing.expiresAt<Date.now()||code!==browserPairing.code)return res.status(401).json({error:"The pairing code is invalid or has expired"});
  browserPairing=null;
  logDiagnostic("browser","paired",{extensionVersion:req.get("x-researchflow-extension-version")||"unknown"});
  res.json({ok:true,token:browserConnectorToken,service:"ResearchFlow browser connector"});
});
const authenticateBrowser=(req,res,next)=>{
  const supplied=String(req.get("x-researchflow-browser-token")||"");
  if(supplied.length===browserConnectorToken.length&&crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(browserConnectorToken)))return next();
  res.status(401).json({error:"Pair the ResearchFlow browser connector again"});
};
app.get("/api/browser/ping",authenticateBrowser,(req,res)=>{
  const extensionVersion=String(req.get("x-researchflow-extension-version")||"0");
  const settings=publicSettings();
  res.json({
    ok:true,
    service:"ResearchFlow browser connector",
    appVersion:APP_VERSION,
    extensionVersion,
    updateAvailable:versionLessThan(extensionVersion,APP_VERSION),
    defaultProjectId:settings.browserDefaultProjectId,
    projects:projectRows().map(project=>({id:project.id,name:project.name,color:project.color})),
  });
});
app.post("/api/browser/diagnostic",authenticateBrowser,(req,res)=>{
  const body=req.body||{},details=body.details&&typeof body.details==="object"?body.details:{};
  const level=["debug","info","warn","error"].includes(body.level)?body.level:"info";
  logDiagnostic("browser-extension",String(body.event||"event").slice(0,80),{
    command:String(details.command||"").slice(0,80),
    recovery:String(details.recovery||"").slice(0,80),
    message:String(details.message||"").slice(0,500),
    extensionVersion:req.get("x-researchflow-extension-version")||"unknown",
  },level);
  res.status(204).end();
});
app.post("/api/browser/capture",authenticateBrowser,async(req,res,next)=>{
  try{
    const body=req.body||{},capturedCreators=normalizeCreators(body.creators,body.authors);
    const requestedProject=body.projectId??body.project;
    const projectId=requestedProject==null||requestedProject===""
      ? publicSettings().browserDefaultProjectId
      : validProjectId(requestedProject);
    if(requestedProject!=null&&requestedProject!==""&&!projectId)return res.status(422).json({error:"The selected ResearchFlow project no longer exists"});
    const captured={
      title:String(body.title||"").trim(),shortTitle:String(body.shortTitle||""),
      authors:creatorsToStorage(capturedCreators,body.authors),creators:capturedCreators,
      year:String(body.year||body.date||"").slice(0,4),date:String(body.date||""),
      type:String(body.type||"Web Page"),publication:String(body.publication||""),publisher:String(body.publisher||""),
      volume:String(body.volume||""),issue:String(body.issue||""),pages:String(body.pages||""),articleNumber:String(body.articleNumber||""),
      doi:String(body.doi||"").replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,"").trim(),isbn:String(body.isbn||""),issn:String(body.issn||""),
      url:String(body.url||""),abstract:String(body.abstract||""),language:String(body.language||""),
      accessed:new Date().toISOString().slice(0,10),source:"Browser metadata",project:projectId,
    };
    if(!captured.title&&!captured.doi)return res.status(422).json({error:"This page did not expose a title or DOI"});
    const existing=sourceRows().find(source=>(captured.doi&&source.doi?.toLowerCase()===captured.doi.toLowerCase())||(!captured.doi&&captured.url&&source.url===captured.url));
    if(existing){logDiagnostic("browser","duplicate-detected",{sourceId:existing.id,projectId:existing.project||null});wordFocusHandler?.();return res.json({ok:true,duplicate:true,source:existing});}
    let metadata=captured;
    if(captured.doi){
      const checked=await lookup({...captured,original:[captured.authors,captured.year,captured.title,captured.doi].filter(Boolean).join(". "),selected:true});
      if(checked.title)metadata={...captured,...checked,url:captured.url||checked.url,abstract:captured.abstract||checked.abstract,accessed:captured.accessed};
    }
    const source=insertSource({...metadata,status:metadata.status==="verified"?"Inbox":"Needs Review",tags:["browser capture",...(metadata.status&&metadata.status!=="verified"?[`verification: ${metadata.status}`]:[])],progress:0,rating:0,complete:metadata.confidence||0,metadataSource:metadata.source||"Browser metadata",originalReference:captured.url||captured.doi,verificationNotes:metadata.verificationNotes||[]});
    logDiagnostic("browser","reference-saved",{sourceId:source.id,projectId:source.project||null,metadataStatus:metadata.status||"unverified"});
    wordFocusHandler?.();
    res.status(201).json({ok:true,duplicate:false,source});
  }catch(error){next(error)}
});
app.use("/api/word",(req,res,next)=>{
  res.set("Connection","close");
  if(wordConnectorToken&&req.get("x-researchflow-token")===wordConnectorToken){wordLastSeenAt=Date.now();wordLastRoute=req.path;return next();}
  logDiagnostic("word","authentication-failed",{path:req.path},"warn");
  res.status(401).json({error:"Open the ResearchFlow desktop app, then reopen the Word add-in"});
});
app.get("/api/word/ping",(_req,res)=>res.type("text/plain").send("OK"));
app.post("/api/word/focus",(_req,res)=>{
  try{
    const focused=wordFocusHandler?wordFocusHandler():false;
    logDiagnostic("word","focus-requested",{focused:focused!==false});
    res.type("text/plain").send(focused===false?"STARTING":"OK");
  }catch(error){
    res.status(500).type("text/plain").send(error.message||"ResearchFlow could not show its window");
  }
});
app.post("/api/word/vba/picker/start",express.text({type:"text/plain",limit:"16kb"}),(req,res)=>{
  const session=createWordPickerSession(req.body);
  let focused=false;
  try{focused=wordFocusHandler?wordFocusHandler()!==false:false}catch(error){logDiagnostic("word","picker-window-focus-failed",{sessionId:session.id,message:error.message},"error")}
  logDiagnostic("word","picker-window-requested",{sessionId:session.id,focused});
  res.type("text/plain").send(session.id);
});
app.get("/api/word/vba/picker/result/:id",(req,res)=>res.type("text/plain").send(consumeWordPickerSession(req.params.id)));
app.post("/api/word/vba/picker/ack/:id",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>acknowledgeWordPickerSession(req.params.id)?res.type("text/plain").send("OK"):res.status(404).type("text/plain").send("Citation request not found"));
app.post("/api/word/vba/picker/cancel/:id",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>cancelWordPickerSession(req.params.id)?res.type("text/plain").send("OK"):res.type("text/plain").send("ALREADY_ENDED"));
app.post("/api/word/vba/picker/cancel-active",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>{const session=visibleWordPickerSession();if(session)cancelWordPickerSession(session.id);res.type("text/plain").send(session?"CANCELLED":"NONE")});
app.post("/api/word/vba/citation-set",express.text({type:"text/plain",limit:"16kb"}),(req,res)=>{const parsed=parseWordCitationData(req.body),get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL"),selected=parsed.items.map(item=>{const row=get.get(item.id);return row?{source:sourceFromRow(row),item}:null}).filter(Boolean);if(!selected.length)return res.status(404).type("text/plain").send("No saved ResearchFlow sources were found");res.type("text/plain").send(formatCitation(selected.map(x=>x.source),selected.map(x=>x.item),parsed.style))});
app.post("/api/word/vba/bibliography-set",express.text({type:"text/plain",limit:"16kb"}),(req,res)=>{const parsed=parseWordCitationData(req.body),get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");let sources=parsed.items.map(item=>get.get(item.id)).filter(Boolean).map(sourceFromRow);if(parsed.style!=="IEEE")sources.sort((a,b)=>primaryCreatorFamily(a).localeCompare(primaryCreatorFamily(b))||(a.year||"").localeCompare(b.year||""));res.type("text/plain").send(sources.map((s,index)=>parsed.style==="IEEE"?`[${index+1}] ${formatReference(s,"IEEE")}`:formatReference(s,parsed.style)).join("\r"))});
app.get("/api/word/search",(req,res)=>{const q=String(req.query.q||"").trim().toLowerCase(),limit=Math.min(50,Math.max(1,Number(req.query.limit)||25));const rows=sourceRows().filter(s=>!q||`${s.title} ${s.authors} ${s.year} ${s.doi||""} ${(s.tags||[]).join(" ")}`.toLowerCase().includes(q)).slice(0,limit);res.json(rows)});
app.post("/api/word/citation",(req,res)=>{const items=Array.isArray(req.body.items)?req.body.items:[],style=req.body.style||"Harvard";const get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");const sources=items.map(x=>get.get(x.id)).filter(Boolean).map(sourceFromRow);if(!sources.length)return res.status(422).json({error:"No valid ResearchFlow sources were selected"});res.json({text:formatCitation(sources,items,style),sourceIds:sources.map(x=>x.id),style})});
app.post("/api/word/bibliography",(req,res)=>{const ids=[...new Set((req.body.ids||[]).map(Number).filter(Boolean))],style=req.body.style||"Harvard";const get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");let sources=ids.map(id=>get.get(id)).filter(Boolean).map(sourceFromRow);if(style!=="IEEE")sources.sort((a,b)=>primaryCreatorFamily(a).localeCompare(primaryCreatorFamily(b))||(a.year||"").localeCompare(b.year||""));const entries=sources.map((s,index)=>({id:s.id,text:style==="IEEE"?`[${index+1}] ${formatReference(s,"IEEE")}`:formatReference(s,style)}));res.json({style,entries,text:entries.map(x=>x.text).join("\n")})});
app.post("/api/word/sources",(req,res)=>{const ids=[...new Set((req.body.ids||[]).map(Number).filter(Boolean))],get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");res.json(ids.map(id=>get.get(id)).filter(Boolean).map(sourceFromRow))});
app.post("/api/word/vba/search",express.text({type:"text/plain",limit:"4kb"}),(req,res)=>{const q=String(req.body||"").trim().toLowerCase();const rows=sourceRows().filter(s=>!q||`${s.title} ${s.authors} ${s.year} ${s.doi||""} ${(s.tags||[]).join(" ")}`.toLowerCase().includes(q)).slice(0,30);res.type("text/plain").send(rows.map(s=>`${s.id}\t${String(s.title||"Untitled").replace(/[\t\r\n]/g," ")}\t${String(s.authors||"Unknown author").replace(/[\t\r\n]/g," ")}\t${s.year||"n.d."}`).join("\n"))});
app.post("/api/word/vba/citation",(req,res)=>{const id=Number(req.get("x-researchflow-source-id")),style=req.get("x-researchflow-style")||"Harvard",locator=req.get("x-researchflow-locator")||"",number=Number(req.get("x-researchflow-number"))||1,get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL"),row=get.get(id);if(!row)return res.status(404).type("text/plain").send("Source not found");res.type("text/plain").send(formatCitation([sourceFromRow(row)],[{id,locator,label:"p.",number}],style))});
app.post("/api/word/vba/bibliography",(req,res)=>{const ids=[...new Set(String(req.get("x-researchflow-source-ids")||"").split(",").map(Number).filter(Boolean))],style=req.get("x-researchflow-style")||"Harvard",get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");let sources=ids.map(id=>get.get(id)).filter(Boolean).map(sourceFromRow);if(style!=="IEEE")sources.sort((a,b)=>primaryCreatorFamily(a).localeCompare(primaryCreatorFamily(b))||(a.year||"").localeCompare(b.year||""));res.type("text/plain").send(sources.map((s,index)=>style==="IEEE"?`[${index+1}] ${formatReference(s,"IEEE")}`:formatReference(s,style)).join("\r"))});
const publicWordSession=()=>{const session=visibleWordPickerSession();return session?{id:session.id,style:session.style,items:session.items,editing:session.editing,status:session.status,createdAt:session.createdAt}:null};
app.get("/api/desktop/word-status",(_req,res)=>{const session=publicWordSession();res.json({connectorReady:Boolean(wordConnectorToken),wordConnected:Boolean(session),lastSeenAt:wordLastSeenAt?new Date(wordLastSeenAt).toISOString():null,lastRoute:wordLastRoute||null,session})});
app.get("/api/desktop/word-picker/pending",(_req,res)=>{const session=pendingWordPickerSession();res.json({session:session?{id:session.id,style:session.style,items:session.items,editing:session.editing,createdAt:session.createdAt}:null})});
app.post("/api/desktop/word-picker/:id/complete",(req,res)=>{const allowed=new Set(sourceRows().map(source=>source.id)),session=completeWordPickerSession(req.params.id,req.body,allowed);if(session===false)return res.status(422).json({error:"Select at least one saved source"});if(!session)return res.status(404).json({error:"The Word citation request has expired"});res.json({ok:true})});
app.post("/api/desktop/word-picker/:id/cancel",(req,res)=>cancelWordPickerSession(req.params.id)?res.json({ok:true}):res.status(404).json({error:"The Word citation request has expired"}));
app.get("/api/state", (_req, res) =>
  res.json({
    projects: projectRows(),
    sources: sourceRows(),
    trash: sourceRows({ trash: true }),
    notes: db.prepare("SELECT * FROM notes ORDER BY updated_at DESC").all(),
    settings: publicSettings(),
  }),
);
app.get("/api/projects", (_req, res) => res.json(projectRows()));
app.post("/api/projects", (req, res) => {
  const {
    name,
    description = "",
    icon = "✦",
    color = "#6558d9",
    progress = 0,
    due = "",
  } = req.body;
  if (!String(name || "").trim())
    return res.status(422).json({ error: "Project name is required" });
  const x = db
    .prepare(
      "INSERT INTO projects(name,description,icon,color,progress,due) VALUES(?,?,?,?,?,?)",
    )
    .run(
      String(name).trim(),
      description,
      icon,
      color,
      Math.max(0, Math.min(100, Number(progress) || 0)),
      due,
    );
  const project=projectRows().find((p) => p.id === Number(x.lastInsertRowid));
  logDiagnostic("projects","created",{projectId:project.id});
  res.status(201).json(project);
});
app.patch("/api/projects/:id", (req, res) => {
  const old = db
    .prepare("SELECT * FROM projects WHERE id=?")
    .get(req.params.id);
  if (!old) return res.status(404).json({ error: "Project not found" });
  const p = { ...old, ...req.body };
  db.prepare(
    `UPDATE projects SET name=?,description=?,icon=?,color=?,progress=?,due=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
  ).run(
    p.name,
    p.description,
    p.icon,
    p.color,
    Math.max(0, Math.min(100, Number(p.progress) || 0)),
    p.due,
    req.params.id,
  );
  res.json(projectRows().find((x) => x.id === Number(req.params.id)));
});
app.delete("/api/projects/:id", (req, res) => {
  const result = db
    .prepare("DELETE FROM projects WHERE id=?")
    .run(req.params.id);
  res.status(result.changes ? 204 : 404).end();
});
app.get("/api/sources", (req, res) =>
  res.json(sourceRows({ trash: req.query.trash === "1" })),
);
app.post("/api/sources", (req, res, next) => {
  try {
    res.status(201).json(insertSource(req.body));
  } catch (e) {
    if (e.code === "SOURCE_TITLE_REQUIRED")
      return res.status(422).json({ error: e.message });
    if (e.code?.startsWith("SQLITE_CONSTRAINT"))
      return res
        .status(409)
        .json({ error: "A source with this DOI or ISBN already exists" });
    next(e);
  }
});
app.post("/api/sources/bulk", (req, res, next) => {
  try {
    const insert = db.transaction((items) => items.map(insertSource));
    res.status(201).json(insert((req.body.items || []).slice(0, 500)));
  } catch (e) {
    if (e.code === "SOURCE_TITLE_REQUIRED")
      return res.status(422).json({ error: e.message });
    next(e);
  }
});
app.get("/api/sources/:id/details",(req,res)=>{
  const source=sourceById(req.params.id);
  if(!source)return res.status(404).json({error:"Source not found"});
  const attachments=db.prepare("SELECT id,source_id,original_name,mime_type,size_bytes,created_at FROM attachments WHERE source_id=? ORDER BY created_at DESC").all(source.id);
  const notes=db.prepare("SELECT * FROM notes WHERE source_id=? ORDER BY updated_at DESC").all(source.id);
  const relationRows=db.prepare("SELECT source_id,related_source_id FROM source_relations WHERE source_id=? OR related_source_id=? ORDER BY created_at DESC").all(source.id,source.id);
  const related=relationRows.map(row=>sourceById(row.source_id===source.id?row.related_source_id:row.source_id)).filter(Boolean);
  res.json({source,attachments,notes,related});
});
app.post("/api/sources/:id/attachments",(req,res,next)=>{
  if(!sourceById(req.params.id))return res.status(404).json({error:"Source not found"});
  next();
},attachmentUpload.single("file"),(req,res,next)=>{
  try{
    if(!req.file)return res.status(422).json({error:"Choose a supported attachment file"});
    const originalName=path.basename(req.file.originalname).slice(0,240)||"attachment";
    const result=db.prepare("INSERT INTO attachments(source_id,original_name,stored_name,mime_type,size_bytes) VALUES(?,?,?,?,?)").run(req.params.id,originalName,req.file.filename,req.file.mimetype||"application/octet-stream",req.file.size||0);
    res.status(201).json(db.prepare("SELECT id,source_id,original_name,mime_type,size_bytes,created_at FROM attachments WHERE id=?").get(result.lastInsertRowid));
  }catch(error){
    if(req.file?.path)fs.unlink(req.file.path,()=>{});
    next(error);
  }
});
app.get("/api/attachments/:id/file",(req,res)=>{
  const attachment=db.prepare("SELECT * FROM attachments WHERE id=?").get(req.params.id);
  if(!attachment)return res.status(404).json({error:"Attachment not found"});
  const filePath=path.join(attachmentsDir,attachment.stored_name);
  if(!fs.existsSync(filePath))return res.status(404).json({error:"The attachment file is missing"});
  res.download(filePath,attachment.original_name);
});
app.delete("/api/attachments/:id",(req,res)=>{
  const attachment=db.prepare("SELECT * FROM attachments WHERE id=?").get(req.params.id);
  if(!attachment)return res.status(404).json({error:"Attachment not found"});
  db.prepare("DELETE FROM attachments WHERE id=?").run(attachment.id);
  fs.unlink(path.join(attachmentsDir,attachment.stored_name),()=>{});
  res.status(204).end();
});
app.post("/api/sources/:id/related",(req,res)=>{
  const sourceId=Number(req.params.id),relatedId=Number(req.body.related_id);
  if(!sourceById(sourceId)||!sourceById(relatedId)||sourceId===relatedId)return res.status(422).json({error:"Choose another saved source"});
  const first=Math.min(sourceId,relatedId),second=Math.max(sourceId,relatedId);
  db.prepare("INSERT OR IGNORE INTO source_relations(source_id,related_source_id) VALUES(?,?)").run(first,second);
  res.status(201).json({ok:true});
});
app.delete("/api/sources/:id/related/:relatedId",(req,res)=>{
  const first=Math.min(Number(req.params.id),Number(req.params.relatedId)),second=Math.max(Number(req.params.id),Number(req.params.relatedId));
  const result=db.prepare("DELETE FROM source_relations WHERE source_id=? AND related_source_id=?").run(first,second);
  res.status(result.changes?204:404).end();
});
app.patch("/api/sources/:id", (req, res) => {
  const old = db
    .prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL")
    .get(req.params.id);
  if (!old) return res.status(404).json({ error: "Source not found" });
  const s = { ...sourceFromRow(old), ...req.body };
  if (!String(s.title || "").trim())
    return res.status(422).json({ error: "A source title is required" });
  const creators=normalizeCreators(s.creators,s.authors),authors=creatorsToStorage(creators,s.authors);
  db.prepare(
    `UPDATE sources SET project_id=?,title=?,authors=?,creators=?,year=?,date=?,type=?,publication=?,status=?,progress=?,rating=?,doi=?,isbn=?,url=?,abstract=?,tags=?,evidence=?,verification_notes=?,metadata_complete=?,favorite=?,publisher=?,volume=?,issue=?,pages=?,edition=?,language=?,accessed=?,short_title=?,issn=?,place=?,article_number=?,citation_key=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
  ).run(
    s.project || null,
    s.title,
    authors,
    JSON.stringify(creators),
    String(s.year || ""),
    s.date || "",
    s.type,
    s.publication,
    s.status,
    Number(s.progress) || 0,
    Number(s.rating) || 0,
    s.doi || null,
    s.isbn || null,
    s.url || null,
    s.abstract || "",
    JSON.stringify(s.tags || []),
    JSON.stringify(s.evidence || []),
    JSON.stringify(s.verificationNotes || []),
    Number(s.complete) || 0,
    s.favorite ? 1 : 0,
    s.publisher || "",
    s.volume || "",
    s.issue || "",
    s.pages || "",
    s.edition || "",
    s.language || "",
    s.accessed || "",
    s.shortTitle || s.short_title || "",
    s.issn || "",
    s.place || "",
    s.articleNumber || s.article_number || "",
    s.citationKey || s.citation_key || "",
    req.params.id,
  );
  res.json(sourceById(req.params.id));
});
app.delete("/api/sources/:id", (req, res) => {
  const x = db
    .prepare(
      "UPDATE sources SET deleted_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL",
    )
    .run(req.params.id);
  res.status(x.changes ? 204 : 404).end();
});
app.post("/api/sources/:id/restore", (req, res) => {
  const x = db
    .prepare(
      "UPDATE sources SET deleted_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NOT NULL",
    )
    .run(req.params.id);
  if (!x.changes)
    return res.status(404).json({ error: "Deleted source not found" });
  res.json(
    sourceFromRow(
      db.prepare("SELECT * FROM sources WHERE id=?").get(req.params.id),
    ),
  );
});
app.delete("/api/sources/:id/permanent", (req, res) => {
  const files=db.prepare("SELECT stored_name FROM attachments WHERE source_id=?").all(req.params.id);
  const x = db.prepare("DELETE FROM sources WHERE id=? AND deleted_at IS NOT NULL").run(req.params.id);
  if(x.changes)files.forEach(file=>fs.unlink(path.join(attachmentsDir,file.stored_name),()=>{}));
  res.status(x.changes ? 204 : 404).end();
});
app.get("/api/notes", (_req, res) =>
  res.json(db.prepare("SELECT * FROM notes ORDER BY updated_at DESC").all()),
);
app.post("/api/notes", (req, res) => {
  const {
    title,
    body = "",
    kind = "Standalone note",
    source_id = null,
    project_id = null,
  } = req.body;
  if (!String(title || "").trim())
    return res.status(422).json({ error: "Note title is required" });
  const x = db
    .prepare(
      "INSERT INTO notes(title,body,kind,source_id,project_id) VALUES(?,?,?,?,?)",
    )
    .run(title.trim(), body, kind, source_id, project_id);
  res
    .status(201)
    .json(db.prepare("SELECT * FROM notes WHERE id=?").get(x.lastInsertRowid));
});
app.patch("/api/notes/:id", (req, res) => {
  const old = db.prepare("SELECT * FROM notes WHERE id=?").get(req.params.id);
  if (!old) return res.status(404).json({ error: "Note not found" });
  const n = { ...old, ...req.body };
  db.prepare(
    "UPDATE notes SET title=?,body=?,kind=?,source_id=?,project_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
  ).run(n.title, n.body, n.kind, n.source_id, n.project_id, req.params.id);
  res.json(db.prepare("SELECT * FROM notes WHERE id=?").get(req.params.id));
});
app.delete("/api/notes/:id", (req, res) => {
  const x = db.prepare("DELETE FROM notes WHERE id=?").run(req.params.id);
  res.status(x.changes ? 204 : 404).end();
});
app.post(
  "/api/references/parse",
  upload.single("file"),
  async (req, res, next) => {
    try {
      let text = req.body?.text || "";
      if (req.file) {
        const ext = path.extname(req.file.originalname).toLowerCase();
        if (ext === ".docx")
          text = (await mammoth.extractRawText({ buffer: req.file.buffer }))
            .value;
        else if ([".xlsx", ".xls", ".csv"].includes(ext)) {
          const wb = XLSX.read(req.file.buffer, { type: "buffer" });
          const structured = wb.SheetNames.flatMap((name) =>
            recordsFromSpreadsheet(
              XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: "", raw: false }),
            ),
          );
          if (structured.length)
            return res.json({ count: structured.length, references: structured });
          text = wb.SheetNames.flatMap((n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false }).flat().filter(Boolean)).join("\n");
        } else text = req.file.buffer.toString("utf8");
      }
      const references = splitReferences(text);
      res.json({ count: references.length, references });
    } catch (e) {
      next(e);
    }
  },
);

async function lookup(ref) {
  try {
    let url;
    if (ref.doi)
      url = `https://api.crossref.org/works/${encodeURIComponent(ref.doi)}`;
    else
      url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(ref.original)}&rows=1`;
    const response = await fetch(url, {
      headers: {
        "User-Agent": "ResearchFlow/1.1 (mailto:support@researchflow.local)",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      const error = new Error(
        response.status === 404
          ? "No Crossref record was found"
          : `Crossref returned HTTP ${response.status}`,
      );
      error.code = response.status === 404 ? "no-match" : "service-unavailable";
      throw error;
    }
    const data = await response.json(),
      raw = ref.doi ? data.message : data.message?.items?.[0];
    if (!raw) {
      const error = new Error("No Crossref record was found");
      error.code = "no-match";
      throw error;
    }
    const match = crossrefToReference(raw, ref.original),
      score = confidence(ref.original, match),
      verificationNotes = verificationReasons(ref, match, score),
      hasConflict = verificationNotes.some((note) => note.tone === "red"),
      status =
        score >= 85 && !hasConflict
          ? "verified"
          : score >= 55
            ? "review"
            : "uncertain";
    return {
      ...ref,
      ...match,
      confidence: score,
      status,
      verificationNotes,
    };
  } catch (error) {
    const issue = error?.code === "no-match" ? "no-match" : "service-unavailable";
    return {
      ...ref,
      confidence: 0,
      status: issue === "no-match" ? "not-found" : "uncertain",
      title: ref.title || "",
      authors: ref.authors || "",
      creators: normalizeCreators(ref.creators,ref.authors),
      publication: ref.publication || "",
      source: null,
      verificationNotes: verificationReasons(ref, null, 0, issue),
    };
  }
}
app.post("/api/references/verify", async (req, res) => {
  const refs = prepareReferencesForVerification(req.body.references || []),
    results = [];
  for (let i = 0; i < refs.length; i += 5)
    results.push(...(await Promise.all(refs.slice(i, i + 5).map(lookup))));
  res.json({ results });
});
app.post("/api/references/export", (req, res) => {
  const { items = [], format = "csv", style = "Harvard" } = req.body;
  const body = exportReferences(items, format, style);
  res
    .type(format === "csv" ? "text/csv" : "text/plain")
    .attachment(`researchflow-references.${format}`)
    .send(body);
});

const here = path.dirname(fileURLToPath(import.meta.url)),
  dist = path.resolve(here, "../dist");
app.use(express.static(dist));
app.use((req, res, next) =>
  req.method === "GET" && !req.path.startsWith("/api/")
    ? res.sendFile(path.join(dist, "index.html"))
    : next(),
);
app.use((err, req, res, _next) => {
  logDiagnostic("server","request-error",{method:req.method,path:req.path,message:err.message||"Could not process file",code:err.code||null,stack:err.stack||""},"error");
  res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: err.message || "Could not process file" });
});
export function startServer(port = PORT, connectorToken = process.env.RESEARCHFLOW_CONNECTOR_TOKEN || "", focusHandler = null) {
  wordConnectorToken=connectorToken;
  wordFocusHandler=typeof focusHandler==="function"?focusHandler:null;
  return new Promise((resolve, reject) => {
    const server=app.listen(port, "127.0.0.1");
    server.on("listening",() => {
      const address = server.address();
      const actualPort = typeof address === "object" ? address.port : port;
      const url = `http://127.0.0.1:${actualPort}`;
      console.log(`ResearchFlow running at ${url}`);
      logDiagnostic("server","started",{port:actualPort,version:APP_VERSION});
      resolve({ server, url });
    });
    server.on("error",(error)=>{logDiagnostic("server","listen-error",{message:error.message,code:error.code||null},"error");reject(error)});
  });
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) startServer().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
