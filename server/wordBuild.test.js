import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

test("ships the complete ResearchFlow Word ribbon", () => {
  const ribbon = read("word-template/ribbon.xml");
  for (const callback of [
    "RFAddEditCitation",
    "RFConvertCitations",
    "RFReviewCitationUsage",
    "RFAddEditBibliography",
    "RFAddAnnotation",
    "RFAddNote",
    "RFDocumentPreferences",
    "RFRefresh",
    "RFUnlinkCitations",
    "RFOpenApp",
    ])
    assert.match(ribbon, new RegExp(`onAction=\"${callback}\"`));
  for (const image of [
    "rfCitation",
    "rfConvert",
    "rfUsage",
    "rfBibliography",
    "rfAnnotation",
    "rfNote",
    "rfPreferences",
    "rfRefresh",
    "rfUnlink",
    "rfOpen",
  ])
    assert.match(ribbon, new RegExp(`image=\"${image}\"`));
});

test("Word citation Find and Replace is reviewable and creates live fields", () => {
  const ribbon = read("word-template/ribbon.xml");
  const vba = read("word-template/ResearchFlow.bas");
  const server = read("server/index.js");
  const reviewer = read("src/WordCitationConverter.jsx");
  assert.match(ribbon, /label="Citation Find\/Replace"/);
  assert.match(vba, /Public Sub RFConvertCitations/);
  assert.match(vba, /MaskedDocumentText/);
  assert.match(vba, /RangeContainsResearchFlowControl/);
  assert.match(vba, /ContentControls\.Add\(wdContentControlRichText/);
  assert.match(vba, /\/api\/word\/vba\/conversion\/start/);
  assert.match(server, /\/api\/word\/vba\/conversion\/result/);
  assert.match(server, /\/api\/desktop\/word-conversion/);
  assert.match(reviewer, /Tag full matches/);
  assert.match(reviewer, /Tag full \+ semi/);
  assert.match(reviewer, /Tag all resolved/);
  assert.match(reviewer, /Replace this citation/);
  assert.match(reviewer, /Replace all tagged/);
  assert.match(reviewer, /Find in document/);
  assert.match(vba, /FocusConversionRange/);
  assert.match(server, /\/api\/desktop\/word-conversion\/:id\/focus/);
  assert.match(reviewer, /No reliable match/);
});

test("upgrade keeps the profile by default and confirms destructive cleanup", () => {
  const installer = read("installer/word-template.nsh");
  assert.match(installer, /MB_DEFBUTTON1/);
  assert.match(installer, /\/SD IDYES IDYES keepResearchFlowProfile/);
  assert.match(installer, /MB_DEFBUTTON2/);
  assert.match(installer, /\/SD IDNO IDYES deleteResearchFlowProfile/);
  assert.match(installer, /RMDir \/r \"\$APPDATA\\ResearchFlow\"/);
});

test("package and installer output use version 3.8.9", () => {
  const packageJson = JSON.parse(read("package.json"));
  const builder = read("Build-ResearchFlow.bat");
  assert.equal(packageJson.version, "3.8.9");
  assert.equal(packageJson.author, "Rifat.Echo");
  assert.match(builder, /set "RF_VERSION=3\.8\.9"/);
  assert.match(builder, /ResearchFlow-Setup-%RF_VERSION%\.exe/);
});

test("Word uses the authenticated desktop connector without requiring a URL handler",()=>{
  const vba=read("word-template/ResearchFlow.bas");
  const server=read("server/index.js");
  const desktop=read("electron/main.cjs");
  const installer=read("installer/word-template.nsh");
  assert.doesNotMatch(vba,/researchflow:\/\//i);
  assert.match(vba,/HKCU\\Software\\ResearchFlow\\InstallPath/);
  assert.match(vba,/\/api\/word\/ping/);
  assert.match(vba,/\/api\/word\/focus/);
  assert.match(server,/app\.get\("\/api\/word\/ping"/);
  assert.match(server,/app\.post\("\/api\/word\/focus"/);
  assert.match(desktop,/startServer\(8787,connectorToken,focusMainWindow,secureKeyStore\)/);
  assert.match(desktop,/setAlwaysOnTop\(true\)/);
  assert.match(vba,/AppActivate\(taskId\)/);
  assert.match(vba,/CitationCommandRunning/);
  assert.match(vba,/CitationFinished:/);
  assert.match(vba,/SetRequestHeader "Connection", "close"/);
  assert.match(vba,/SetTimeouts 2000, 2000, 3000, 10000/);
  assert.doesNotMatch(vba,/sessionId = RFRequest\([^\n]+\)[\s\S]{0,160}If Not FocusResearchFlow/);
  assert.match(server,/picker-window-requested/);
  assert.match(server,/res\.set\("Connection","close"\)/);
  assert.match(vba,/\/api\/word\/vba\/picker\/ack\//);
  assert.match(vba,/\/api\/word\/vba\/picker\/cancel-active/);
  assert.match(vba,/\/api\/word\/vba\/picker\/cancel\//);
  assert.match(vba,/Sleep 250/);
  assert.match(vba,/Sleep 500/);
  assert.doesNotMatch(vba,/Sleep 700/);
  assert.match(installer,/WriteRegStr HKCU "Software\\ResearchFlow" "InstallPath"/);
});

test("Word bibliography and IEEE order deduplicate by portable work identity",()=>{
  const vba=read("word-template/ResearchFlow.bas");
  const server=read("server/index.js");
  assert.match(vba,/CitationIdentityKey/);
  assert.match(vba,/seen\.Exists\(identityKey\)/);
  assert.match(vba,/order\(identityKey\)/);
  assert.match(server,/bibliographyEntries\(resolution\.renderItems/);
  assert.match(server,/__RF_CONTEXT__/);
});

test("NSIS keeps the proven install hook structure and safe profile choice",()=>{
  const installer=read("installer/word-template.nsh");
  assert.doesNotMatch(installer,/hasPer(?:User|Machine)Installation/);
  assert.doesNotMatch(installer,/MUI_HEADER_TEXT|nsDialogs|customPage/);
  assert.match(installer,/!macro customInstall/);
  assert.match(installer,/MB_DEFBUTTON1/);
  assert.match(installer,/MB_DEFBUTTON2/);
  assert.match(installer,/\/SD IDYES/);
  const packageJson=JSON.parse(read("package.json"));
  assert.equal(packageJson.build.nsis.warningsAsErrors,false);
});
