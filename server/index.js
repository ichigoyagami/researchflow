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
  bibliographyEntries,
  crossrefToReference,
  confidence,
  creatorsToStorage,
  exportReferences,
  DEFAULT_CITATION_STYLE,
  formatCitation,
  normalizeCreators,
  prepareReferencesForVerification,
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
import { normalizeDoi } from "../shared/doi.js";
import { deduplicateSources } from "../shared/citations.js";
import {
  clearDiagnostics,
  diagnosticEntries,
  diagnosticReport,
  isDeveloperMode,
  logDiagnostic,
  setDeveloperMode,
  systemDiagnostics,
} from "./diagnostics.js";
import { findDuplicateSource, importSourcesIndividually } from "./bulkImport.js";
import { createLibraryRecalibrationManager } from "./libraryRecalibration.js";
import { assessCitationRelevance } from "./relevance.js";
import { assessDocumentSoundness } from "./soundness.js";
import { extractDocumentText } from "./documentText.js";
import { discoverScholarlySources } from "./scholarlyDiscovery.js";
import { exportZoteroRdf, parseZoteroRdf } from "./zoteroRdf.js";
import { resolvePortableCitationItems } from "./portableCitations.js";
import {
  createProjectProfileArchive,
  importProjectProfileArchive,
} from "./projectProfiles.js";
import {
  acknowledgeWordPickerSession,
  activeWordPickerSession,
  cancelWordPickerSession,
  completeWordPickerSession,
  consumeWordPickerSession,
  createWordPickerSession,
  parseWordCitationData,
  serializeWordCitationData,
  pendingWordPickerSession,
  setWordSessionLogger,
  visibleWordPickerSession,
  wordSessionDiagnostics,
} from "./wordSessions.js";
import {
  acknowledgeWordConversionSession,
  cancelActiveWordConversionSession,
  cancelWordConversionSession,
  completeWordConversionSession,
  consumeWordConversionSession,
  createWordConversionSession,
  focusWordConversionCandidate,
  publicWordConversionSession,
  setWordConversionLogger,
  wordConversionDiagnostics,
} from "./wordConversionSessions.js";
import {
  acknowledgeWordUsageChange,
  cancelActiveWordUsageSession,
  cancelWordUsageSession,
  consumeWordUsageSession,
  createWordUsageSession,
  focusWordUsageOccurrence,
  publicWordUsageSession,
  relinkWordUsageOccurrences,
  replaceWordUsageOccurrence,
  setWordUsageLogger,
  wordUsageDiagnostics,
} from "./wordUsageSessions.js";

const app = express(),
  PORT = Number(process.env.PORT) || 8787;
let wordConnectorToken = process.env.RESEARCHFLOW_CONNECTOR_TOKEN || "";
let wordFocusHandler = null;
let secureIntegrations = {};
let wordLastSeenAt = 0;
let wordLastRoute = "";
let browserPairing = null;
const APP_VERSION = process.env.RESEARCHFLOW_APP_VERSION || "3.8.9";
const requestWordWindowFocus = (area, event, details = {}) => {
  setImmediate(() => {
    let focused = false;
    try {
      focused = wordFocusHandler ? wordFocusHandler() !== false : false;
      logDiagnostic(area, event, { ...details, focused });
    } catch (error) {
      logDiagnostic(area, `${event}-failed`, { ...details, message: error.message }, "error");
    }
  });
};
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
  openAIConfigured: Boolean(
    secureIntegrations.getOpenAIKey?.() || process.env.OPENAI_API_KEY,
  ),
  relevanceModel: "gpt-5.6-terra",
  appVersion: APP_VERSION,
});
setDeveloperMode(publicSettings().developerMode);
setWordSessionLogger((event, details) => logDiagnostic("word", event, details));
setWordConversionLogger((event, details) =>
  logDiagnostic("word-conversion", event, details),
);
setWordUsageLogger((event, details) =>
  logDiagnostic("word-usage", event, details),
);
const storedBrowserToken=db.prepare("SELECT value FROM settings WHERE key='browser_connector_token'").get()?.value;
const browserConnectorToken=storedBrowserToken||crypto.randomBytes(32).toString("hex");
if(!storedBrowserToken)db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('browser_connector_token',?)").run(browserConnectorToken);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    cb(null, /\.(docx|xlsx|xls|csv|txt|rdf)$/i.test(file.originalname)),
});
const attachmentUpload=multer({
  storage:multer.diskStorage({
    destination:(_req,_file,callback)=>callback(null,attachmentsDir),
    filename:(_req,file,callback)=>callback(null,`${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0,12)}`),
  }),
  limits:{fileSize:100*1024*1024,files:1},
  fileFilter:(_req,file,callback)=>callback(null,/\.(pdf|docx?|rtf|txt|md|epub|xlsx?|csv|png|jpe?g|gif|webp)$/i.test(file.originalname)),
});
const soundnessUpload=multer({
  storage:multer.memoryStorage(),
  limits:{fileSize:25*1024*1024,files:1},
  fileFilter:(_req,file,callback)=>callback(null,/\.(pdf|docx|rtf|txt|md)$/i.test(file.originalname)),
});
const projectProfileUpload=multer({
  storage:multer.memoryStorage(),
  limits:{fileSize:300*1024*1024,files:1},
  fileFilter:(_req,file,callback)=>
    callback(null,/\.rfprofile$/i.test(file.originalname)),
});
app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'","https://fonts.googleapis.com"],fontSrc:["'self'","https://fonts.gstatic.com","data:"],imgSrc:["'self'","data:"],connectSrc:["'self'"]}}}));
app.use((req,res,next)=>cors({origin:(origin,callback)=>callback(null,!origin||/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(origin)||(/^\/(?:api\/)?browser\/(?:pairing\/complete|ping|capture|diagnostic)/.test(req.path)&&/^(?:chrome|moz)-extension:\/\//i.test(origin)))})(req,res,next));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false, limit: "2mb" }));
app.use((req,res,next)=>{
  if(!isDeveloperMode()||/^\/api\/(?:desktop\/word-status|word\/vba\/(?:picker|conversion|usage)\/result|diagnostics)/.test(req.path))return next();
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
      /^\/word\/vba\/(?:picker|conversion|usage)\/result\//.test(req.path),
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
app.post("/api/settings/openai",(req,res)=>{
  const remove=Boolean(req.body?.remove);
  const apiKey=String(req.body?.apiKey||"").trim();
  if(remove){
    if(typeof secureIntegrations.clearOpenAIKey!=="function")
      return res.status(501).json({error:"Secure key storage is available in the installed desktop app"});
    secureIntegrations.clearOpenAIKey();
    logDiagnostic("settings","openai-key-removed");
    return res.json(publicSettings());
  }
  if(!/^sk-[A-Za-z0-9_-]{20,}$/.test(apiKey))
    return res.status(422).json({error:"Enter a valid OpenAI API key"});
  if(typeof secureIntegrations.setOpenAIKey!=="function")
    return res.status(501).json({error:"Secure key storage is available in the installed desktop app"});
  secureIntegrations.setOpenAIKey(apiKey);
  logDiagnostic("settings","openai-key-saved");
  res.json(publicSettings());
});
app.get("/api/diagnostics",(req,res)=>{
  const entries=diagnosticEntries(req.query.limit);
  const context={
    word:{lastSeenAt:wordLastSeenAt?new Date(wordLastSeenAt).toISOString():null,lastRoute:wordLastRoute||null,sessions:wordSessionDiagnostics(),conversions:wordConversionDiagnostics(),usage:wordUsageDiagnostics()},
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
    res.status(201).json({ok:true,duplicate:false,source});
    requestWordWindowFocus("browser","capture-window-requested",{sourceId:source.id});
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
  res.type("text/plain").send(wordFocusHandler?"OK":"STARTING");
  requestWordWindowFocus("word","focus-requested");
});
app.post("/api/word/vba/picker/start",express.text({type:"text/plain",limit:"512kb"}),(req,res)=>{
  cancelActiveWordConversionSession();
  cancelActiveWordUsageSession();
  const parsedSeed=parseWordCitationData(req.body),resolvedSeed=resolvePortableCitationItems(parsedSeed.items,sourceRows());
  const seed=resolvedSeed.complete&&parsedSeed.items.length
    ?serializeWordCitationData(parsedSeed.style,resolvedSeed.items)
    :req.body;
  const session=createWordPickerSession(seed);
  res.type("text/plain").send(session.id);
  requestWordWindowFocus("word","picker-window-requested",{sessionId:session.id});
});
app.get("/api/word/vba/picker/result/:id",(req,res)=>res.type("text/plain").send(consumeWordPickerSession(req.params.id)));
app.post("/api/word/vba/picker/ack/:id",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>acknowledgeWordPickerSession(req.params.id)?res.type("text/plain").send("OK"):res.status(404).type("text/plain").send("Citation request not found"));
app.post("/api/word/vba/picker/cancel/:id",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>cancelWordPickerSession(req.params.id)?res.type("text/plain").send("OK"):res.type("text/plain").send("ALREADY_ENDED"));
app.post("/api/word/vba/picker/cancel-active",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>{const session=visibleWordPickerSession();if(session)cancelWordPickerSession(session.id);res.type("text/plain").send(session?"CANCELLED":"NONE")});
app.post("/api/word/vba/conversion/start",express.text({type:"text/plain",limit:"8mb"}),(req,res)=>{
  const picker=visibleWordPickerSession();
  if(picker)cancelWordPickerSession(picker.id);
  cancelActiveWordUsageSession();
  const session=createWordConversionSession(req.body,sourceRows());
  if(!session.candidates.length){cancelWordConversionSession(session.id);return res.type("text/plain").send("NONE")}
  res.type("text/plain").send(session.id);
  requestWordWindowFocus("word-conversion","review-window-requested",{sessionId:session.id,candidates:session.candidates.length});
});
app.get("/api/word/vba/conversion/result/:id",(req,res)=>res.type("text/plain").send(consumeWordConversionSession(req.params.id)));
app.post("/api/word/vba/conversion/ack/:id",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>acknowledgeWordConversionSession(req.params.id)?res.type("text/plain").send("OK"):res.status(404).type("text/plain").send("Citation conversion request not found"));
app.post("/api/word/vba/conversion/cancel/:id",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>cancelWordConversionSession(req.params.id)?res.type("text/plain").send("OK"):res.type("text/plain").send("ALREADY_ENDED"));
app.post("/api/word/vba/conversion/cancel-active",express.text({type:"text/plain",limit:"1kb"}),(_req,res)=>res.type("text/plain").send(cancelActiveWordConversionSession()?"CANCELLED":"NONE"));
app.post("/api/word/vba/usage/start",express.text({type:"text/plain",limit:"8mb"}),(req,res)=>{
  const picker=visibleWordPickerSession();
  if(picker)cancelWordPickerSession(picker.id);
  cancelActiveWordConversionSession();
  const session=createWordUsageSession(req.body,sourceRows());
  if(!session.occurrences.length){cancelWordUsageSession(session.id);return res.type("text/plain").send("NONE")}
  res.type("text/plain").send(session.id);
  requestWordWindowFocus("word-usage","window-requested",{sessionId:session.id,occurrences:session.occurrences.length});
});
app.get("/api/word/vba/usage/result/:id",(req,res)=>res.type("text/plain").send(consumeWordUsageSession(req.params.id)));
app.post("/api/word/vba/usage/applied/:id/:occurrenceId",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>{
  const applied=acknowledgeWordUsageChange(req.params.id,req.params.occurrenceId,String(req.body||"").trim().toUpperCase()==="OK");
  if(applied===false)return res.status(404).type("text/plain").send("Citation occurrence not found");
  if(applied==null)return res.status(409).type("text/plain").send("Citation usage review is no longer active");
  res.type("text/plain").send("OK");
});
app.post("/api/word/vba/usage/cancel/:id",express.text({type:"text/plain",limit:"1kb"}),(req,res)=>cancelWordUsageSession(req.params.id)?res.type("text/plain").send("OK"):res.type("text/plain").send("ALREADY_ENDED"));
app.post("/api/word/vba/usage/cancel-active",express.text({type:"text/plain",limit:"1kb"}),(_req,res)=>res.type("text/plain").send(cancelActiveWordUsageSession()?"CANCELLED":"NONE"));
app.post("/api/word/vba/citation-set",express.text({type:"text/plain",limit:"512kb"}),(req,res)=>{
  const [citationData,contextData=""] = String(req.body||"").split(/\r?\n__RF_CONTEXT__\r?\n/,2);
  const parsed=parseWordCitationData(citationData),resolution=resolvePortableCitationItems(parsed.items,sourceRows());
  if(!resolution.renderable)return res.status(409).type("text/plain").send("One or more document citations are not connected to this imported Library. Open Citation Usage and choose Replace with Library source.");
  const contextParsed=parseWordCitationData(contextData),contextResolution=resolvePortableCitationItems(contextParsed.items,sourceRows());
  const contextSources=contextResolution.renderItems.map(item=>item.source);
  res.type("text/plain").send(formatCitation(resolution.renderItems.map(item=>item.source),resolution.renderItems,parsed.style,{contextSources}));
});
app.post("/api/word/vba/bibliography-set",express.text({type:"text/plain",limit:"64kb"}),(req,res)=>{
  const parsed=parseWordCitationData(req.body),resolution=resolvePortableCitationItems(parsed.items,sourceRows());
  if(!resolution.renderable)return res.status(409).type("text/plain").send("Some document citations must be relinked before the bibliography can be refreshed.");
  const entries=bibliographyEntries(resolution.renderItems.map(item=>item.source),parsed.style);
  res.type("text/plain").send(entries.map(({text})=>text).join("\r"));
});
app.get("/api/word/search",(req,res)=>{const q=String(req.query.q||"").trim().toLowerCase(),limit=Math.min(50,Math.max(1,Number(req.query.limit)||25));const rows=sourceRows().filter(s=>!q||`${s.title} ${s.authors} ${s.year} ${s.doi||""} ${(s.tags||[]).join(" ")}`.toLowerCase().includes(q)).slice(0,limit);res.json(rows)});
app.post("/api/word/citation",(req,res)=>{const items=Array.isArray(req.body.items)?req.body.items:[],style=req.body.style||DEFAULT_CITATION_STYLE;const get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");const sources=items.map(x=>get.get(x.id)).filter(Boolean).map(sourceFromRow);if(!sources.length)return res.status(422).json({error:"No valid ResearchFlow sources were selected"});res.json({text:formatCitation(sources,items,style),sourceIds:sources.map(x=>x.id),style})});
app.post("/api/word/bibliography",(req,res)=>{const ids=[...new Set((req.body.ids||[]).map(Number).filter(Boolean))],style=req.body.style||DEFAULT_CITATION_STYLE;const get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");const formatted=bibliographyEntries(ids.map(id=>get.get(id)).filter(Boolean).map(sourceFromRow),style);const entries=formatted.map(({source,text})=>({id:source.id,text}));res.json({style,entries,text:entries.map(x=>x.text).join("\n")})});
app.post("/api/word/sources",(req,res)=>{const ids=[...new Set((req.body.ids||[]).map(Number).filter(Boolean))],get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");res.json(ids.map(id=>get.get(id)).filter(Boolean).map(sourceFromRow))});
app.post("/api/word/vba/search",express.text({type:"text/plain",limit:"4kb"}),(req,res)=>{const q=String(req.body||"").trim().toLowerCase();const rows=sourceRows().filter(s=>!q||`${s.title} ${s.authors} ${s.year} ${s.doi||""} ${(s.tags||[]).join(" ")}`.toLowerCase().includes(q)).slice(0,30);res.type("text/plain").send(rows.map(s=>`${s.id}\t${String(s.title||"Untitled").replace(/[\t\r\n]/g," ")}\t${String(s.authors||"Unknown author").replace(/[\t\r\n]/g," ")}\t${s.year||"n.d."}`).join("\n"))});
app.post("/api/word/vba/citation",(req,res)=>{const id=Number(req.get("x-researchflow-source-id")),style=req.get("x-researchflow-style")||DEFAULT_CITATION_STYLE,locator=req.get("x-researchflow-locator")||"",number=Number(req.get("x-researchflow-number"))||1,get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL"),row=get.get(id);if(!row)return res.status(404).type("text/plain").send("Source not found");res.type("text/plain").send(formatCitation([sourceFromRow(row)],[{id,locator,label:"p.",number}],style))});
app.post("/api/word/vba/bibliography",(req,res)=>{const ids=[...new Set(String(req.get("x-researchflow-source-ids")||"").split(",").map(Number).filter(Boolean))],style=req.get("x-researchflow-style")||DEFAULT_CITATION_STYLE,get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");const entries=bibliographyEntries(ids.map(id=>get.get(id)).filter(Boolean).map(sourceFromRow),style);res.type("text/plain").send(entries.map(({text})=>text).join("\r"))});
const publicWordSession=()=>{const session=visibleWordPickerSession();return session?{id:session.id,style:session.style,items:session.items,editing:session.editing,status:session.status,createdAt:session.createdAt}:null};
const wordStatusPayload=()=>{
  const session=publicWordSession(),conversion=publicWordConversionSession(),usage=publicWordUsageSession();
  const revision=crypto.createHash("sha1").update(JSON.stringify({
    session:session&&[session.id,session.status,session.items.map(item=>[item.id,item.locator,item.portableKey||""])],
    conversion:conversion&&[conversion.id,conversion.status,conversion.focusCandidateId||"",conversion.summary],
    usage:usage&&[usage.id,usage.status,usage.occurrences.map(item=>[item.id,item.connectionStatus])],
  })).digest("base64url").slice(0,16);
  return {revision,connectorReady:Boolean(wordConnectorToken),wordConnected:Boolean(session||conversion||usage),lastSeenAt:wordLastSeenAt?new Date(wordLastSeenAt).toISOString():null,lastRoute:wordLastRoute||null,session,conversion,usage};
};
app.get("/api/desktop/word-status",(req,res)=>{
  const payload=wordStatusPayload();
  if(String(req.query.revision||"")===payload.revision)return res.json({unchanged:true,revision:payload.revision,wordConnected:payload.wordConnected});
  res.json(payload);
});
app.get("/api/desktop/word-picker/pending",(_req,res)=>{const session=pendingWordPickerSession();res.json({session:session?{id:session.id,style:session.style,items:session.items,editing:session.editing,createdAt:session.createdAt}:null})});
app.post("/api/desktop/word-picker/:id/complete",(req,res)=>{const allowed=new Map(sourceRows().map(source=>[source.id,source])),session=completeWordPickerSession(req.params.id,req.body,allowed);if(session===false)return res.status(422).json({error:"Select at least one saved source"});if(!session)return res.status(404).json({error:"The Word citation request has expired"});res.json({ok:true})});
app.post("/api/desktop/word-picker/:id/cancel",(req,res)=>cancelWordPickerSession(req.params.id)?res.json({ok:true}):res.status(404).json({error:"The Word citation request has expired"}));
app.post("/api/desktop/word-conversion/:id/complete",(req,res)=>{const allowed=new Map(sourceRows().map(source=>[source.id,source])),session=completeWordConversionSession(req.params.id,req.body,allowed);if(session===false)return res.status(422).json({error:"Approve at least one complete citation match"});if(!session)return res.status(404).json({error:"The Word citation conversion request has expired"});res.json({ok:true,replacements:session.replacements.length})});
app.post("/api/desktop/word-conversion/:id/focus",(req,res)=>{const focus=focusWordConversionCandidate(req.params.id,req.body?.candidateId);if(focus===false)return res.status(404).json({error:"The detected citation was not found"});if(!focus)return res.status(409).json({error:"The Word citation review is no longer active"});res.json({ok:true,candidateId:focus.id})});
app.post("/api/desktop/word-conversion/:id/cancel",(req,res)=>cancelWordConversionSession(req.params.id)?res.json({ok:true}):res.status(404).json({error:"The Word citation conversion request has expired"}));
app.post("/api/desktop/word-usage/:id/focus",(req,res)=>{const focus=focusWordUsageOccurrence(req.params.id,req.body?.occurrenceId);if(focus===false)return res.status(404).json({error:"The citation occurrence was not found"});if(!focus)return res.status(409).json({error:"The citation usage review is no longer active"});res.json({ok:true,occurrenceId:focus.id})});
app.post("/api/desktop/word-usage/:id/relink",(req,res)=>{const added=relinkWordUsageOccurrences(req.params.id,req.body?.occurrenceId||null);if(added===false)return res.status(404).json({error:"The citation occurrence was not found"});if(added==null)return res.status(409).json({error:"The citation usage review is no longer active"});if(!added)return res.status(422).json({error:"No safely matched citation is ready to relink"});res.json({ok:true,added})});
app.post("/api/desktop/word-usage/:id/replace",(req,res)=>{const allowed=new Map(sourceRows().map(source=>[source.id,source])),replaced=replaceWordUsageOccurrence(req.params.id,req.body?.occurrenceId,req.body?.items,allowed);if(replaced===false)return res.status(404).json({error:"The citation occurrence was not found"});if(replaced==null)return res.status(409).json({error:"The citation usage review is no longer active"});if(!replaced)return res.status(422).json({error:"Choose one different Library source for every citation item"});res.json({ok:true,replaced})});
app.post("/api/desktop/word-usage/:id/cancel",(req,res)=>cancelWordUsageSession(req.params.id)?res.json({ok:true}):res.status(404).json({error:"The citation usage review has expired"}));
app.post("/api/relevance/assess",async(req,res,next)=>{
  try{
    const ids=[...new Set((req.body?.sourceIds||[]).map(Number).filter(id=>Number.isInteger(id)&&id>0))].slice(0,10);
    const get=db.prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NULL");
    const sources=ids.map(id=>get.get(id)).filter(Boolean).map(sourceFromRow);
    if(!sources.length)return res.status(422).json({error:"Choose at least one saved ResearchFlow source"});
    const apiKey=secureIntegrations.getOpenAIKey?.()||process.env.OPENAI_API_KEY||"";
    const result=await assessCitationRelevance({
      sources,
      question:req.body?.question||"",
      context:req.body?.context||"",
      apiKey,
      model:"gpt-5.6-terra",
    });
    logDiagnostic("relevance","assessment-completed",{provider:result.provider,sourceCount:sources.length});
    res.json(result);
  }catch(error){
    if(error.code==="RELEVANCE_CONTEXT_REQUIRED")return res.status(422).json({error:error.message});
    next(error);
  }
});
app.post("/api/soundness/extract",soundnessUpload.single("file"),async(req,res,next)=>{
  try{
    if(!req.file)return res.status(422).json({error:"Choose a PDF, DOCX, RTF, TXT or Markdown document"});
    const fileName=path.basename(req.file.originalname).slice(0,260)||"Untitled document";
    const extracted=await extractDocumentText({buffer:req.file.buffer,fileName});
    logDiagnostic("soundness","document-opened",{fileName,wordCount:extracted.wordCount,pageCount:extracted.pageCount,truncated:extracted.truncated});
    res.json({...extracted,fileName});
  }catch(error){next(error)}
});
app.post("/api/soundness/analyze",async(req,res,next)=>{
  try{
    const scope=String(req.body?.libraryScope||"all");
    let sources=sourceRows(),scopeLabel="All Library sources";
    if(scope==="unfiled"){
      sources=sources.filter(source=>!source.project);
      scopeLabel="Library only — no project";
    }else if(scope.startsWith("project:")){
      const projectId=Number(scope.slice(8));
      const project=projectRows().find(item=>item.id===projectId);
      if(!project)return res.status(422).json({error:"Choose a saved Library project"});
      sources=sources.filter(source=>Number(source.project)===projectId);
      scopeLabel=`Project: ${project.name}`;
    }else if(scope!=="all")return res.status(422).json({error:"Choose a valid Library source scope"});
    const result=await assessDocumentSoundness({
      text:req.body?.text||"",
      fileName:req.body?.fileName||"Untitled document",
      documentType:req.body?.documentType||"proposal",
      researchQuestion:req.body?.researchQuestion||"",
      inputMode:req.body?.inputMode||"file",
      pageCount:req.body?.pageCount||null,
      sourceCharacterCount:req.body?.sourceCharacterCount||null,
      sourceWordCount:req.body?.sourceWordCount||null,
      sourceTruncated:Boolean(req.body?.sourceTruncated),
      sources,
      libraryScope:scopeLabel,
      apiKey:req.body?.useAI?(secureIntegrations.getOpenAIKey?.()||process.env.OPENAI_API_KEY||""):"",
      model:"gpt-5.6-terra",
    });
    logDiagnostic("soundness","review-completed",{provider:result.provider,documentType:result.document.type,wordCount:result.document.wordCount,sourceCount:sources.length,claimCount:result.claims.length});
    res.json(result);
  }catch(error){
    if(error.code==="SOUNDNESS_TEXT_TOO_SHORT")return res.status(422).json({error:error.message});
    next(error);
  }
});
app.post("/api/soundness/discover",async(req,res,next)=>{
  try{
    const result=await discoverScholarlySources({
      claim:req.body?.claim||"",
      researchQuestion:req.body?.researchQuestion||"",
      typeFilter:req.body?.typeFilter||"all",
      existingSources:sourceRows(),
      limit:req.body?.limit||12,
    });
    logDiagnostic("soundness","scholarly-discovery-completed",{
      typeFilter:result.typeFilter,
      resultCount:result.results.length,
      providers:result.providers.map(provider=>({id:provider.id,ok:provider.ok})),
      cached:result.cached,
    });
    res.json(result);
  }catch(error){
    if(error.code==="SCHOLARLY_QUERY_TOO_SHORT")return res.status(422).json({error:error.message});
    next(error);
  }
});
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
      "INSERT INTO projects(global_id,name,description,icon,color,progress,due) VALUES(?,?,?,?,?,?,?)",
    )
    .run(
      `rfp:${crypto.randomUUID()}`,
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
app.get("/api/project-profiles/export", async (req, res, next) => {
  try {
    const scope = req.query.scope === "project" ? "project" : "all";
    const projectId = scope === "project" ? validProjectId(req.query.projectId) : null;
    if (scope === "project" && !projectId)
      return res.status(404).json({ error: "Choose a saved project to export" });
    const profile = await createProjectProfileArchive({
      scope,
      projectId,
      appVersion: APP_VERSION,
    });
    logDiagnostic("project-profile", "exported", {
      scope,
      projectId,
      counts: profile.manifest.counts,
      warnings: profile.manifest.warnings.length,
    });
    res
      .type("application/vnd.researchflow.profile+zip")
      .attachment(profile.filename)
      .send(profile.buffer);
  } catch (error) {
    next(error);
  }
});
app.post(
  "/api/project-profiles/import",
  projectProfileUpload.single("file"),
  async (req, res, next) => {
    try {
      if (!req.file)
        return res.status(422).json({ error: "Choose a ResearchFlow .rfprofile file" });
      const report = await importProjectProfileArchive(req.file.buffer);
      logDiagnostic("project-profile", "imported", {
        profileName: report.profileName,
        scope: report.scope,
        projectsCreated: report.projectsCreated,
        projectsMatched: report.projectsMatched,
        sourcesAdded: report.sourcesAdded,
        sourcesReused: report.sourcesReused,
        sourcesInTrash: report.sourcesInTrash,
        attachmentsAdded: report.attachmentsAdded,
        warnings: report.warnings.length,
      });
      res.status(201).json(report);
    } catch (error) {
      next(error);
    }
  },
);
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
const prepareRdfProjectAssignments = (
  items,
  preserveCollections,
  destinationMode = null,
) => {
  if (!preserveCollections || !Array.isArray(items)) return items;
  const hasExplicitDestination = ["library", "existing", "new"].includes(
    destinationMode,
  );
  const byName = new Map(
    projectRows().map((project) => [project.name.trim().toLowerCase(), project]),
  );
  return items.map((item) => {
    const collections = [
      ...new Set(
        (Array.isArray(item?.rdfCollections) ? item.rdfCollections : [])
          .map((name) => String(name || "").trim())
          .filter(Boolean),
      ),
    ];
    if (!collections.length) return item;
    let project = null;
    if (!item.project && !hasExplicitDestination) {
      const name = collections[0];
      project = byName.get(name.toLowerCase());
      if (!project) {
        const result = db
          .prepare(
            "INSERT INTO projects(global_id,name,description,icon,color,progress,due) VALUES(?,?,?,?,?,?,?)",
          )
          .run(
            `rfp:${crypto.randomUUID()}`,
            name,
            "Imported from a Zotero RDF collection.",
            "◇",
            "#6558d9",
            0,
            "",
          );
        project = projectRows().find(
          (entry) => entry.id === Number(result.lastInsertRowid),
        );
        byName.set(name.toLowerCase(), project);
        logDiagnostic("projects", "created-from-zotero-rdf", {
          projectId: project.id,
          collection: name,
        });
      }
    }
    return {
      ...item,
      project: item.project || project?.id || null,
      tags: [
        ...new Set([
          ...(Array.isArray(item.tags) ? item.tags : []),
          ...collections.map((name) => `Zotero collection: ${name}`),
        ]),
      ],
    };
  });
};
app.post("/api/sources/bulk", (req, res, next) => {
  try {
    const items = prepareRdfProjectAssignments(
      req.body?.items,
      Boolean(req.body?.preserveCollections),
      req.body?.destinationMode || null,
    );
    const outcome = importSourcesIndividually(items, {
      insertSource,
      getExistingSources: () => [...sourceRows(), ...sourceRows({ trash: true })],
    });
    logDiagnostic("sources", "bulk-import-completed", {
      ...outcome.summary,
      destinationMode: req.body?.destinationMode || "legacy",
    });
    res.status(outcome.summary.added ? 201 : 200).json(outcome);
  } catch (e) {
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
    normalizeDoi(s.doi) || null,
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
  const deleted = db
    .prepare("SELECT * FROM sources WHERE id=? AND deleted_at IS NOT NULL")
    .get(req.params.id);
  if (!deleted)
    return res.status(404).json({ error: "Deleted source not found" });
  const conflict = findDuplicateSource(sourceFromRow(deleted), sourceRows());
  if (conflict) {
    return res.status(409).json({
      error: `Cannot restore this source because “${conflict.source.title}” is already active in the Library. Delete one of the records permanently first.`,
    });
  }
  const x = db
    .prepare(
      "UPDATE sources SET deleted_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NOT NULL",
    )
    .run(req.params.id);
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
        if (ext === ".rdf") {
          const structured = parseZoteroRdf(req.file.buffer);
          return res.json({
            count: structured.length,
            references: structured,
            format: "zotero-rdf",
            collections: [
              ...new Set(structured.flatMap((reference) => reference.rdfCollections || [])),
            ],
          });
        } else if (ext === ".docx")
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
  ref = { ...ref, doi: normalizeDoi(ref.doi) || undefined };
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

const crossrefHeaders = {
  "User-Agent": `ResearchFlow/${APP_VERSION} (metadata refresh; mailto:support@researchflow.local)`,
};
const crossrefRecord = async (doi) => {
  const normalized = normalizeDoi(doi);
  if (!normalized) return null;
  const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(normalized)}`, {
    headers: crossrefHeaders,
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Crossref returned HTTP ${response.status}`);
  const data = await response.json();
  return data.message ? crossrefToReference(data.message, "") : null;
};
const crossrefCandidates = async (source) => {
  const query = [source.title, source.authors, source.year, source.publication].filter(Boolean).join(". ");
  if (!query.trim()) return [];
  const params = new URLSearchParams({ "query.bibliographic": query, rows: "5" });
  const response = await fetch(`https://api.crossref.org/works?${params}`, {
    headers: crossrefHeaders,
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Crossref returned HTTP ${response.status}`);
  const data = await response.json();
  return (data.message?.items || []).map((item) => crossrefToReference(item, ""));
};
const saveRecalibratedSource = (source) => {
  db.prepare(
    `UPDATE sources SET title=@title,authors=@authors,creators=@creators,year=@year,date=@date,type=@type,
      publication=@publication,publisher=@publisher,volume=@volume,issue=@issue,pages=@pages,
      article_number=@articleNumber,language=@language,short_title=@shortTitle,issn=@issn,doi=@doi,url=@url,
      abstract=@abstract,verification_notes=@verificationNotes,metadata_complete=@complete,
      metadata_source=@metadataSource,updated_at=CURRENT_TIMESTAMP WHERE id=@id AND deleted_at IS NULL`,
  ).run({
    ...source,
    creators: JSON.stringify(source.creators || []),
    verificationNotes: JSON.stringify(source.verificationNotes || []),
  });
};
const libraryRecalibration = createLibraryRecalibrationManager({
  listSources: () => sourceRows(),
  fetchByDoi: crossrefRecord,
  searchCandidates: crossrefCandidates,
  saveSource: saveRecalibratedSource,
});

app.post("/api/references/verify", async (req, res) => {
  const refs = prepareReferencesForVerification(req.body.references || []),
    results = [];
  for (let i = 0; i < refs.length; i += 5)
    results.push(...(await Promise.all(refs.slice(i, i + 5).map(lookup))));
  res.json({ results });
});
app.post("/api/library/recalibration", (_req, res) => {
  const started = libraryRecalibration.start();
  logDiagnostic("library", started.existing ? "recalibration-already-running" : "recalibration-started", {
    jobId: started.job.id,
    total: started.job.total,
  });
  res.status(started.existing ? 200 : 202).json(started.job);
});
app.get("/api/library/recalibration/:id", (req, res) => {
  const job = libraryRecalibration.get(req.params.id);
  if (!job) return res.status(404).json({ error: "Library refresh job not found" });
  res.json(job);
});
app.delete("/api/library/recalibration/:id", (req, res) => {
  if (!libraryRecalibration.cancel(req.params.id)) return res.status(409).json({ error: "Library refresh is no longer running" });
  res.json({ ok: true });
});
app.post("/api/references/export", (req, res) => {
  const { items = [], format = "csv", style = DEFAULT_CITATION_STYLE } = req.body;
  const enriched = deduplicateSources(items).map((item) => ({
    ...item,
    projectName:
      projectRows().find((project) => project.id === Number(item.project))?.name ||
      item.projectName ||
      "",
  }));
  const body =
    format === "rdf"
      ? exportZoteroRdf(enriched, projectRows())
      : exportReferences(enriched, format, style);
  res
    .type(format === "csv" ? "text/csv" : format === "rdf" ? "application/rdf+xml" : "text/plain")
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
export function startServer(port = PORT, connectorToken = process.env.RESEARCHFLOW_CONNECTOR_TOKEN || "", focusHandler = null, integrations = {}) {
  wordConnectorToken=connectorToken;
  wordFocusHandler=typeof focusHandler==="function"?focusHandler:null;
  secureIntegrations=integrations&&typeof integrations==="object"?integrations:{};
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
