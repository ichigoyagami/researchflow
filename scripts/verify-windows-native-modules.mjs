import fs from "node:fs";
import path from "node:path";

const appRoot = path.resolve(process.argv[2] || "release/win-unpacked");
const resources = path.join(appRoot, "resources");

const modules = [
  {
    name: "better-sqlite3",
    candidates: [
      path.join(resources, "app.asar.unpacked", "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node")
    ]
  },
  {
    name: "@napi-rs/canvas",
    candidates: [
      path.join(resources, "app.asar.unpacked", "node_modules", "@napi-rs", "canvas-win32-x64-msvc", "skia.win32-x64-msvc.node"),
      path.join(resources, "node_modules", "@napi-rs", "canvas-win32-x64-msvc", "skia.win32-x64-msvc.node")
    ]
  }
];

function isWindowsPeX64(file) {
  const data = fs.readFileSync(file);
  if (data.length < 0x40 || data[0] !== 0x4d || data[1] !== 0x5a) return false;
  const peOffset = data.readUInt32LE(0x3c);
  if (peOffset + 6 > data.length || data.toString("ascii", peOffset, peOffset + 4) !== "PE\0\0") return false;
  return data.readUInt16LE(peOffset + 4) === 0x8664;
}

let failed = false;
for (const module of modules) {
  const file = module.candidates.find(candidate => fs.existsSync(candidate));
  if (!file) {
    console.error(`[BLOCKED] ${module.name}: Windows x64 native module is missing.`);
    failed = true;
    continue;
  }
  if (!isWindowsPeX64(file)) {
    console.error(`[BLOCKED] ${module.name}: ${file} is not a Windows x64 PE binary.`);
    failed = true;
    continue;
  }
  console.log(`[OK] ${module.name}: Windows x64 PE binary`);
}

if (failed) {
  console.error("Native-module validation failed. Do not distribute this installer.");
  process.exit(1);
}

console.log("Windows native-module validation passed.");
