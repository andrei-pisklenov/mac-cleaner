import { chromeCache } from './safe/chrome-cache.ts';
import { dockerBuildCache } from './safe/docker-build-cache.ts';
import { homebrewDownloads } from './safe/homebrew-downloads.ts';
import { jetbrainsOldCaches } from './safe/jetbrains-old-caches.ts';
import { jsiiCache } from './safe/jsii-cache.ts';
import { npmCache } from './safe/npm-cache.ts';
import { npxCache } from './safe/npx-cache.ts';
import { pipCache } from './safe/pip-cache.ts';
import { playwrightOldBrowsers } from './safe/playwright-old-browsers.ts';
import { pnpmStore } from './safe/pnpm-store.ts';
import { trash } from './safe/trash.ts';
import { updateDownloads } from './safe/update-downloads.ts';
import { uvCache } from './safe/uv-cache.ts';
import { yarnClassicCache } from './safe/yarn-classic-cache.ts';
import { leftoverAppSupport, leftoverCaches, leftoverContainers } from './review/app-leftovers.ts';
import { dockerDisk } from './review/docker-disk.ts';
import { dockerStoppedContainers } from './review/docker-stopped-containers.ts';
import { dockerUnusedImages } from './review/docker-unused-images.ts';
import { denoCache } from './review/deno-cache.ts';
import { dockerUnusedVolumes } from './review/docker-unused-volumes.ts';
import { gradleCaches } from './review/gradle-caches.ts';
import { huggingfaceCache } from './review/huggingface-cache.ts';
import { installersInDownloads } from './review/installers-in-downloads.ts';
import { iosBackupsOld } from './review/ios-backups.ts';
import { jetbrainsCurrentCaches } from './review/jetbrains-current-caches.ts';
import { lmstudioModels } from './review/lmstudio-models.ts';
import { macosInstallers } from './review/macos-installers.ts';
import { mavenRepository } from './review/maven-repository.ts';
import { nvmOldVersions } from './review/nvm-old-versions.ts';
import { oldCrashReports, oldUserLogs } from './review/old-logs.ts';
import { ollamaModels } from './review/ollama-models.ts';
import { pipxRunCache } from './review/pipx-run-cache.ts';
import { poetryCache } from './review/poetry-cache.ts';
import { staleBuildOutput, staleVenvs } from './review/project-artifacts.ts';
import { staleNodeModules } from './review/stale-node-modules.ts';
import { unnamedCachesRule } from './review/unnamed-caches.ts';
import { xcodeDerivedData } from './review/xcode-derived-data.ts';
import { xcodeUnavailableSimulators } from './review/xcode-unavailable-simulators.ts';
import { yarnBerryCache } from './review/yarn-berry-cache.ts';
import { orphanLaunchJobs } from './system/orphan-launch-jobs.ts';
import { rotatedSystemLogs } from './system/rotated-logs.ts';
import { timeMachineSnapshots } from './system/time-machine-snapshots.ts';
import { loadCustomRules } from './custom-rules.ts';
import { CUSTOM_RULES } from './custom/index.ts';
import type { Rule } from './types.ts';

/** Leaves every cache folder another rule speaks for to that rule (read when it runs). */
const unnamedCaches = unnamedCachesRule(() => RULES);

/**
 * Bumped whenever the project's own rule set changes; shown in the app and written to the action log.
 * Custom rules never bump it (constitution II): reports count them in `customRules` instead.
 */
export const RULES_VERSION = 18;

/** The project's own rules for the home folder: Safe, then Needs review. */
const HOME_RULES: readonly Rule[] = [
  npmCache,
  npxCache,
  pipCache,
  yarnClassicCache,
  homebrewDownloads,
  jsiiCache,
  dockerBuildCache,
  uvCache,
  pnpmStore,
  chromeCache,
  updateDownloads,
  jetbrainsOldCaches,
  playwrightOldBrowsers,
  trash,
  // Needs review
  dockerDisk,
  dockerUnusedImages,
  dockerStoppedContainers,
  dockerUnusedVolumes,
  mavenRepository,
  gradleCaches,
  yarnBerryCache,
  poetryCache,
  denoCache,
  pipxRunCache,
  huggingfaceCache,
  ollamaModels,
  lmstudioModels,
  nvmOldVersions,
  installersInDownloads,
  jetbrainsCurrentCaches,
  leftoverAppSupport,
  leftoverContainers,
  leftoverCaches,
  staleNodeModules,
  staleVenvs,
  staleBuildOutput,
  oldCrashReports,
  oldUserLogs,
  macosInstallers,
  iosBackupsOld,
  xcodeDerivedData,
  xcodeUnavailableSimulators,
  unnamedCaches,
];

/** System, report only. */
const SYSTEM_RULES: readonly Rule[] = [
  timeMachineSnapshots,
  rotatedSystemLogs,
  orphanLaunchJobs,
];

/** The project's own rules (docs/rules.md). */
export const GLOBAL_RULES: readonly Rule[] = [...HOME_RULES, ...SYSTEM_RULES];

const custom = loadCustomRules(CUSTOM_RULES, GLOBAL_RULES.map((rule) => rule.id));

/**
 * The custom rules of rules/custom/, marked custom (docs/custom-rules.md): valid ones, then a
 * stand-in for each refused one.
 */
export const LOADED_CUSTOM_RULES: readonly Rule[] = custom.rules;

/** Custom rules the loader refused, with the reasons; `yarn check` fails while there are any. */
export const REFUSED_CUSTOM_RULES = custom.refused;

/** Every rule the app knows, in the order they run: custom rules after the global Needs review ones. */
export const RULES: readonly Rule[] = [...HOME_RULES, ...LOADED_CUSTOM_RULES, ...SYSTEM_RULES];

export { loadCustomRules } from './custom-rules.ts';
export type {
  Candidate,
  CandidateGroup,
  CleanupOption,
  CustomRule,
  ListName,
  Rule,
  RuleAction,
  RuleOutcome,
  ScanContext,
  Source,
} from './types.ts';
