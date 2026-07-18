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

test("upgrade keeps the profile by default and confirms destructive cleanup", () => {
  const installer = read("installer/word-template.nsh");
  assert.match(installer, /MB_DEFBUTTON1/);
  assert.match(installer, /\/SD IDYES IDYES keepResearchFlowProfile/);
  assert.match(installer, /MB_DEFBUTTON2/);
  assert.match(installer, /\/SD IDNO IDYES deleteResearchFlowProfile/);
  assert.match(installer, /RMDir \/r \"\$APPDATA\\ResearchFlow\"/);
});

test("package and installer output use version 3.5.3", () => {
  const packageJson = JSON.parse(read("package.json"));
  assert.equal(packageJson.version, "3.5.3");
  assert.equal(packageJson.author, "Rifat.Echo");
  assert.match(read("Build-ResearchFlow.bat"), /ResearchFlow-Setup-3\.5\.3\.exe/);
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
  assert.match(desktop,/startServer\(8787,connectorToken,focusMainWindow\)/);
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
