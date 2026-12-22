import { describe, expect, it } from 'vitest';

import { setDisplayLocale } from '../../format.ts';
import { scan } from '../../scanner.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import type { ScanContext } from '../types.ts';
import { dockerCountText, dockerSizeText, parseDockerSize } from '../shared/docker-df.ts';
import { dockerBuildCache } from './docker-build-cache.ts';
import { testContext } from '../test-context.ts';

async function context(tool: FakeSystemOptions['tool']): Promise<ScanContext> {
  return testContext(tool ? { tool } : {}, { uid: 0 });
}

const DF_OUTPUT = [
  '{"Active":"7","Reclaimable":"39.96GB (81%)","Size":"49.27GB","TotalCount":"34","Type":"Images"}',
  '{"Active":"0","Reclaimable":"8.055GB","Size":"30.85GB","TotalCount":"206","Type":"Build Cache"}',
].join('\n');

const LOCAL = 'unix:///Users/someone/.docker/run/docker.sock\n';

/** A fake docker: answers `context inspect` with `endpoint` and `system df` with `df`. */
function docker(df: { exitCode: number; stdout: string }, endpoint = LOCAL, seen: string[][] = []): FakeSystemOptions['tool'] {
  return (_candidates, args) => {
    seen.push([...args]);
    return args[0] === 'context' ? { exitCode: 0, stdout: endpoint } : df;
  };
}

describe('parseDockerSize', () => {
  it('reads decimal sizes', () => {
    expect(parseDockerSize('8.055GB')).toBe(8_055_000_000);
    expect(parseDockerSize('53.25kB')).toBe(53_250);
    expect(parseDockerSize('39.96GB (81%)')).toBe(39_960_000_000);
    expect(parseDockerSize('0B')).toBe(0);
    expect(parseDockerSize('n/a')).toBeNull();
  });
});

describe('Docker sizes and counts in facts (mac-region-formats FR-004)', () => {
  it('writes them as the app writes sizes and counts, keeping Docker\'s text it cannot read', () => {
    expect(dockerSizeText('39.96GB (81%)')).toBe('40.0 GB (81%)');
    expect(dockerSizeText('1.234GB')).toBe('1.2 GB');
    expect(dockerSizeText('n/a')).toBe('n/a');
    expect(dockerSizeText(undefined)).toBe('?');
    expect(dockerCountText('1234')).toBe('1,234');
    expect(dockerCountText('N/A')).toBe('N/A');
    expect(dockerCountText(undefined)).toBe('?');
  });

  it('follows the display locale', () => {
    setDisplayLocale('de-DE');
    try {
      expect(dockerSizeText('1.234GB')).toBe('1,2 GB');
      expect(dockerCountText('1234')).toBe('1.234');
    } finally {
      setDisplayLocale(undefined);
    }
  });
});

describe('Docker build cache', () => {
  it('reports the reclaimable build cache from docker system df', async () => {
    const ctx = await context(docker({ exitCode: 0, stdout: DF_OUTPUT }));
    const report = await scan([dockerBuildCache], ctx);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]!.bytes).toBe(8_055_000_000);
    expect(report.findings[0]!.facts[0]).toMatch(/206 cache entries, 0 in use/);
    expect(report.findings[0]!.action.kind).toBe('command');
  });

  it('says not checked when Docker is not running', async () => {
    const ctx = await context(docker({ exitCode: 1, stdout: '' }));
    const report = await scan([dockerBuildCache], ctx);
    expect(report.notChecked[0]?.message).toMatch(/not running/);
  });

  it('says nothing found when Docker is not installed', async () => {
    const ctx = await context(() => null);
    const report = await scan([dockerBuildCache], ctx);
    expect(report.nothingFound[0]?.message).toMatch(/not installed/);
  });

  it('asks Docker with fixed arguments, first which machine its context uses, then that endpoint', async () => {
    const seen: string[][] = [];
    const ctx = await context(docker({ exitCode: 0, stdout: DF_OUTPUT }, LOCAL, seen));
    await scan([dockerBuildCache], ctx);
    expect(seen).toEqual([
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      ['--host', LOCAL.trim(), 'system', 'df', '--format', '{{json .}}'],
    ]);
  });

  it('never asks or offers the build cache of a Docker on another machine', async () => {
    for (const endpoint of ['ssh://builder@build-host\n', 'tcp://10.0.0.5:2376\n', '', 'not a url', 'unix://\n']) {
      const seen: string[][] = [];
      const ctx = await context(docker({ exitCode: 0, stdout: DF_OUTPUT }, endpoint, seen));
      const report = await scan([dockerBuildCache], ctx);
      expect(report.findings, endpoint).toEqual([]);
      expect(report.notChecked[0]?.message, endpoint).toMatch(/another machine|which machine/);
      expect(seen.some((args) => args.includes('system')), endpoint).toBe(false);
      // The host name is never shown.
      expect(JSON.stringify(report), endpoint).not.toContain('build-host');
    }
  });
});
