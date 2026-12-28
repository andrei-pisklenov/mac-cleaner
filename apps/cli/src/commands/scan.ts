// `scan`: the full report, `--summary` for the short one, `--json` for either.
import { formatBytes, formatNumber } from '@mac-cleaner/core';
import type { AppEntry, Finding, ListName, Rule, ScanReport } from '@mac-cleaner/core';
import { daysSince, UNUSED_APP_DAYS } from '@mac-cleaner/core/app-usage';

import type { Args } from '../args.ts';
import type { CliEnv } from '../env.ts';
import { EXIT } from '../env.ts';
import { hiddenLine, scanExcluded } from '../excluded-scan.ts';
import { sumBytes, unusedApps } from '../findings.ts';
import { json, pad, printableDeep, problemLines, usageError } from '../output.ts';
import { buildSummary, formatSummary } from '../summary.ts';

const LIST_TITLES: Record<ListName, string> = {
  safe: 'SAFE TO REMOVE',
  review: 'NEEDS REVIEW',
  system: 'SYSTEM (REPORT ONLY)',
};

/** Custom rules (rules/custom/) among these, which reports count instead of bumping the rules version. */
function customRuleCount(rules: readonly Rule[]): number {
  return rules.filter((rule) => rule.origin === 'custom').length;
}

/** The commands the user can run in Terminal, with their explanations; nothing for most items. */
function printCleanup(env: CliEnv, finding: Finding): void {
  const options = finding.cleanup ?? [];
  if (options.length > 0) {
    env.out('      $ clean it yourself in Terminal (Mac Cleaner never runs these):');
  }
  if (finding.cleanupNote !== undefined) {
    env.out(`        ${finding.cleanupNote}`);
  }
  let group: string | null = null;
  for (const option of options) {
    if (option.group !== group) {
      group = option.group;
      env.out(`        ${group}`);
    }
    if (option.effect === 'lists') {
      env.out(`          ${option.title}: ${option.command} (only shows)`);
      env.out(`            Shows: ${option.shows}`);
      continue;
    }
    const frees = option.frees === undefined
      ? ''
      : option.frees === null ? ' (size unknown)' : ` (frees ${formatBytes(option.frees)})`;
    env.out(`          ${option.title}${frees}: ${option.command}`);
    if (option.replace !== undefined) {
      env.out(`            Replace ${option.replace} with the real name.`);
    }
    if (option.warning !== undefined) {
      env.out(`            ! ${option.warning}`);
    }
    env.out(`            Deletes: ${option.deletes}`);
    env.out(`            Stays: ${option.stays}`);
    env.out(`            Asks first: ${option.asksFirst ? 'yes' : 'no'}`);
    env.out(`            Can you get it back: ${option.getBack}`);
  }
}

function printList(env: CliEnv, list: ListName, findings: Finding[]): void {
  if (findings.length === 0) {
    return;
  }
  env.out(`\n${LIST_TITLES[list]}`);
  for (const finding of findings) {
    const where = finding.displayPath ?? (finding.action.kind === 'command' ? 'via the tool\'s own command' : '');
    // A tool that cannot say beforehand, a System item macOS does not size, or a size the scan
    // could not measure.
    const size = finding.sizeUnknown === true
      ? 'unknown'
      : `${finding.partial ? '≥ ' : ''}${formatBytes(finding.bytes)}`;
    env.out(`  ${pad(finding.title, 24)} ${pad(where, 40)} ${size.padStart(10)}`);
    if (finding.origin === 'custom') {
      env.out('      ✎ custom: a rule written on this Mac, not reviewed by the Mac Cleaner project');
    }
    for (const fact of finding.facts) {
      env.out(`      · ${fact}`);
    }
    for (const warning of finding.warnings) {
      env.out(`      ! ${warning}`);
    }
    if (finding.action.kind === 'command') {
      env.out('      ! deleted for good by the tool itself; cannot be quarantined');
    }
    printCleanup(env, finding);
    if (finding.action.kind === 'report' && finding.action.command !== undefined) {
      env.out(`      $ run it yourself: ${finding.action.command}`);
    } else if (finding.action.kind === 'report') {
      env.out(`      → shown only: ${finding.after}`);
    }
    for (const reason of finding.blockedBy) {
      env.out(`      ⏸ waits: ${reason}`);
    }
  }
  const reportOnly = findings.filter((f) => f.action.kind === 'report');
  const ready = findings.filter((f) => f.action.kind !== 'report' && f.blockedBy.length === 0);
  const parts = [`Total ${formatBytes(sumBytes(findings))}`, `ready now ${formatBytes(sumBytes(ready))}`];
  if (reportOnly.length > 0) {
    parts.push(`report only ${formatBytes(sumBytes(reportOnly))}`);
  }
  env.out(`  ${parts.join(' · ')}`);
}

function printApps(env: CliEnv, apps: readonly AppEntry[], now: Date): void {
  env.out(`\nAPPS (${formatNumber(apps.length)}) · largest first, with their data`);
  for (const app of apps.slice(0, 20)) {
    const used = app.lastUsed === null ? 'last use unknown' : `used ${formatNumber(daysSince(app.lastUsed, now.getTime()))} days ago`;
    const status = app.partOfMacOS ? 'part of macOS' : app.running === true ? 'running' : used;
    const possible = app.possibleBytes > 0 ? `  (+${formatBytes(app.possibleBytes)} matched by name only)` : '';
    env.out(`  ${pad(app.name, 24)} ${pad(status, 28)} ${formatBytes(app.totalBytes).padStart(10)}${possible}`);
  }
  const unused = unusedApps(apps, now);
  if (unused.length > 0) {
    env.out(`\nNot opened for ${formatNumber(UNUSED_APP_DAYS)}+ days:`);
    for (const app of unused) {
      const strong = app.parts.filter((p) => p.match !== 'app' && p.strong).map((p) => p.displayPath);
      const note = app.hasExtensions ? ' [has extensions that can work without opening it]' : '';
      env.out(`  ${pad(app.name, 24)} ${formatBytes(app.totalBytes).padStart(10)}  ${strong.join(', ')}${note}`);
    }
  }
  const unknown = apps.filter((a) => !a.partOfMacOS && a.lastUsed === null).map((a) => a.name);
  if (unknown.length > 0) {
    env.out(`\nNo Spotlight date (not the same as unused): ${unknown.join(', ')}`);
  }
}

function printReport(env: CliEnv, report: ScanReport, seconds: number): void {
  env.out(`Mac Cleaner scan (read only) · ${formatNumber(env.rules.length)} rules (version ${env.rulesVersion}) · ${formatNumber(seconds, { digits: 1 })} s`);
  for (const list of ['safe', 'review', 'system'] as const) {
    printList(env, list, report.findings.filter((f) => f.list === list));
  }
  const problems = [
    ...problemLines('Nothing found', report.nothingFound),
    ...problemLines('Not checked', report.notChecked),
    ...problemLines('Refused or failed (please report these)', report.errors),
  ];
  if (problems.length > 0) {
    env.out(problems.join('\n'));
  }
  env.out('\nSizes are space used on disk, in decimal units (1 GB = 1,000,000,000 bytes), like Finder.');
}

export async function scanCommand(env: CliEnv, args: Args): Promise<number> {
  if (args.positional.length > 0) {
    return usageError(env, `Unexpected argument: ${args.positional.join(' ')}`);
  }
  const ctx = env.scanContext(args.thresholds);
  const started = performance.now();
  const scanned = await scanExcluded(env, env.rules, ctx);
  const { report } = scanned;
  const apps = await env.listApps(ctx);
  const seconds = (performance.now() - started) / 1000;
  const asJson = args.flags.has('--json');
  const hidden = { items: scanned.hidden.length, bytes: scanned.hiddenBytes };
  if (args.flags.has('--summary')) {
    const summary = buildSummary(report, apps, {
      home: env.home,
      now: ctx.now,
      rulesVersion: env.rulesVersion,
      customRules: customRuleCount(env.rules),
      hidden: { ...hidden, error: scanned.exclusionsError },
      thresholds: args.thresholds,
    });
    if (asJson) {
      json(env, summary);
    } else {
      env.out(formatSummary(printableDeep(summary), env.cli));
    }
  } else if (asJson) {
    json(env, {
      schema: 'mac-cleaner.scan',
      schemaVersion: 1,
      rulesVersion: env.rulesVersion,
      ...(customRuleCount(env.rules) === 0 ? {} : { customRules: customRuleCount(env.rules) }),
      ...report,
      hidden: { ...hidden, ids: scanned.hidden.map((f) => f.id), error: scanned.exclusionsError },
      apps,
    });
  } else {
    printReport(env, printableDeep(report), seconds);
    printApps(env, printableDeep(apps), ctx.now);
    const line = hiddenLine(scanned, env.cli);
    if (line !== null) {
      env.out(`\n${line}`);
    }
  }
  return report.errors.length > 0 ? EXIT.scanErrors : EXIT.ok;
}
