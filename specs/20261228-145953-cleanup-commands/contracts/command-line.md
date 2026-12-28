# Contract: command line output

## `scan` (text)

Under an item with options, after its facts and warnings:

```text
      $ clean it yourself in Terminal (Mac Cleaner never runs these):
        Open Docker Desktop first.
        Volumes
          One volume: docker volume rm VOLUME_NAME
            Deletes: …
            Stays: …
            Asks first: no
            Can you get it back: …
```

A listing command reads "(only shows)". A model's title ends with the space it frees or "size unknown".
Items with a single command print as before.

## `scan --json`

A finding gains `cleanup` (an array of the options in the [data model](../data-model.md)) and
`cleanupNote`, both only when present. For the four Docker items `action.command` is gone: `cleanup`
replaces it. `docs/cli.md` says so.

## `scan --summary`, with or without `--json`

Unchanged; no command and no name is added.
