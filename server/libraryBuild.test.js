import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=(name)=>fs.readFileSync(path.join(root,name),"utf8");

test("library workbench exposes persistent research-manager tools",()=>{
  const component=read("src/LibraryWorkbench.jsx");
  for(const label of ["All references","Duplicate items","Recently added","Source notes","Attachments","Related sources","Citation key"])
    assert.match(component,new RegExp(label));
  assert.match(component,/\/api\/sources\/\$\{selectedId\}\/attachments/);
  assert.match(component,/\/api\/sources\/\$\{selectedId\}\/related/);
});

test("database schema persists richer metadata, files, and relations",()=>{
  const database=read("server/db.js");
  for(const token of ["CREATE TABLE IF NOT EXISTS attachments","CREATE TABLE IF NOT EXISTS source_relations","citation_key","verification_notes","publisher","related_count","creators TEXT","accessed TEXT","issn TEXT","article_number TEXT"])
    assert.match(database,new RegExp(token));
  const api=read("server/index.js");
  assert.match(api,/app\.get\("\/api\/sources\/:id\/details"/);
  assert.match(api,/app\.post\("\/api\/sources\/:id\/attachments"/);
  assert.match(api,/100\*1024\*1024/);
});

test("browser connector is paired, authenticated, and packaged independently from Word",()=>{
  const api=read("server/index.js");
  const manifest=JSON.parse(read("browser-extension/manifest.json"));
  const packageJson=JSON.parse(read("package.json"));
  assert.equal(manifest.manifest_version,3);
  assert.match(api,/\/api\/browser\/pairing\/start/);
  assert.match(api,/\/api\/browser\/pairing\/complete/);
  assert.match(api,/\/api\/browser\/capture/);
  assert.match(api,/\/api\/browser\/diagnostic/);
  assert.match(api,/x-researchflow-browser-token/);
  assert.match(read("browser-extension/content.js"),/citation_author/);
  assert.match(read("browser-extension/content.js"),/application\/ld\+json/);
  assert.match(read("browser-extension/content.js"),/__researchFlowContentReaderInstalled/);
  assert.ok(packageJson.build.extraResources.some(resource=>resource.from==="browser-extension"));
  assert.ok(packageJson.build.files.includes("shared/**/*"));
  assert.match(read("browser-extension/popup.html"),/id="project"/);
  assert.match(read("browser-extension/background.js"),/projectId/);
  assert.match(read("browser-extension/background.js"),/chrome\.scripting\.executeScript/);
  assert.ok(manifest.permissions.includes("scripting"));
  assert.match(api,/browserDefaultProjectId/);
  assert.match(api,/updateAvailable/);
});

test("developer diagnostics and real project creation are exposed in the app",()=>{
  const app=read("src/App.jsx"),api=read("server/index.js"),diagnostics=read("server/diagnostics.js");
  assert.match(app,/Developer diagnostics/);
  assert.match(app,/DiagnosticsWindow/);
  assert.match(app,/ProjectEditor/);
  assert.doesNotMatch(app,/window\.prompt\("Project name"\)/);
  assert.match(api,/\/api\/diagnostics/);
  assert.match(api,/\/api\/settings/);
  assert.match(diagnostics,/\[redacted\]/);
  assert.match(diagnostics,/MAX_LOG_BYTES/);
});

test("Windows builder is deterministic and records actionable failures",()=>{
  const packageJson=JSON.parse(read("package.json"));
  assert.equal(packageJson.build.win.icon,"build-resources/icon.ico");
  assert.equal(packageJson.build.win.signAndEditExecutable,undefined);
  assert.doesNotMatch(JSON.stringify(packageJson.dependencies),/latest/);
  assert.match(read("Build-ResearchFlow.bat"),/npm ci/);
  assert.match(read("Build-ResearchFlow.bat"),/npx electron-builder --win nsis --publish never/);
});

test("reference verification explains results and never stores display placeholders",()=>{
  const importer=read("src/ImportReferences.jsx");
  const api=read("server/index.js");
  assert.match(importer,/showVerificationDetails/);
  assert.match(importer,/verificationNotes/);
  assert.match(importer,/Metadata was edited manually/);
  assert.doesNotMatch(importer,/project:\s*1/);
  assert.doesNotMatch(importer,/confidence\s*\|\|\s*45/);
  assert.doesNotMatch(importer,/authors:\s*r\.authors\s*\|\|\s*["']Unknown author/);
  assert.match(importer,/verificationNotes:\s*r\.verificationNotes/);
  assert.match(read("src/LibraryWorkbench.jsx"),/Import verification/);
  assert.match(api,/service-unavailable/);
  assert.match(api,/AbortSignal\.timeout\(12_000\)/);
  assert.match(api,/hasConflict/);
  assert.match(api,/A source title is required/);
  assert.doesNotMatch(read("src/App.jsx"),/\?\s*80\s*:\s*45/);
});

test("desktop citation window and Word requests have an explicit lifecycle",()=>{
  const app=read("src/App.jsx");
  const picker=read("src/WordCitationPicker.jsx");
  const desktop=read("electron/main.cjs");
  const api=read("server/index.js");
  assert.match(app,/WordConnectorPanel/);
  assert.match(app,/Citation window/);
  assert.match(app,/openCitationWindow/);
  assert.match(app,/desktopOnly/);
  assert.match(app,/Open citation window/);
  assert.match(app,/Refresh connection/);
  assert.match(app,/JSON\.stringify\(current\) === JSON\.stringify\(data\)/);
  assert.match(picker,/Copy citation/);
  assert.match(picker,/onDismiss/);
  assert.doesNotMatch(app,/wordPickerHiddenId/);
  assert.doesNotMatch(picker,/word-picker-hidden/);
  assert.match(api,/\/api\/desktop\/word-status/);
  assert.match(api,/wordConnected:Boolean\(session\)/);
  assert.match(api,/picker\/ack/);
  assert.match(api,/req\.path === "\/desktop\/word-status"/);
  assert.match(desktop,/requestSingleInstanceLock/);
  assert.match(desktop,/render-process-gone/);
});
