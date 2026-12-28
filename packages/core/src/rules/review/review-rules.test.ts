import { chmod, utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { fakeSystem, proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { writeTree } from '../../testing/fixture.ts';
import type { ScanContext } from '../types.ts';
import { dockerStoppedContainers } from './docker-stopped-containers.ts';
import { dockerUnusedImages } from './docker-unused-images.ts';
import { dockerUnusedVolumes } from './docker-unused-volumes.ts';
import { gradleCaches } from './gradle-caches.ts';
import { huggingfaceCache, repoName } from './huggingface-cache.ts';
import { installersInDownloads, mountedImages } from './installers-in-downloads.ts';
import { jetbrainsCurrentCaches } from './jetbrains-current-caches.ts';
import { lmstudioModels } from './lmstudio-models.ts';
import { mavenRepository } from './maven-repository.ts';
import { nvmOldVersions, resolveAlias } from './nvm-old-versions.ts';
import { ollamaModels } from './ollama-models.ts';
import { yarnBerryCache } from './yarn-berry-cache.ts';
import { testContext } from '../test-context.ts';

async function context(system: FakeSystemOptions = {}, env: Record<string, string> = {}): Promise<ScanContext> {
  return testContext(system, { env });
}

const DF = [
  '{"Active":"7","Reclaimable":"39.96GB (81%)","Size":"49.27GB","TotalCount":"34","Type":"Images"}',
  '{"Active":"6","Reclaimable":"53.25kB (0%)","Size":"8.765MB","TotalCount":"7","Type":"Containers"}',
  '{"Active":"8","Reclaimable":"1.853GB (47%)","Size":"3.864GB","TotalCount":"15","Type":"Local Volumes"}',
].join('\n');

describe('Docker report-only rules', () => {
  it('report images, containers and volumes with the command to run, never acting', async () => {
    const ctx = await context({
      tool: (_candidates, args) => ({ exitCode: 0, stdout: args[0] === 'context' ? 'unix:///var/run/docker.sock' : DF }),
    });
    const report = await scan([dockerUnusedImages, dockerStoppedContainers, dockerUnusedVolumes], ctx);
    expect(report.findings.map((f) => [f.title, f.bytes])).toEqual([
      ['Docker images not used by a container', 39_960_000_000],
      ['Docker volumes not used by a container', 1_853_000_000],
      ['Stopped Docker containers', 53_250],
    ]);
    for (const finding of report.findings) {
      expect(finding.list).toBe('review');
      expect(finding.action.kind).toBe('report');
      expect(finding.path).toBeUndefined();
      expect(finding.warnings.length).toBeGreaterThan(0);
    }
    const volumes = report.findings.find((f) => f.ruleId === 'docker/unused-volumes')!;
    expect(volumes.action).toEqual({ kind: 'report' });
    expect(volumes.cleanup!.map((o) => o.command)).toEqual([
      'docker volume ls --filter dangling=true',
      'docker volume rm VOLUME_NAME',
      'docker volume prune',
      'docker volume prune -a',
    ]);
    expect(volumes.cleanupNote).toMatch(/only copy of a database.*Back up/);
    // Each kind shows its own commands only.
    expect(report.findings.map((f) => [...new Set(f.cleanup!.map((o) => o.group))])).toEqual([['Images'], ['Volumes'], ['Containers']]);
    expect(volumes.facts[0]).toMatch(/7 of 15 volumes not in use/);
  });
});

describe('Gradle caches', () => {
  it('offers ~/.gradle/caches with Gradle\'s own folders, never the wrapper or settings, and waits for Gradle', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      '.gradle/caches/modules-2/files-2.1/x.jar': 1000,
      '.gradle/wrapper/dists/gradle-9/x.zip': 1000,
      '.gradle/gradle.properties': 'org.gradle.jvmargs=-Xmx2g',
    });
    const report = await scan([gradleCaches], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/.gradle/caches']);
    expect(report.findings[0]!.list).toBe('review');
    expect(report.findings[0]!.blockedBy).toEqual([]);

    const busy = await context({ processes: [proc('/usr/bin/java -cp gradle-launcher.jar org.gradle.launcher.daemon.bootstrap.GradleDaemon 9.0')] });
    await writeTree(busy.home, { '.gradle/caches/modules-2/x.jar': 1000 });
    expect((await scan([gradleCaches], busy)).findings[0]!.blockedBy[0]).toMatch(/Gradle/);
  });

  it('leaves a caches folder without Gradle\'s markers alone', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { '.gradle/caches/something-else/x': 'x' });
    expect((await scan([gradleCaches], ctx)).findings).toEqual([]);
  });
});

describe('LM Studio models', () => {
  it('offers only the models folder, never chats or settings next to it, and waits while LM Studio runs', async () => {
    const ctx = await context({ bundleIds: ['ai.elementlabs.lmstudio'] });
    await writeTree(ctx.home, {
      '.lmstudio/models/lmstudio-community/model/x.gguf': 5000,
      '.lmstudio/conversations/chat.json': '{}',
      '.lmstudio/settings.json': '{}',
    });
    const report = await scan([lmstudioModels], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/.lmstudio/models']);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/1 publisher: lmstudio-community/);
    expect(report.findings[0]!.blockedBy[0]).toMatch(/LM Studio is running/);
  });

  it('offers nothing for an empty models folder or when LM Studio was never used', async () => {
    const empty = await context();
    await writeTree(empty.home, { '.lmstudio/models/.DS_Store': 'x' });
    expect((await scan([lmstudioModels], empty)).findings).toEqual([]);
    expect((await scan([lmstudioModels], await context())).findings).toEqual([]);
  });
});

describe('Maven and Yarn 2+ caches', () => {
  it('finds the Maven repository and states the risk first', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { '.m2/repository/org/apache/x.jar': 100, '.m2/settings.xml': '<settings/>' });
    const report = await scan([mavenRepository], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/.m2/repository']);
    expect(report.findings[0]!.warnings[0]).toMatch(/mvn install/);
  });

  it('finds the Yarn 2+ cache by its package archives', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { '.yarn/berry/cache/lodash-npm-4.17.21-abc.zip': 100, '.yarn/berry/cache/react-npm-19.zip': 100 });
    const report = await scan([yarnBerryCache], ctx);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/Contains package archives \(2\)/);
  });

  it('leaves a Yarn folder without archives alone', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { '.yarn/berry/cache/notes.txt': 'x' });
    const report = await scan([yarnBerryCache], ctx);
    expect(report.findings).toEqual([]);
  });
});

describe('Hugging Face cache', () => {
  it('offers the model and xet caches, never the login token', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      '.cache/huggingface/token': 'hf_SECRET',
      '.cache/huggingface/stored_tokens': 'x',
      '.cache/huggingface/hub/models--BAAI--bge-m3/blobs/a': 1000,
      '.cache/huggingface/xet/chunk-cache/a': 1000,
    });
    const report = await scan([huggingfaceCache], ctx);
    expect(report.findings.map((f) => f.displayPath).sort()).toEqual(['~/.cache/huggingface/hub', '~/.cache/huggingface/xet']);
    expect(report.findings.find((f) => f.title === 'Hugging Face models')!.facts.join(' ')).toMatch(/BAAI\/bge-m3/);
    expect(JSON.stringify(report)).not.toContain('hf_SECRET');
  });

  it('waits while a Hugging Face download runs, and when processes cannot be listed', async () => {
    for (const [processes, blocked] of [
      [[proc('/opt/homebrew/bin/python3 /opt/homebrew/bin/hf download BAAI/bge-m3')], 'A Hugging Face download is running (1 process); quit it first'],
      [null, 'Could not check whether a Hugging Face download is running'],
    ] as const) {
      const ctx = await context({ processes: processes === null ? null : [...processes] });
      await writeTree(ctx.home, { '.cache/huggingface/hub/models--BAAI--bge-m3/blobs/a': 1000 });
      const report = await scan([huggingfaceCache], ctx);
      expect(report.findings[0]!.blockedBy).toEqual([blocked]);
    }
  });

  it('reads repo names', () => {
    expect(repoName('models--BAAI--bge-reranker-v2-m3')).toBe('BAAI/bge-reranker-v2-m3');
    expect(repoName('datasets--org--set')).toBe('org/set');
    expect(repoName('CACHEDIR.TAG')).toBeNull();
  });
});

describe('Ollama models', () => {
  it('offers only the models folder and waits while Ollama runs', async () => {
    const ctx = await context({ bundleIds: ['com.electron.ollama'], processes: [proc('/Applications/Ollama.app/Contents/Resources/ollama serve')] });
    await writeTree(ctx.home, {
      '.ollama/id_ed25519': 'PRIVATE KEY',
      '.ollama/history': 'x',
      '.ollama/models/blobs/sha256-a': 1000,
      '.ollama/models/manifests/registry.ollama.ai/library/llama3.2/latest': '{}',
      '.ollama/models/manifests/registry.ollama.ai/me/assistant/latest': '{}',
      '.ollama/models/manifests/hf.co/someone/tiny-gguf/Q4_K_M': '{}',
    });
    const report = await scan([ollamaModels], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/.ollama/models']);
    // Models outside Ollama's own library are named with their namespace (and registry).
    expect(report.findings[0]!.facts).toContain('3 models: hf.co/someone/tiny-gguf:Q4_K_M, llama3.2:latest, me/assistant:latest');
    expect(report.findings[0]!.blockedBy).toHaveLength(2);
    // The commands are there while it waits; an index that says nothing leaves the sizes unknown.
    expect(report.findings[0]!.cleanup!.map((o) => [o.command, o.effect === 'deletes' ? o.frees : 0])).toEqual([
      ['ollama rm hf.co/someone/tiny-gguf:Q4_K_M', null],
      ['ollama rm llama3.2:latest', null],
      ['ollama rm me/assistant:latest', null],
      ['ollama rm hf.co/someone/tiny-gguf:Q4_K_M llama3.2:latest me/assistant:latest', null],
    ]);
    expect(report.errors).toEqual([]);
  });

  it('makes no command from a name that is not safe to paste, and one model needs no "all"', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      '.ollama/models/blobs/sha256-a': 1000,
      '.ollama/models/manifests/registry.ollama.ai/library/good/latest': '{}',
      '.ollama/models/manifests/registry.ollama.ai/library/bad;touch x/latest': '{}',
      '.ollama/models/manifests/registry.ollama.ai/library/-rf/latest': '{}',
    });
    const item = (await scan([ollamaModels], ctx)).findings[0]!;
    expect(item.cleanup!.map((o) => o.command)).toEqual(['ollama rm good:latest']);
    expect(item.cleanupNote).toContain('2 models have no command');
  });
});

describe('Old Node versions (nvm)', () => {
  it('resolves what nvm knows without its alias files', () => {
    const installed = ['v16.20.2', 'v22.15.0', 'v22.23.2', 'v24.22.2'];
    expect(resolveAlias('22\n', installed)).toEqual({ version: 'v22.23.2' });
    expect(resolveAlias('v22.15.0', installed)).toEqual({ version: 'v22.15.0' });
    expect(resolveAlias('22.15', installed)).toEqual({ version: 'v22.15.0' });
    expect(resolveAlias('node', installed)).toEqual({ version: 'v24.22.2' });
    expect(resolveAlias('18', installed)).toBe('nothing');
    expect(resolveAlias('system', installed)).toBe('nothing');
    // An alias name or lts/… needs nvm's alias files (resolveNvmValue).
    expect(resolveAlias('lts/*', installed)).toBeNull();
    expect(resolveAlias('work', installed)).toBeNull();
  });

  async function nvmHome(defaultAlias: string, env: Record<string, string> = {}): Promise<ScanContext> {
    const ctx = await context({}, env);
    await writeTree(ctx.home, {
      '.nvm/nvm.sh': '#',
      '.nvm/alias/default': defaultAlias,
      '.nvm/alias/work': '22.15',
      '.nvm/versions/node/v16.20.2/bin/node': 'x',
      '.nvm/versions/node/v16.20.2/lib/node_modules/@forge/cli/package.json': '{}',
      '.nvm/versions/node/v16.20.2/lib/node_modules/npm/package.json': '{}',
      '.nvm/versions/node/v20.19.1/bin/node': 'x',
      '.nvm/versions/node/v22.15.0/bin/node': 'x',
      '.nvm/versions/node/v22.23.2/bin/node': 'x',
      '.nvm/versions/node/v24.22.2/bin/node': 'x',
    });
    return ctx;
  }

  it('keeps the default, every alias and the newest; warns about global packages and PATH', async () => {
    const probe = await nvmHome('22');
    const ctx = { ...probe, env: { PATH: `/usr/bin:${path.join(probe.home, '.nvm/versions/node/v16.20.2/bin')}` } };
    const report = await scan([nvmOldVersions], ctx);
    expect(report.findings.map((f) => f.title).sort()).toEqual(['Node v16.20.2 (nvm)', 'Node v20.19.1 (nvm)']);
    const old = report.findings.find((f) => f.title === 'Node v16.20.2 (nvm)')!;
    expect(old.warnings.join(' ')).toMatch(/@forge/);
    expect(old.warnings.join(' ')).not.toMatch(/\bnpm\b,/);
    expect(old.warnings.join(' ')).toMatch(/PATH lists v16\.20\.2/);
    expect(old.facts.join(' ')).toMatch(/v22\.23\.2 \(your nvm default\)/);
  });

  it('follows aliases as nvm does: lts/…, lts/* and an alias that names another alias', async () => {
    const ctx = await nvmHome('lts/*');
    await writeTree(ctx.home, {
      '.nvm/alias/lts/*': 'lts/iron',
      '.nvm/alias/lts/iron': 'v20.19.1',
      '.nvm/alias/lts/gallium': 'v16.20.2',
      '.nvm/alias/old': 'lts/gallium',
      '.nvm/alias/same': 'work',
    });
    const report = await scan([nvmOldVersions], ctx);
    // default → lts/* → lts/iron → v20.19.1; old → lts/gallium → v16.20.2; same → work → 22.15.
    expect(report.findings.map((f) => f.title)).toEqual(['Node v22.23.2 (nvm)']);
    const facts = report.findings[0]!.facts.join(' ');
    expect(facts).toMatch(/v20\.19\.1 \(your nvm default\)/);
    expect(facts).toMatch(/v16\.20\.2 \(the alias "old"\)/);
    expect(facts).toMatch(/v22\.15\.0 \(the alias "(same|work)"\)/);
  });

  it('waits while a program runs from an offered version, and when processes cannot be listed', async () => {
    const probe = await nvmHome('22');
    const node = path.join(probe.home, '.nvm/versions/node/v16.20.2/bin/node');
    const running = { ...probe, system: (await context({ processes: [proc(`${node} server.js`)] })).system };
    const old = (await scan([nvmOldVersions], running)).findings.find((f) => f.title === 'Node v16.20.2 (nvm)');
    expect(old?.blockedBy).toEqual(['Node v16.20.2 is running (1 process); quit it first']);
    const unknown = { ...probe, system: (await context({ processes: null })).system };
    const blocked = (await scan([nvmOldVersions], unknown)).findings.map((f) => f.blockedBy[0]);
    expect(blocked.every((b) => b?.startsWith('Could not check whether Node'))).toBe(true);
  });

  it('keeps nothing for an alias that names a version not installed', async () => {
    const ctx = await nvmHome('22');
    await writeTree(ctx.home, { '.nvm/alias/legacy': '18', '.nvm/alias/os': 'system' });
    const report = await scan([nvmOldVersions], ctx);
    expect(report.findings.map((f) => f.title).sort()).toEqual(['Node v16.20.2 (nvm)', 'Node v20.19.1 (nvm)']);
  });

  it('offers nothing when the default or another alias cannot be told', async () => {
    for (const [file, value] of [
      ['default', 'lts/*'], // nvm's lts/* file is missing
      ['default', 'lts/iron'],
      ['default', '18'], // names no installed version
      ['default', 'system'],
      ['mine', 'nonsense value'],
      ['loop', 'loop2'],
    ] as const) {
      const ctx = await nvmHome(file === 'default' ? value : '22');
      await writeTree(ctx.home, { [`.nvm/alias/${file}`]: value, '.nvm/alias/loop2': 'loop' });
      const report = await scan([nvmOldVersions], ctx);
      expect(report.findings, `${file} → ${value}`).toEqual([]);
      expect(report.notChecked[0]?.message, `${file} → ${value}`).toMatch(/Could not tell which version/);
    }
  });

  it('warns on every offered version when the search for .nvmrc files could not read a folder', async () => {
    const ctx = await nvmHome('22');
    await writeTree(ctx.home, { 'work/locked/proj/.nvmrc': '16' });
    await chmod(path.join(ctx.home, 'work/locked'), 0o000);
    try {
      const report = await scan([nvmOldVersions], ctx);
      expect(report.notChecked).toEqual([]);
      expect(report.findings.map((f) => f.title).sort()).toEqual(['Node v16.20.2 (nvm)', 'Node v20.19.1 (nvm)']);
      for (const finding of report.findings) {
        expect(finding.warnings).toContain('Some folders could not be read (~/work/locked); a project in them may still need this');
      }
    } finally {
      await chmod(path.join(ctx.home, 'work/locked'), 0o755);
    }
  });
});

describe('Installers in Downloads', () => {
  it('finds nothing without a Downloads folder, and is not checked when it cannot be read', async () => {
    const ctx = await context();
    expect((await scan([installersInDownloads], ctx)).nothingFound[0]?.message).toBe('There is no Downloads folder');
    await writeTree(ctx.home, { 'Downloads/old.dmg': 'x' });
    await chmod(path.join(ctx.home, 'Downloads'), 0o000);
    try {
      expect((await scan([installersInDownloads], ctx)).notChecked[0]?.message).toMatch(/could not be read/);
    } finally {
      await chmod(path.join(ctx.home, 'Downloads'), 0o755);
    }
  });

  async function downloads(hdiutil: FakeSystemOptions['tool']): Promise<ScanContext> {
    const ctx = await context(hdiutil ? { tool: hdiutil } : {});
    await writeTree(ctx.home, { 'Downloads/Old.dmg': 1000, 'Downloads/New.dmg': 1000, 'Downloads/notes.txt': 'x' });
    const old = new Date(Date.now() - 60 * 86_400_000);
    await utimes(path.join(ctx.home, 'Downloads/Old.dmg'), old, old);
    return ctx;
  }

  it('offers installers older than 30 days that are not mounted', async () => {
    const ctx = await downloads(() => ({ exitCode: 0, stdout: 'image-path      : /elsewhere/Other.dmg\n' }));
    const report = await scan([installersInDownloads], ctx);
    expect(report.findings.map((f) => f.title)).toEqual(['Old.dmg']);
    expect(report.findings[0]!.blockedBy).toEqual([]);
    expect(report.findings[0]!.reasoning).toMatch(/No documentation/);
    expect(report.findings[0]!.sources).toEqual([]);
  });

  it('waits when the image is mounted or mounting cannot be checked', async () => {
    const mountedCtx = await downloads(() => null);
    const mountedPath = path.join(mountedCtx.home, 'Downloads/Old.dmg');
    const mounted = { ...mountedCtx, system: fakeSystem({ tool: () => ({ exitCode: 0, stdout: `image-path : ${mountedPath}\n` }) }) };
    expect((await scan([installersInDownloads], mounted)).findings[0]!.blockedBy[0]).toMatch(/mounted/);
    const unknown = await downloads(() => null);
    expect((await scan([installersInDownloads], unknown)).findings[0]!.blockedBy[0]).toMatch(/Could not check/);
  });

  it('parses hdiutil info', () => {
    expect([...mountedImages('image-path      : /a/b.dmg\nfoo: bar\nimage-path : /c d/e.dmg')]).toEqual(['/a/b.dmg', '/c d/e.dmg']);
  });
});

describe('JetBrains caches of installed IDEs', () => {
  it('offers caches and indexes, never Local History, and waits while the IDE runs', async () => {
    const probe = await context();
    const appPath = path.join(probe.home, 'Applications/IntelliJ IDEA.app');
    const idea = `${appPath}/Contents/MacOS/idea`;
    // Built by hand: the path has a space, which proc() would split.
    const ctx = {
      ...probe,
      system: fakeSystem({ processes: [{ pid: 1, executable: idea, commandLine: idea }] }),
      appFolders: [path.join(probe.home, 'Applications')],
    };
    await writeTree(ctx.home, {
      'Applications/IntelliJ IDEA.app/Contents/Resources/product-info.json': JSON.stringify({ dataDirectoryName: 'IntelliJIdea2025.1' }),
      'Library/Caches/JetBrains/IntelliJIdea2025.1/caches/x': 1000,
      'Library/Caches/JetBrains/IntelliJIdea2025.1/index/x': 1000,
      'Library/Caches/JetBrains/IntelliJIdea2025.1/LocalHistory/changes': 1000,
    });
    const report = await scan([jetbrainsCurrentCaches], ctx);
    expect(report.findings.map((f) => f.displayPath).sort()).toEqual([
      '~/Library/Caches/JetBrains/IntelliJIdea2025.1/caches',
      '~/Library/Caches/JetBrains/IntelliJIdea2025.1/index',
    ]);
    expect(report.findings[0]!.blockedBy[0]).toMatch(/IntelliJ IDEA is running/);
  });
});
