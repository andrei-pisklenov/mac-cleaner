# Quickstart: validate the disk space indicators

Everything here runs on fake homes and fake readers. With a fake home the app never runs
`osascript` or `tmutil`; nothing is asked about this Mac beyond `statfs` of the fake home's volume.

## Prerequisites

```bash
corepack enable
yarn install
```

## Unit tests

```bash
yarn test diskSpace heldSpace disk
```

| File | What it proves |
|---|---|
| `apps/desktop/src/main/diskSpace.test.ts` | Free and total from statfs, null for a missing folder; only whole positive numbers parsed; only `/usr/bin/osascript` with the folder as an argument and a timeout; null on failure or timeout; one shared run and a new read after `maxAgeMs`; `availableBytes` added only above free, left out on a fake home, on failure and when not above; `localSnapshots` (count, oldest) only with `availableBytes`, left out for none, a failed list or one slower than the limit; the notifier sends at once and once later, ends a burst with one late read, never sends an older read, sends nothing when the disk cannot be read, stops when disposed |
| `apps/desktop/src/main/heldSpace.test.ts` | Missing or empty Trash is 0 items, unreadable is null; measured again only when changed; reads during a measurement wait for it; a changed Trash cancels a measurement and keeps no stale result; stops when disposed; Trash and quarantine together when quick; quarantine never held back; a late measurement asks for a new reading; failures keep the last value or give null |
| `apps/desktop/src/renderer/src/model/disk.test.ts` | Purgeable is the gap, 0 when unknown or under the minimum; one line "N free of M" without purgeable space, "N available of M" and "X free · Y purgeable" from 1 GB on; what each tooltip says (df, System Settings, local snapshots); the snapshot hint with count, singular and the oldest day, only under a purgeable line |

Expected: all pass.

## Smoke test

```bash
yarn smoke
```

Builds the app and starts it hidden on a fixture home. Its checks (`apps/desktop/src/main/smoke/`)
include: after a purge, exactly two disk pushes, each with only `freeBytes` and `totalBytes` (no
available line on a fake home); the quarantine line shows after a removal, a click opens Quarantine,
and it goes away when nothing is held; the stand-in Trash line shows its items; opening the Trash is
refused in a smoke run; no absolute path in the held-space value; the sidebar's disk line reads
"… free of …".

## End-to-end tests

```bash
yarn e2e
```

`apps/desktop/e2e/sidebar-disk.spec.ts` checks that on the fake home the sidebar shows "N free of
M" with the volume's own total and the free tooltip, and no purgeable line, segment or snapshot hint. A fake home
never reads the available space, so the two-line form is covered by the unit tests only; on a real
Mac with purgeable space, compare the leading number with System Settings → General → Storage
(SC-006). The Trash and quarantine lines are covered by the smoke test.
