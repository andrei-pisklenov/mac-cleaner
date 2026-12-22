# Quickstart: check the list filters

Fake homes only; never the real home folder.

## Unit tests

```bash
yarn test apps/desktop/src/renderer/src/model/filters.test.ts
```

Expect: presets map to days and bytes; rows with unknown Updated or size are hidden only while
that filter is on; a group passes by its newest Updated and its total; own values parse (0 is
Any, text and fractions are refused); `shownIds` covers all three sections.

## End to end

```bash
yarn e2e apps/desktop/e2e/list-filters.spec.ts
```

The test builds a fake home with Safe items of different ages and sizes and:

1. picks "2 months": only the old items show, the note says "Filter shows N of M items";
2. adds "At least" with an own value: only old and big items show;
3. checks the hidden Safe items are unticked, the footer counts the shown ones and Select all
   ticks only shown rows;
4. moves the shown items to quarantine and checks the hidden ones are still on disk;
5. scans again: the filter stays and hidden items stay unticked;
6. Clear: every item is back and the hidden ones are not ticked;
7. a filter nothing passes shows the empty state;
8. Large folders opening an item the filter hides clears that list's filter.

## By hand

`yarn dev`, scan, open Safe to remove, pick "Not updated for 3 months" and "At least 1 GB".
