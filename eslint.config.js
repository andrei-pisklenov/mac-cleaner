// Linting and formatting both run through ESLint (no Prettier): `yarn lint`, `yarn lint:fix`.
import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// A tripwire for mistakes, not a sandbox: these rules catch the usual ways to change files outside
// the removal module, so a slip shows up in review. Each exception elsewhere carries an
// eslint-disable comment that says why. Writing a file (writeFile, appendFile, open with a write
// flag) is not covered: the app and the CLI write their own settings, logs and plans.
const DELETE_MESSAGE = 'Moving, deleting, copying or truncating files, or changing their permissions, owner, times or links, '
  + 'is only allowed in packages/core/src/removal.';
// Everything that can remove, move, copy over or truncate a file. Only the removal module may use these.
const FILE_CHANGING = [
  'rm',
  'rmSync',
  'rmdir',
  'rmdirSync',
  'unlink',
  'unlinkSync',
  'rename',
  'renameSync',
  'cp',
  'cpSync',
  'copyFile',
  'copyFileSync',
  'truncate',
  'truncateSync',
  'ftruncate',
  'ftruncateSync',
];
// Everything that changes a file's permissions, owner or times, or makes a link. Only the removal
// module may use these; tests and their fixtures may too, to build fake homes (unreadable folders,
// old dates, links).
const FILE_METADATA = ['chmod', 'lchmod', 'fchmod', 'chown', 'lchown', 'fchown', 'utimes', 'lutimes', 'futimes', 'symlink', 'link']
  .flatMap((name) => [name, `${name}Sync`]);

function noFileChanges(names) {
  const pattern = `/^(${names.join('|')}|trashItem)$/`;
  return {
    imports: ['fs', 'node:fs', 'fs/promises', 'node:fs/promises'].map((name) => ({
      name,
      importNames: names,
      message: DELETE_MESSAGE,
    })),
    syntax: [
      // fs.promises.rm(...), shell.trashItem(...)
      { selector: `CallExpression[callee.property.name=${pattern}]`, message: DELETE_MESSAGE },
      // const { rm } = fs.promises, const { unlink: u } = await import(...), ({ rename }) => ...
      { selector: `ObjectPattern > Property[key.name=${pattern}]`, message: DELETE_MESSAGE },
      // A dynamic import hides the names from the import rule above: import fs statically.
      {
        selector: 'ImportExpression[source.value=/^(node:)?fs(\\/promises)?$/]',
        message: `Import fs statically, so lint can see what is used. ${DELETE_MESSAGE}`,
      },
    ],
  };
}
const { imports: NO_DELETE_IMPORTS, syntax: NO_DELETE_SYNTAX } = noFileChanges([...FILE_CHANGING, ...FILE_METADATA]);
const { imports: TEST_NO_DELETE_IMPORTS, syntax: TEST_NO_DELETE_SYNTAX } = noFileChanges(FILE_CHANGING);
// Tests and their fixtures outside the removal module, which builds its own.
const TEST_FILES = ['**/*.test.ts', 'packages/core/src/testing/**', 'apps/cli/src/testing/**', 'apps/desktop/e2e/**'];

// Child processes can move and delete files too (mv, rm), so only the files that start tools today
// may import child_process; each is listed in CHILD_PROCESS_FILES below.
const CHILD_PROCESS_MESSAGE = 'Starting other programs is only allowed in the files listed in CHILD_PROCESS_FILES (eslint.config.js).';
const NO_CHILD_PROCESS_IMPORTS = ['child_process', 'node:child_process'].map((name) => ({ name, message: CHILD_PROCESS_MESSAGE }));
const NO_CHILD_PROCESS_SYNTAX = [
  { selector: 'ImportExpression[source.value=/^(node:)?child_process$/]', message: CHILD_PROCESS_MESSAGE },
];
const CHILD_PROCESS_FILES = {
  // The program runner of the system probe (ps, lsof, mdfind, mdls, plutil, tmutil, hdiutil, sw_vers,
  // lsregister, the rules' tool queries) and of the desktop app's free-space reading (osascript, for
  // the space macOS can free), the forked measure workers and scan process, and the forked
  // deleting process of a purge, which walks a stored entry with process.chdir
  // (specs/20261220-225901-purge-never-follows-links/). It only starts the process; the walk that
  // deletes is in removal/delete-walk.ts.
  core: [
    'packages/core/src/system/run-program.ts',
    'packages/core/src/measure/fork.ts',
    'packages/core/src/scan-process/fork.ts',
    'packages/core/src/removal/delete-fork.ts',
  ],
  // The probe's test starts processes that hold a file open; the lock test starts a second process
  // that takes a run's lock; the data files test makes named pipes with /usr/bin/mkfifo (Node
  // cannot), so a read that would wait on one fails (specs/20261221-122204-data-files-no-links/).
  coreTests: ['packages/core/src/system/probe.test.ts', 'packages/core/src/removal/lock.test.ts', 'packages/core/src/removal/data-files.test.ts'],
  // The build scripts, the end-to-end tests' launcher, and end-to-end tests that start a program working in a
  // project folder, so removal skips it (review-refresh) or the scan lists it as waiting until an
  // app quits (list-sections).
  other: [
    // `getconf DARWIN_USER_TEMP_DIR`: the packaged smoke run's temporary folder, not from TMPDIR.
    'apps/desktop/src/main/userTempFolder.ts',
    'apps/desktop/scripts/package.mjs',
    'apps/desktop/scripts/render-icon.mjs',
    'apps/desktop/scripts/smoke.mjs',
    'apps/desktop/e2e/app.ts',
    'apps/desktop/e2e/guard.spec.ts',
    'apps/desktop/e2e/list-sections.spec.ts',
    'apps/desktop/e2e/review-refresh.spec.ts',
    'apps/desktop/e2e/stuck-folder.spec.ts',
  ],
};

// Test helpers (fake homes, fake probes) must never ship: production files may not import them.
// A separate rule (typescript-eslint's copy of no-restricted-imports), so these patterns add to the
// restrictions above instead of replacing them.
const TESTING_MESSAGE = 'Test helpers (testing/ folders, test-context.ts, test-fixture.ts) are for tests only; production code may not import them.';
const TESTING_PATTERN = { group: ['**/testing', '**/testing/*', '**/test-context.ts', '**/test-fixture.ts'], message: TESTING_MESSAGE };
const DELETE_PROCESS_PATTERN = {
  group: ['@mac-cleaner/core/delete-process', '**/removal/delete-walk*', '**/removal/delete-serve*', '**/removal/delete-protocol*', '**/removal/delete-fork*', '**/removal/move-walk*'],
  message: 'The deleting process deletes and moves whatever it is pointed at; only the removal module (purgeEntry, moveChecked) and the app\'s deleteWorker.ts and deleteProcess.ts may use it.',
};
const DELETE_PROCESS_IMPORTERS = ['apps/desktop/src/main/deleteWorker.ts', 'apps/desktop/src/main/deleteProcess.ts'];
const TESTING_HELPERS = [
  '**/testing/**',
  'packages/core/src/rules/test-context.ts',
  'packages/core/src/removal/test-fixture.ts',
];

const CORE_HOME_MESSAGE = 'core must use ctx.home and ctx.env from its caller, never the real home or environment.';
const NO_HOME_IMPORTS = ['os', 'node:os'].map((name) => ({ name, importNames: ['homedir', 'userInfo'], message: CORE_HOME_MESSAGE }));
const NO_HOME_SYNTAX = [
  { selector: 'MemberExpression[object.name="process"][property.name="env"]', message: CORE_HOME_MESSAGE },
  { selector: 'CallExpression[callee.property.name=/^(homedir|userInfo)$/]', message: CORE_HOME_MESSAGE },
];

// A scan's reads go through reads.ts, which gives up on a folder macOS never answers for. A direct
// read would wait for ever (specs/20261228-144920-home-disk-map/).
const LIMITED_READS_MESSAGE = 'Import reads from reads.ts (or realPath from realpath.ts): it skips folders macOS does not answer for.';
const NO_UNLIMITED_READS = ['fs', 'node:fs', 'fs/promises', 'node:fs/promises'].map((name) => ({
  name,
  importNames: [
    'access',
    'createReadStream',
    'exists',
    'lstat',
    'open',
    'opendir',
    'read',
    'readFile',
    'readdir',
    'readlink',
    'stat',
    'statfs',
  ].flatMap((read) => [read, `${read}Sync`]).concat('realpath', 'promises'),
  message: LIMITED_READS_MESSAGE,
}));
const LIMITED_READS_FILES = ['packages/core/src/reads.ts', 'packages/core/src/realpath.ts'];

// The two restriction rules for one area. Flat config replaces a rule's options instead of merging
// them, so each block lists all of its own restrictions.
function restrictions({ imports, syntax }) {
  return {
    'no-restricted-imports': ['error', { paths: imports }],
    'no-restricted-syntax': ['error', ...syntax],
  };
}

export default defineConfig(
  globalIgnores(['.claude/worktrees/', '**/node_modules/', '**/out/', '**/dist/', '**/release/', '**/coverage/', '**/test-results/', '**/playwright-report/', '.yarn/']),

  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // Formatting rules.
  stylistic.configs.customize({
    indent: 2,
    quotes: 'single',
    semi: true,
    jsx: true,
    braceStyle: '1tbs',
    commaDangle: 'always-multiline',
  }),
  {
    rules: {
      '@stylistic/max-len': ['error', { code: 120, ignoreUrls: true, ignoreStrings: true, ignoreTemplateLiterals: true }],
      '@stylistic/arrow-parens': ['error', 'always'],
      // The auto-fix of the default splits "text {value}" onto lines and drops the space.
      '@stylistic/jsx-one-expression-per-line': ['error', { allow: 'single-line' }],
    },
  },

  // Safety-related rules for the whole code base.
  {
    rules: {
      ...restrictions({
        imports: [...NO_DELETE_IMPORTS, ...NO_CHILD_PROCESS_IMPORTS],
        syntax: [...NO_DELETE_SYNTAX, ...NO_CHILD_PROCESS_SYNTAX],
      }),
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },

  // Tests and their fixtures may change permissions, times and links in their fake homes.
  {
    files: TEST_FILES,
    ignores: ['packages/core/src/removal/**'],
    rules: restrictions({
      imports: [...TEST_NO_DELETE_IMPORTS, ...NO_CHILD_PROCESS_IMPORTS],
      syntax: [...TEST_NO_DELETE_SYNTAX, ...NO_CHILD_PROCESS_SYNTAX],
    }),
  },

  // The core library gets the home folder and environment from its caller, so tests can never
  // reach the real home folder.
  {
    files: ['packages/core/src/**/*.ts'],
    ignores: ['**/*.test.ts', 'packages/core/src/testing/**'],
    rules: restrictions({
      imports: [...NO_DELETE_IMPORTS, ...NO_HOME_IMPORTS, ...NO_CHILD_PROCESS_IMPORTS],
      syntax: [...NO_DELETE_SYNTAX, ...NO_HOME_SYNTAX, ...NO_CHILD_PROCESS_SYNTAX],
    }),
  },

  // The same area, except the two files that wrap the reads. The removal module checks one item at a
  // time in the caller's process and keeps its own reads (its block follows).
  {
    files: ['packages/core/src/**/*.ts'],
    ignores: ['**/*.test.ts', 'packages/core/src/testing/**', '**/test-context.ts', ...LIMITED_READS_FILES],
    rules: restrictions({
      imports: [...NO_DELETE_IMPORTS, ...NO_HOME_IMPORTS, ...NO_CHILD_PROCESS_IMPORTS, ...NO_UNLIMITED_READS],
      syntax: [...NO_DELETE_SYNTAX, ...NO_HOME_SYNTAX, ...NO_CHILD_PROCESS_SYNTAX],
    }),
  },

  // The removal module is the one place allowed to move and delete files (specs/20261127-160314-guarded-removal/).
  {
    files: ['packages/core/src/removal/**/*.ts'],
    rules: restrictions({
      imports: [...NO_HOME_IMPORTS, ...NO_CHILD_PROCESS_IMPORTS],
      syntax: [...NO_HOME_SYNTAX, ...NO_CHILD_PROCESS_SYNTAX],
    }),
  },

  // The files that may start other programs: the same restrictions as their area, without child_process.
  {
    files: CHILD_PROCESS_FILES.core,
    rules: restrictions({
      imports: [...NO_DELETE_IMPORTS, ...NO_HOME_IMPORTS],
      syntax: [...NO_DELETE_SYNTAX, ...NO_HOME_SYNTAX],
    }),
  },
  {
    files: CHILD_PROCESS_FILES.coreTests,
    rules: restrictions({ imports: NO_HOME_IMPORTS, syntax: NO_HOME_SYNTAX }),
  },
  {
    files: CHILD_PROCESS_FILES.other,
    rules: restrictions({ imports: NO_DELETE_IMPORTS, syntax: NO_DELETE_SYNTAX }),
  },

  // Production code may not import test helpers, nor the deleting process's code from outside the
  // removal module: it deletes whatever it is pointed at, without purgeEntry's checks
  // (specs/20261220-225901-purge-never-follows-links/). Only the app's utility process entry and its
  // spawner import the process side, `@mac-cleaner/core/delete-process`.
  {
    files: ['packages/*/src/**/*.ts', 'apps/*/src/**/*.{ts,tsx}', 'apps/desktop/scripts/**/*.mjs'],
    ignores: [...TEST_FILES, '**/*.spec.ts', ...TESTING_HELPERS],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', {
        patterns: [TESTING_PATTERN, DELETE_PROCESS_PATTERN],
      }],
    },
  },
  {
    files: DELETE_PROCESS_IMPORTERS,
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [TESTING_PATTERN] }],
    },
  },

  // Node code in TypeScript: core, the command line, Electron main and preload, the end-to-end tests.
  // (Scripts are plain JavaScript; see below.)
  {
    files: [
      'packages/**/*.ts',
      'apps/cli/src/**/*.ts',
      'apps/desktop/src/main/**/*.ts',
      'apps/desktop/src/preload/**/*.ts',
      'apps/desktop/e2e/**/*.ts',
    ],
    languageOptions: { globals: globals.node },
  },

  // Renderer (React in the browser sandbox).
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    languageOptions: { globals: globals.browser },
  },

  // Plain JavaScript files (configs, scripts): no type information.
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },

  // Tests may use non-null assertions on fixtures.
  {
    files: ['**/*.test.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
