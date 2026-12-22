# Search patterns, traps and where to look

What the project learned looking for redundant data on real Macs (research of 2026-12-19). Use it
to find candidates faster and to avoid known mistakes. It is a starting point, not proof: every
custom rule still needs its own research (SKILL.md step 3). Paths use `~` for the home folder.

## Detection patterns

Rule files are named by path as of 2026-12-19. If one has moved, find it by its export:
`grep -rln "export const huggingfaceCache\|export function cacheFolderRule" packages/core/src/rules`.

| Pattern | What it finds | Existing rule to copy |
|---|---|---|
| Fixed cache folder of a named tool | a tool's documented cache, located by default, environment variable or config setting | `shared/cache-folder.ts` (`cacheFolderRule`), `safe/npm-cache.ts` |
| Keep the newest, or the versions in use | old versions next to the current one: downloaded browsers, SDK headers, editor code caches per build, device support per OS build | `safe/playwright-old-browsers.ts`, `review/nvm-old-versions.ts`, `safe/jetbrains-old-caches.ts` |
| Owner uninstalled | data of an app or IDE version that is no longer installed | `review/app-leftovers.ts`, `safe/jetbrains-old-caches.ts` |
| Stale by inactivity | data tied to a project or folder that is gone or unchanged for long | `review/stale-node-modules.ts`, `review/project-artifacts.ts` |
| Redundant copy | an installer of an installed app, an archive next to its unpacked folder, `name (1).ext` next to `name.ext` with the same size | `review/installers-in-downloads.ts` (age only today) |
| Tool-reported, report only | data only its tool may remove; the user runs the command | `shared/docker-report.ts`, `review/docker-unused-images.ts` |
| Narrow a shared folder to its cache part | a tool folder that also holds tokens, settings or user data | `review/huggingface-cache.ts`, `review/ollama-models.ts` |

## Traps

Folders that look like caches but hold more, and data that cleans itself:

- **Tokens and keys next to caches**: `~/.cache/huggingface/token`; Cargo's `credentials.toml` in
  `CARGO_HOME`; Ollama's key pair in `~/.ollama`; pipx keeps a `.run-key` secret in its cache
  (`package-caches/pipx-run` offers only the run environments); `~/.android/debug.keystore`.
  Offer only the cache subfolder.
- **User data inside "cache" folders**: Poetry keeps `virtualenvs/` inside its cache folder;
  Deno's cache folder holds `location_data` (web storage, KV) and the REPL history (the project
  rules `package-caches/poetry` and `package-caches/deno` offer only the cache parts and claim the
  whole folders, so `app-caches/unnamed` never offers them whole; a rule for such a folder must
  claim it too, at its default place); VS Code's
  `User/workspaceStorage/<hash>` holds chat sessions and extension data; emulator AVDs hold the
  user's data; Xcode Archives hold the dSYMs needed to read crash reports. Never the whole folder.
- **Chromium and Electron app folders in `~/Library/Application Support/<App>`**: `Cache`,
  `Code Cache`, `GPUCache`, `DawnCache` and similar are caches, but `Service Worker`, `IndexedDB`,
  `Local Storage` and `Shared Dictionary` can hold offline data (unsynced edits in some apps). Name
  each folder; never a `*Cache*` glob. Some apps make `Cache` a symbolic link to `Cache.noindex`:
  measure the target once.
- **Projects link into the cache**: Yarn Berry (Plug'n'Play), Bun (when `<cache>/links` exists),
  uv, pnpm, Dart's pub cache: removing it breaks projects until they reinstall. Review, with that
  risk.
- **Read-only files**: Go's module cache is read-only; removal must cope with it.
- **It cleans itself**: Claude Code's installer keeps only the newest versions; Prisma keeps five
  engine builds; Cargo (1.88+) and Gradle prune unused files; VS Code removes old `CachedData`
  builds after three months and old extension versions marked obsolete; GoogleUpdater's
  `crx_cache` is the current package kept for small updates. A rule adds little.
- **Staged updates are not leftovers**: an update download waiting for a restart (for example
  `com.docker.install/in_progress`, `<id>.ShipIt`) is the next version; an old date on the app
  inside it is the app's own build date.
- **Sparse disk images**: Docker's `Docker.raw` reports a huge logical size; the allocated size is
  what it uses. Pruning inside Docker frees space in it within minutes. Report only.
- **Apple's own caches** (`com.apple.*` in `~/Library/Caches`) are left to macOS by decision.

## Where to look, by family

Common places no project rule covered on 2026-12-19. Check each against `docs/rules.md` and the
scan first: some may have become project rules since.

- **Package managers and toolchains**: Go `GOMODCACHE` (`~/go/pkg/mod`) and `GOCACHE`
  (`~/Library/Caches/go-build`); Cargo `registry/src`, `registry/cache`, `git/checkouts`,
  `git/db` under `CARGO_HOME`; rustup old toolchains; CocoaPods `~/Library/Caches/CocoaPods`;
  SwiftPM `~/Library/Caches/org.swift.swiftpm`; Composer `~/Library/Caches/composer`; Bun
  `~/.bun/install/cache`; conda package
  archives; pyenv, rbenv, asdf, mise old versions; Gradle wrapper distributions of unused versions;
  Terraform plugin cache (only when configured); Dart `~/.pub-cache` `hosted/` and `git/`;
  node-gyp headers `~/Library/Caches/node-gyp/<version>`; TypeScript typings
  `~/Library/Caches/typescript/<version>`; ccache and sccache.
- **Downloaded binaries**: `~/Library/Caches/electron` (Electron zips, never pruned);
  `~/.cache/puppeteer` (browsers per version); `~/Library/Caches/Cypress/<version>` (keep
  `bundles` and session folders); `~/.cache/prisma`.
- **Browsers**: Firefox `~/Library/Caches/Firefox/Profiles/<profile>` (the profile itself is in
  Application Support); Chrome Beta, Dev, Canary and Chrome for Testing caches next to Chrome's.
- **Editors and Electron apps**: VS Code family `CachedData/<commit>` except the `commit` in the
  app's `product.json`; `CachedExtensionVSIXs`; `User/workspaceStorage/<hash>` whose
  `workspace.json` folder no longer exists (skip remote and unmounted); Slack, Discord and other
  Electron apps' named cache folders in Application Support.
- **Apple developer data**: Xcode `~/Library/Developer/Xcode/*DeviceSupport/<OS build>` (keep the
  newest per platform); Xcode Previews (`xcrun simctl --set previews delete all`, report only);
  Android Studio caches of versions no longer installed (`~/Library/Caches/Google/AndroidStudio*`);
  Android SDK system images and old build tools (sdkmanager, report only).
- **Sandboxed apps**: `~/Library/Containers/<bundle id>/Data/Library/Caches` (never `com.apple.*`;
  needs Full Disk Access to read).
- **Large and not a cache**: virtual machine bundles of desktop apps, Docker's disk image, local
  LLM models, iOS backups: report what they are; the user decides in the owning app.

## Duplicate files

Finding identical files means opening them to compare contents, which the scanner never does
(constitution, principle III), and the copies are usually user documents, which are never offered.
So no custom rule can find duplicates by content. Tell the user what the owner's tools offer
(Finder, Photos' duplicates album) instead. A rule may at most report `name (1).ext` next to
`name.ext` with the same size, marked "not compared". Deleting an APFS clone frees nothing until
its last copy is gone.
