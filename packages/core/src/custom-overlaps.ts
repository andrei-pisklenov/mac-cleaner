// Custom rules (rules/custom/, written for one Mac) must not offer what a global rule, which the
// project reviewed, offers or speaks for. This pass runs once after every rule of a scan.
import { isSameOrNested, tildify } from './paths.ts';
import { realPathOrNull } from './realpath.ts';
import type { Rule, ScanContext } from './rules/types.ts';
import type { ScanReport } from './scanner.ts';

/** A folder a global rule offers or speaks for, which custom findings must stay out of. */
export interface GlobalFolder {
  ruleId: string;
  path: string;
}

/**
 * Drops every custom finding that is, holds or lies inside a folder a global rule offers or speaks
 * for: its findings, the folder its tool command works on (`folders`, from the candidates'
 * measuredPath) and its `claims`. Each one gets a "Left to <rule>" note under the custom rule's
 * "nothing found", so the folder shows once and its size counts once. A tool's own folder is kept
 * out of custom findings by its rule's `claims`; measuredPath covers it only when the rule found
 * something.
 */
export async function leaveOverlapsToGlobalRules(
  report: ScanReport,
  rules: readonly Rule[],
  ctx: ScanContext,
  folders: readonly GlobalFolder[],
): Promise<void> {
  if (!report.findings.some((f) => f.origin === 'custom')) {
    return;
  }
  const global: GlobalFolder[] = [...folders];
  for (const finding of report.findings) {
    if (finding.origin === undefined && finding.path !== undefined) {
      global.push({ ruleId: finding.ruleId, path: finding.path });
    }
  }
  for (const rule of rules) {
    if (rule.origin === undefined && rule.claims !== undefined) {
      try {
        for (const claimed of await rule.claims(ctx)) {
          global.push({ ruleId: rule.id, path: claimed });
        }
      } catch {
        // A rule that cannot say what it speaks for claims nothing here; its own run reported why.
      }
    }
  }
  // Compare real paths, as findings hold them.
  const real = await Promise.all(global.map(async (g) => ({
    ruleId: g.ruleId,
    path: await realPathOrNull(g.path) ?? g.path,
  })));
  report.findings = report.findings.filter((finding) => {
    const own = finding.path;
    if (finding.origin !== 'custom' || own === undefined) {
      return true;
    }
    const other = real.find(({ path: theirs }) => isSameOrNested(own, theirs));
    if (other === undefined) {
      return true;
    }
    report.nothingFound.push({
      ruleId: finding.ruleId,
      message: `Left to ${other.ruleId}: ${finding.displayPath ?? tildify(own, ctx.home)}`,
    });
    return false;
  });
}
