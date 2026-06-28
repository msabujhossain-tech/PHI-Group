'use strict';
/**
 * PHI Group ERP — Custom App Builder
 * Packages the app using only the electron npm package directly.
 * No electron-builder, no winCodeSign, no admin rights needed.
 */

const fs   = require('fs');
const path = require('path');

const ROOT    = __dirname;
const OUT_DIR = path.join(ROOT, 'dist-app', 'win-unpacked');
const APP_DIR = path.join(OUT_DIR, 'resources', 'app');

// ── Step 1: Find Electron binary in node_modules ────────────────────────────
const electronDir = path.join(ROOT, 'node_modules', 'electron');
if (!fs.existsSync(electronDir)) {
  console.error('ERROR: electron not installed. Run: npm install');
  process.exit(1);
}

// electron npm package stores the actual binary path in path.txt
const pathTxtFile = path.join(electronDir, 'path.txt');
if (!fs.existsSync(pathTxtFile)) {
  console.error('ERROR: electron/path.txt not found');
  process.exit(1);
}
const electronExeName = fs.readFileSync(pathTxtFile, 'utf8').trim(); // e.g. "electron.exe"
const electronExe     = path.join(electronDir, 'dist', electronExeName);

if (!fs.existsSync(electronExe)) {
  console.error('ERROR: Electron binary not found at:', electronExe);
  process.exit(1);
}

const electronDistDir = path.join(electronDir, 'dist');
console.log(`  Found Electron: ${electronExe}`);

// ── Step 2: Clean and create output dir ─────────────────────────────────────
console.log(`  Cleaning output dir...`);
if (fs.existsSync(OUT_DIR)) rmDir(OUT_DIR);
fs.mkdirSync(APP_DIR, { recursive: true });
fs.mkdirSync(path.join(OUT_DIR, 'resources', 'data'), { recursive: true });

// ── Step 3: Copy Electron runtime ───────────────────────────────────────────
console.log(`  Copying Electron runtime (~150MB)...`);
copyDir(electronDistDir, OUT_DIR, [
  'resources/default_app.asar',  // exclude default app
]);

// Rename electron.exe to "PHI Group ERP.exe"
const srcExe = path.join(OUT_DIR, electronExeName);
const dstExe = path.join(OUT_DIR, 'PHI Group ERP.exe');
if (fs.existsSync(srcExe)) fs.renameSync(srcExe, dstExe);

// ── Step 4: Copy app source files ───────────────────────────────────────────
console.log(`  Copying app files...`);
const filesToCopy = ['server', 'public', 'electron', 'package.json'];
for (const f of filesToCopy) {
  const src = path.join(ROOT, f);
  const dst = path.join(APP_DIR, f);
  if (fs.existsSync(src)) {
    if (fs.statSync(src).isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
    console.log(`    ✓ ${f}`);
  }
}

// Copy data folder placeholder (empty, will be populated on first run)
const dataPlaceholder = path.join(OUT_DIR, 'resources', 'data', '.gitkeep');
fs.writeFileSync(dataPlaceholder, '');

// ── Step 5: Write package.json with correct main ────────────────────────────
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
// Strip build config for the packaged version
const appPkg = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  main: 'electron/main.js',
  author: pkg.author,
};
fs.writeFileSync(path.join(APP_DIR, 'package.json'), JSON.stringify(appPkg, null, 2));

// ── Step 6: Write a launcher batch file ─────────────────────────────────────
const launchBat = `@echo off\ncd /d "%~dp0"\nstart "" "PHI Group ERP.exe"\n`;
fs.writeFileSync(path.join(OUT_DIR, 'Launch PHI Group ERP.bat'), launchBat);

// ── Done ─────────────────────────────────────────────────────────────────────
const sizeMB = getDirSizeMB(OUT_DIR);
console.log(`\n  ✓ Build complete! Output: dist-app\\win-unpacked\\`);
console.log(`  ✓ App size: ~${sizeMB}MB`);
console.log(`  ✓ Run: "PHI Group ERP.exe"`);

// ── Helpers ──────────────────────────────────────────────────────────────────
function copyDir(src, dst, excludeRelative = []) {
  if (!fs.existsSync(dst)) fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    const rel = path.relative(src, srcPath).replace(/\\/g, '/');
    if (excludeRelative.includes(rel)) continue;
    // Skip node_modules inside app source
    if (entry.name === 'node_modules') continue;
    // Skip dist-app to avoid infinite recursion
    if (entry.name === 'dist-app') continue;
    // Skip .db files (database will be created fresh on first run)
    if (entry.name.endsWith('.db') || entry.name.endsWith('.db-shm') || entry.name.endsWith('.db-wal')) continue;
    if (entry.isDirectory()) copyDir(srcPath, dstPath, excludeRelative);
    else fs.copyFileSync(srcPath, dstPath);
  }
}

function rmDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) rmDir(p);
    else fs.unlinkSync(p);
  }
  fs.rmdirSync(dir);
}

function getDirSizeMB(dir) {
  let size = 0;
  try {
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else size += fs.statSync(p).size;
      }
    };
    walk(dir);
  } catch(e) {}
  return Math.round(size / 1024 / 1024);
}
