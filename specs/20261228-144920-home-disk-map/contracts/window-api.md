# Contract: what the window may ask

| Call | Answer |
|---|---|
| `scan({ map })` | As today; with `map: true` (Home only) the map follows. The scan result comes first |
| `cancelScan()` | Stops the scan or the map, whichever runs |
| `diskMap()` | The last map or null, also right after the start |
| `onDiskMap(listener)` | A new complete map, or how the measuring ended (stopped, failed) |
| `onScanProgress(listener)` | Extended progress ([data model](../data-model.md)) |

- `ScanReportView` gains `claims`.
- The window gets names, sizes and `~` paths only. It sends no path and no group name.
- There is no call that removes anything from Home.
