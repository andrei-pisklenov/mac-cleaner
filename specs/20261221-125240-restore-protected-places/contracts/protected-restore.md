# Contract: restoring into a protected place (amendment 2026-12-21)

## Core

```ts
restorePreview(home, runId, { items?: number[] }): Promise<{ asking: { n; title; path /* ~ form */; token }[]; others: number[] }>
restoreItems(home, runId, { items?: number[]; confirmed?: { n: number; token: string }[]; io? }): Promise<RestoreResult>
```

An item needs asking when it passes every restore check (FR-001 to FR-005 and restore safety) and
its original place lies in a protected place. `restoreItems` restores it only when `confirmed`
holds its `n` with the token its record gives now (sha256 of run, n, original place, device,
inode); a missing yes is skipped with "It goes back into a folder macOS protects (~/…); restore it
in the app, which asks you first", a stale one with "It changed since you confirmed it (~/…);
restore it again to see where it goes". An item with more than one name (a hard link) anywhere in
it, or holding another volume, is refused for a protected place before the move, and moved back to
Quarantine when a second check after landing finds one (FR-017). When its stored entry's name or the
fixed staging name is taken, the move back goes to a fresh `.MacCleaner-held-<16 hex>` name in the
run's `items` folder, recorded as `storedName`. A move back that stops halfway answers with the
move's own reason and leaves the record in state `moved`, so restore and purge name the leftover.
A held entry whose name the record lost (a full disk) is found by device and inode before restore
and purge use the stored entry.

## App (IPC, both checked by the main process)

- `removal:restorePreview` (`runId`, `items?`) → `{ asking: { n, title, path }[], others: number[] }`
  (no tokens: the main process keeps them per run, for one restore and ten minutes)
- `removal:restore` (`runId`, `items?`, `confirmed?` numbers) → `{ restored, skipped }`; the main
  process turns each confirmed number into the token it kept, and drops numbers it did not show

`items` and `confirmed` are checked like today's item numbers (whole numbers, a bounded list).

## Window

`ProtectedRestoreDialog`: heading "Put N item(s) back into a folder macOS protects?" (counted),
one sentence "Other programs cannot read these folders without your permission. Put them back only
if you removed them yourself.", one line per item (title, `~` path), buttons Cancel, "Restore the
others only" (only when other items are chosen), "Restore" (primary). Escape is Cancel.
