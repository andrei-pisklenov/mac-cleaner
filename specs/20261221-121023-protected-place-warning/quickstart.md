# Quickstart: checking the protected-place note

Everything runs on fake homes; never on the real home folder.

1. `yarn test privacy-places` - the closed list: inside a container,
   a group container, the backups folder and its inside are named; `Library/ContainersOld`,
   `Library/HTTPStorages`, the folders themselves and paths outside the home are not; a case
   variant is.
2. `yarn test` - the scanner marks a finding in a container and not one in Caches; the inventory
   marks an app's sandbox container part; `toRunView` marks a quarantine item from a container;
   the note model gives the singular, plural and "and N more" texts.
3. `yarn e2e` - `protected-place.spec.ts` on a fixture home with two backups of one device and a
   sandbox container for the fixture app:
   - Move to Quarantine for the older backup: the note on both steps names it; Move to Trash for
     it shows none; an installer alone shows none.
   - After the move, the Quarantine page's run says it holds an item from a place macOS protects;
     opened, the backup's row says other programs can read it here.
   - Remove app with the container ticked shows the extra line; unticked, it goes.
   - With the backup and an installer selected, ticking only the installer hides the note;
     ticking the backup brings it back.
   - A run written as an older version did (no mark stored) with container items and a group:
     the run note counts 3, and the item and the group's folders carry the line.
4. `yarn check`, `yarn smoke`, `yarn package` and the packaged smoke stay green.
