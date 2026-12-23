// Restore puts nothing into a place macOS protects unless one of Mac Cleaner's rules takes items
// from there, in that rule's shape (specs/20261221-125240-restore-protected-places/).
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { RULES } from '../rules/index.ts';
import { testContext } from '../rules/test-context.ts';
import { APP_REMOVAL_RULE_ID } from './journal.ts';
import { creationProblem, PROTECTED_PLACES, protectedPlaceOf, protectedPlaceProblem, RESTORE_SHAPES } from './protected-places.ts';

const home = '/Users/someone';
const RULE_IDS = RULES.map((rule) => rule.id);
const at = (rel: string): string => path.join(home, rel);

describe('the restore shapes against the rules', () => {
  it('give every rule that moves items from a protected data place a shape there (a report-only rule none), and every shape names a real rule', async () => {
    const ctx = await testContext();
    const seen: string[] = [];
    for (const rule of RULES) {
      for (const root of await rule.roots(ctx)) {
        const place = protectedPlaceOf(ctx.home, root);
        if (place !== null) {
          seen.push(rule.id);
        }
        if (place?.kind === 'data') {
          const relative = path.relative(ctx.home, root);
          expect(RESTORE_SHAPES.some((s) => s.folder === relative && s.ruleIds.includes(rule.id)), `${rule.id} at ~/${relative}`)
            .toBe(rule.action.kind !== 'report');
        }
        if (place?.kind === 'own') {
          // An item directly in the rule's root goes back.
          expect(protectedPlaceProblem(ctx.home, { originalPath: path.join(root, 'item'), ruleId: rule.id }, RULE_IDS), rule.id).toBeNull();
        }
      }
    }
    // The rules known to look in protected places are found by this test, so it checks something.
    expect(seen).toEqual(expect.arrayContaining(['app-leftovers/containers', 'backups/ios-old', 'downloads/installers']));
    const ids = new Set([...RULES.map((r) => r.id), APP_REMOVAL_RULE_ID]);
    for (const shape of RESTORE_SHAPES) {
      for (const id of shape.ruleIds) {
        expect(ids.has(id), id).toBe(true);
      }
      expect(protectedPlaceOf(home, at(shape.folder))?.kind).toBe('data');
    }
  });
});

describe('the protected places', () => {
  it('never lie inside one another, so the first match is the only one', () => {
    for (const a of PROTECTED_PLACES) {
      for (const b of PROTECTED_PLACES) {
        expect(a === b || !`${a.folder}/`.toLowerCase().startsWith(`${b.folder}/`.toLowerCase()), `${a.folder} in ${b.folder}`).toBe(true);
      }
    }
  });
});

describe('protectedPlaceProblem', () => {
  it('takes back a container folder directly in ~/Library/Containers for the leftovers rule and Remove app only', () => {
    for (const ruleId of ['app-leftovers/containers', APP_REMOVAL_RULE_ID]) {
      expect(protectedPlaceProblem(home, { originalPath: at('Library/Containers/com.example.app'), ruleId }, [])).toBeNull();
    }
    for (const ruleId of ['app-caches/unnamed', 'backups/ios-old', 'project-artifacts/node-modules']) {
      expect(protectedPlaceProblem(home, { originalPath: at('Library/Containers/com.example.app'), ruleId }, [])).toMatch(/macOS protects \(~\/Library\/Containers\)/);
    }
  });

  it('refuses a deeper place in a container, also for the leftovers rule, and in any letter case', () => {
    for (const rel of ['Library/Containers/com.example.app/Data/Library/Preferences/x.plist', 'library/CONTAINERS/com.example.app/Data/x']) {
      expect(protectedPlaceProblem(home, { originalPath: at(rel), ruleId: 'app-leftovers/containers' }, [])).toMatch(/macOS protects/);
    }
  });

  it('takes back an iPhone backup directly in MobileSync/Backup, nothing deeper and nothing elsewhere in MobileSync', () => {
    const backups = 'Library/Application Support/MobileSync/Backup';
    expect(protectedPlaceProblem(home, { originalPath: at(`${backups}/0000`), ruleId: 'backups/ios-old' }, [])).toBeNull();
    expect(protectedPlaceProblem(home, { originalPath: at(`${backups}/0000/Manifest.db`), ruleId: 'backups/ios-old' }, [])).not.toBeNull();
    expect(protectedPlaceProblem(home, { originalPath: at('Library/Application Support/MobileSync/x'), ruleId: 'backups/ios-old' }, [])).not.toBeNull();
  });

  it('refuses every other protected data place, whatever the rule', () => {
    for (const place of PROTECTED_PLACES.filter((p) => p.kind === 'data' && p.folder !== 'Library/Containers' && !p.folder.endsWith('MobileSync'))) {
      for (const ruleId of ['app-leftovers/containers', 'backups/ios-old', APP_REMOVAL_RULE_ID, 'custom/mine']) {
        expect(protectedPlaceProblem(home, { originalPath: at(`${place.folder}/x`), ruleId }, [...RULE_IDS, 'custom/mine']), `${place.folder} ${ruleId}`).not.toBeNull();
      }
    }
  });

  it('takes back into the user\'s own protected folders the items of any rule this copy knows, never of another', () => {
    expect(protectedPlaceProblem(home, { originalPath: at('Documents/proj/node_modules'), ruleId: 'project-artifacts/node-modules' }, RULE_IDS)).toBeNull();
    expect(protectedPlaceProblem(home, { originalPath: at('Downloads/Setup.dmg'), ruleId: 'downloads/installers' }, RULE_IDS)).toBeNull();
    // A tool whose cache folder is set to a place in Documents (HF_HOME, OLLAMA_MODELS, …).
    expect(protectedPlaceProblem(home, { originalPath: at('Documents/hf/hub/models--x'), ruleId: 'ml-models/huggingface' }, RULE_IDS)).toBeNull();
    expect(protectedPlaceProblem(home, { originalPath: at('Documents/x'), ruleId: 'custom/mine' }, ['custom/mine'])).toBeNull();
    expect(protectedPlaceProblem(home, { originalPath: at('Documents/x'), ruleId: 'made-up/rule' }, RULE_IDS)).toMatch(/~\/Documents/);
  });

  it('matches a place spelled the way the volume still reads it as the protected one (review NIT-2)', () => {
    // Long s (U+017F) and Kelvin sign (U+212A) fold to s and k on APFS; so does any letter case.
    for (const rel of ['Documentſ/x', 'DesKtop/x', 'DOWNLOADS/x', 'Library/Containerſ/com.example.app/Data/x']) {
      expect(protectedPlaceOf(home, at(rel)), rel).not.toBeNull();
    }
    expect(protectedPlaceProblem(home, { originalPath: at('Library/Containerſ/com.example.app/Data/x'), ruleId: 'app-leftovers/containers' }, []))
      .toMatch(/macOS protects/);
  });

  it('refuses the protected place itself, and leaves places outside the list alone', () => {
    expect(protectedPlaceProblem(home, { originalPath: at('Library/Containers'), ruleId: 'app-leftovers/containers' }, [])).not.toBeNull();
    expect(protectedPlaceProblem(home, { originalPath: at('Library/Caches/com.example'), ruleId: 'app-caches/unnamed' }, [])).toBeNull();
    expect(protectedPlaceProblem(home, { originalPath: at('Library/ContainersX/a'), ruleId: 'app-caches/unnamed' }, [])).toBeNull();
  });
});

describe('creationProblem', () => {
  it('never lets restore create a folder inside or as a protected place', () => {
    expect(creationProblem(home, at('Library/Containers/com.example.app'), 1)).toMatch(/gone from a folder macOS protects \(~\/Library\/Containers\)/);
    expect(creationProblem(home, at('Library/Containers'), 1)).toMatch(/~\/Library\/Containers/);
    expect(creationProblem(home, at('Documents/proj'), 1)).toMatch(/~\/Documents/);
    expect(creationProblem(home, at('Library/Caches/new/deeper'), 3)).toBeNull();
    expect(creationProblem(home, at('Library/Containers/com.example.app'), 0)).toBeNull();
  });
});
