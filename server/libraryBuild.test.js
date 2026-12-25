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

test("portable project profiles preserve a complete project workspace",()=>{
  const app=read("src/App.jsx");
  const api=read("server/index.js");
  const profiles=read("server/projectProfiles.js");
  const database=read("server/db.js");
  for(const label of ["Import profile","Export Library profile","Portable ResearchFlow profiles","Profile import complete"])
    assert.match(app,new RegExp(label));
  assert.match(api,/\/api\/project-profiles\/export/);
  assert.match(api,/\/api\/project-profiles\/import/);
  assert.match(api,/300\*1024\*1024/);
  assert.match(profiles,/researchflow-profile/);
  assert.match(profiles,/manifest\.json/);
  assert.match(profiles,/includesSecureKeys:\s*false/);
  assert.match(profiles,/source_relations/);
  assert.match(profiles,/attachmentsAdded/);
  assert.match(database,/project_global_id_unique/);
  assert.match(database,/globalId:project\.global_id/);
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
  assert.match(diagnostics,/eventLoopDelayMs/);
  assert.match(diagnostics,/heapUsedMb/);
});

test("Windows builder is deterministic and records actionable failures",()=>{
  const packageJson=JSON.parse(read("package.json"));
  const builder=read("Build-ResearchFlow.bat");
  const preflight=read("Check-ResearchFlow-Build.bat");
  assert.equal(packageJson.build.win.icon,"build-resources/icon.ico");
  assert.equal(packageJson.build.win.signAndEditExecutable,undefined);
  assert.equal(packageJson.devDependencies["electron-builder"],"26.15.7");
  assert.equal(packageJson.build.toolsets.winCodeSign,"1.1.0");
  assert.doesNotMatch(JSON.stringify(packageJson.dependencies),/latest/);
  assert.match(builder,/Check-ResearchFlow-Build\.bat/);
  assert.match(builder,/npm ci/);
  assert.match(builder,/npm cache verify/);
  assert.match(builder,/npx electron-builder --win nsis --publish never/);
  assert.match(builder,/npm run verify:win-native/);
  assert.equal(packageJson.scripts["verify:win-native"],"node scripts\/verify-windows-native-modules.mjs");
  const nativeVerifier=read("scripts/verify-windows-native-modules.mjs");
  assert.match(nativeVerifier,/better_sqlite3\.node/);
  assert.match(nativeVerifier,/skia\.win32-x64-msvc\.node/);
  assert.match(nativeVerifier,/0x8664/);
  assert.match(preflight,/winget\.exe install --id OpenJS\.NodeJS\.LTS/);
  assert.match(preflight,/electron-builder\\Cache\\winCodeSign/);
  assert.doesNotMatch(builder,/Developer Mode|runAs|symlink/i);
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

test("bulk imports report each record, support selection controls, and target projects",()=>{
  const importer=read("src/ImportReferences.jsx");
  const app=read("src/App.jsx");
  const api=read("server/index.js");
  const workbench=read("src/LibraryWorkbench.jsx");
  for(const label of ["Select all","Select verified","Select none","Add verified","Add all selected","Add this source","Import to Library only","Add to an existing project","Create a new project"])
    assert.match(importer,new RegExp(label));
  assert.match(importer,/importStatus/);
  assert.match(importer,/targetProject/);
  assert.match(importer,/destinationMode/);
  assert.match(importer,/onCreateProject/);
  assert.match(app,/createProjectForImport/);
  assert.match(app,/destinationMode:\s*options\.destinationMode/);
  assert.match(api,/importSourcesIndividually/);
  assert.match(api,/bulk-import-completed/);
  assert.match(api,/hasExplicitDestination/);
  assert.match(api,/sourceRows\(\{ trash: true \}\)/);
  assert.match(app,/Delete permanently/);
  assert.match(app,/\/api\/sources\/\$\{id\}\/permanent/);
  assert.match(importer,/globalId: r\.globalId/);
  assert.match(api,/\["library", "existing", "new"\]/);
  assert.match(workbench,/library-project-action/);
  assert.match(workbench,/Added to \$\{project\.name\}/);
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
  assert.match(api,/wordConnected:Boolean\(session\|\|conversion\|\|usage\)/);
  assert.match(api,/unchanged:true,revision/);
  assert.match(app,/wordStatusRevision/);
  assert.match(app,/nextDelay = data\.wordConnected \? 2200 : 5000/);
  assert.match(api,/picker\/ack/);
  assert.match(api,/req\.path === "\/desktop\/word-status"/);
  assert.match(desktop,/requestSingleInstanceLock/);
  assert.match(desktop,/render-process-gone/);
  assert.match(desktop,/runtime-sample/);
});

test("Zotero RDF, live citation usage, and relevance review are packaged",()=>{
  const api=read("server/index.js");
  const importer=read("src/ImportReferences.jsx");
  const usage=read("src/WordCitationUsage.jsx");
  const vba=read("word-template/ResearchFlow.bas");
  const desktop=read("electron/main.cjs");
  assert.match(api,/parseZoteroRdf/);
  assert.match(api,/exportZoteroRdf/);
  assert.match(importer,/Zotero RDF/);
  assert.match(importer,/preserveCollections/);
  assert.match(vba,/Public Sub RFReviewCitationUsage/);
  assert.match(vba,/CitationUsagePayload/);
  assert.match(api,/\/api\/desktop\/word-usage/);
  assert.match(usage,/Go to citation in Word/);
  assert.match(usage,/Assess relevance/);
  assert.match(usage,/Relink all safe matches/);
  assert.match(usage,/Make citation portable/);
  assert.match(usage,/Reconnect every citation item/);
  assert.match(usage,/Repair citation in Word/);
  assert.match(api,/\/api\/relevance\/assess/);
  assert.match(api,/\/api\/desktop\/word-usage\/:id\/relink/);
  assert.match(desktop,/safeStorage\.encryptString/);
  assert.match(desktop,/safeStorage\.decryptString/);
});

test("Citation Usage has an opaque light and dark surface",()=>{
  const styles=read("src/styles.css");
  for(const variable of ["--bg: #f7f7f5","--surface: #fff","--text: #26252d","--bg: #201f25","--surface: #28262e"])
    assert.match(styles,new RegExp(variable.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
  assert.match(styles,/\.citation-usage-window \{[^}]*background: var\(--bg\)/);
  assert.match(styles,/\.usage-row \{[^}]*background: var\(--surface\)/);
});

test("installer is ready-made, location-selectable, and installs the Word template",()=>{
  const packageJson=JSON.parse(read("package.json"));
  const installer=read("installer/word-template.nsh");
  const standaloneInstaller=read("installer/standalone.nsi");
  const wordInstaller=read("word-template/Install-WordTemplate.ps1");
  assert.equal(packageJson.build.nsis.oneClick,false);
  assert.equal(packageJson.build.nsis.allowToChangeInstallationDirectory,true);
  assert.match(installer,/Install-WordTemplate\.ps1/);
  assert.match(installer,/IDRETRY installResearchFlowWordTemplate/);
  assert.match(standaloneInstaller,/MUI_PAGE_DIRECTORY/);
  assert.match(standaloneInstaller,/Your existing ResearchFlow profile and Library are preserved/);
  assert.match(standaloneInstaller,/Install-WordTemplate\.ps1/);
  assert.match(standaloneInstaller,/CreateShortcut "\$DESKTOP\\ResearchFlow\.lnk"/);
  assert.match(standaloneInstaller,/\/x "electron\.exe" \/x "\.ResearchFlow\.exe\.\*"/);
  assert.match(wordInstaller,/Microsoft\\Word\\STARTUP/);
  assert.match(wordInstaller,/Copy-Item \$source \$template -Force/);
});

test("shared Word citations carry portable identities and can be relinked",()=>{
  const sessions=read("server/wordSessions.js");
  const usage=read("server/wordUsageSessions.js");
  const api=read("server/index.js");
  const vba=read("word-template/ResearchFlow.bas");
  assert.match(sessions,/portableKey/);
  assert.match(sessions,/sourcePortableKey/);
  assert.match(usage,/resolvePortableCitationItems/);
  assert.match(usage,/relinkWordUsageOccurrences/);
  assert.match(usage,/replaceWordUsageOccurrence/);
  assert.match(api,/resolvePortableCitationItems\(parsed\.items,sourceRows\(\)\)/);
  assert.match(api,/word-usage\/:id\/replace/);
  assert.match(vba,/ApplyUsageRelink/);
  assert.match(vba,/FindUsageCitation/);
  assert.match(vba,/RemoveCitationVariableIfUnused/);
  assert.match(vba,/ItemField\(fields, 6\)/);
  assert.match(vba,/usage\/applied/);
  assert.match(usage,/CHANGE_ACK_TIMEOUT_MS/);
});

test("renderer resources and icon imports stay bounded",()=>{
  const app=read("src/App.jsx");
  const icons=read("src/Icon.jsx");
  const desktop=read("electron/main.cjs");
  assert.doesNotMatch(app,/import \* as Icons from "lucide-react"/);
  assert.match(icons,/from "lucide-react"/);
  assert.match(app,/activeController\?\.abort\(\)/);
  assert.match(desktop,/rendererReloadTimer/);
});

test("Soundness Review is isolated, type-aware, and connected to saved Library evidence",()=>{
  const app=read("src/App.jsx");
  const navigation=read("src/data.js");
  const reviewer=read("src/SoundnessReview.jsx");
  const soundness=read("server/soundness.js");
  const api=read("server/index.js");
  assert.match(navigation,/Soundness Review/);
  assert.match(app,/SoundnessReview/);
  for(const label of ["Research proposal","Academic essay","Thesis","Dissertation","Research report","Journal article","document soundness","Evidence, Library and external research cross-check","Find journals & theses"])
    assert.match(reviewer,new RegExp(label));
  assert.match(reviewer,/PDF, DOCX, RTF, TXT or Markdown/);
  assert.match(reviewer,/Your file is not added to the Library/);
  assert.match(reviewer,/Use AI-assisted contextual review/);
  assert.match(reviewer,/useAI/);
  assert.match(soundness,/TYPE_CRITERIA/);
  assert.match(soundness,/store: false/);
  assert.match(api,/\/api\/soundness\/extract/);
  assert.match(api,/\/api\/soundness\/analyze/);
  assert.match(api,/\/api\/soundness\/discover/);
  assert.match(reviewer,/Crossref and DataCite/);
  assert.match(reviewer,/entire extracted document/);
  assert.doesNotMatch(api,/CREATE TABLE.*soundness/i);
});
