#!/usr/bin/env node
// Read-only helper for the add-cleanup-rules skill. Joins the app inventory (inventory.sh apps)
// with a dry-run scan (yarn scan --json) and prints, per app, which of its data folders the
// existing rules already offer. It only reads the two files it is given.
//
//   node .claude/skills/add-cleanup-rules/coverage.mjs <inventory.tsv> <scan.json>
//
// Works with both inventory modes: per app (`inventory.sh apps`) or per top-level folder
// (`inventory.sh folders`, which also shows dot-folders and vendor folders such as
// ~/Library/Caches/Google). Output is tab-separated, largest first. A folder is "covered" when it
// is a finding or lies inside one, "partly" when findings lie inside it (the folders mode prints
// the size they leave uncovered), "not covered" otherwise. Application Support and Containers
// mostly hold user data, so "partly" is the normal, correct state for most apps.
import { readFileSync } from 'node:fs';

const [inventoryFile, scanFile] = process.argv.slice(2);
if (inventoryFile === undefined || scanFile === undefined) {
  console.error('usage: coverage.mjs <inventory.tsv> <scan.json>');
  process.exit(2);
}

const inside = (child, parent) => child === parent || child.startsWith(`${parent}/`);
const gb = (bytes) => `${(bytes / 1e9).toFixed(2)} GB`;

const scan = JSON.parse(readFileSync(scanFile, 'utf8'));
// displayPath uses ~ like the inventory. Report-only findings (Docker) have no path.
const findings = scan.findings
  .filter((f) => typeof f.displayPath === 'string')
  // A custom rule (rules/custom/) shows as "<id> (custom)", so the report tells it from a project rule.
  .map((f) => ({ ruleId: f.origin === 'custom' ? `${f.ruleId} (custom)` : f.ruleId, path: f.displayPath, bytes: f.bytes }));

const [header, ...lines] = readFileSync(inventoryFile, 'utf8').trim().split('\n');

/**
 * How much of these folders the findings cover. A folder inside a finding is covered whole; a
 * folder with findings inside it is covered only by their size, and the rest is the gap.
 * `folders` are [path, bytes] pairs; bytes is null when only the total is known.
 */
function coverage(folders, totalBytes) {
  const rules = new Set();
  const untouched = [];
  let covered = 0;
  for (const [folder, bytes] of folders) {
    const whole = findings.find((f) => inside(folder, f.path));
    if (whole !== undefined) {
      rules.add(whole.ruleId);
      covered += bytes ?? 0;
      continue;
    }
    const within = findings.filter((f) => inside(f.path, folder));
    within.forEach((f) => rules.add(f.ruleId));
    covered += within.reduce((sum, f) => sum + f.bytes, 0);
    untouched.push(within.length === 0 ? folder : `${folder} (in part)`);
  }
  covered = Math.min(covered, totalBytes);
  const status = folders.length === 0
    ? 'no data'
    : untouched.length === 0 ? 'covered' : rules.size > 0 ? 'partly' : 'not covered';
  return { status, rules: [...rules].join(', ') || '-', untouched, gap: totalBytes - covered };
}

const size = (bytes, partial) => `${partial ? '≥ ' : ''}${gb(bytes)}`;

if (header?.startsWith('folder\t')) {
  // inventory.sh folders: one top-level folder per line.
  const rows = lines.map((line) => {
    const [folder, kib, partial] = line.split('\t');
    const bytes = Number(kib) * 1024;
    return { folder, bytes, partial: partial === 'yes', ...coverage([[folder, bytes]], bytes) };
  });
  console.log(['folder', 'size', 'not covered', 'status', 'rules'].join('\t'));
  for (const row of rows.sort((a, b) => b.gap - a.gap)) {
    console.log([row.folder, size(row.bytes, row.partial), size(row.gap, row.partial), row.status, row.rules].join('\t'));
  }
} else {
  // inventory.sh apps: one installed app per line. Only the app's total is known, not each
  // folder's, so this mode names the folders; the folders mode gives the sizes.
  const rows = lines.map((line) => {
    const [app, bundleId, lastUsed, kib, partial, folders] = line.split('\t');
    const list = folders === undefined || folders === '' ? [] : folders.split('|');
    const bytes = Number(kib) * 1024;
    return { app, bundleId, lastUsed, bytes, partial: partial === 'yes', ...coverage(list.map((f) => [f, null]), bytes) };
  });
  console.log(['app', 'bundle_id', 'last_used', 'data', 'status', 'rules', 'folders not covered'].join('\t'));
  for (const row of rows.sort((a, b) => b.bytes - a.bytes)) {
    console.log([
      row.app,
      row.bundleId,
      row.lastUsed,
      size(row.bytes, row.partial),
      row.status,
      row.rules,
      row.untouched.join(' | ') || '-',
    ].join('\t'));
  }
}

// A folder without a finding may still have a rule that looked and offered nothing (everything in
// use, markers missing, app running) or could not look. List those, so no rule is written twice.
const quiet = [...scan.nothingFound.map((p) => ['nothing found', p]), ...scan.notChecked.map((p) => ['not checked', p])];
if (quiet.length > 0) {
  console.log('\nrules without a finding\tresult\treason');
  for (const [result, problem] of quiet) {
    console.log([problem.ruleId, result, problem.message].join('\t'));
  }
}
