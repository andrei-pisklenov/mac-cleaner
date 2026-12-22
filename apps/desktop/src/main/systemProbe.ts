// The system probe of the app's services: one place that turns the run mode into core's probe
// options, so the scan, removal and the statistics reach this Mac in the same way.
import { createMacSystemProbe } from '@mac-cleaner/core';
import type { SystemProbe } from '@mac-cleaner/core';

/** How far a probe reaches, from the run mode (RunMode.isolated and RunMode.homeTools). */
export interface ProbeScope {
  /** A fake home (smoke and end-to-end tests): the probe asks nothing about this Mac outside it. */
  isolated?: boolean | undefined;
  /**
   * With `isolated`: a tool inside the fake home may run (the end-to-end tests' stand-in uv).
   * Off unless set, and never set in the packaged app (see RunMode.homeTools).
   */
  homeTools?: boolean | undefined;
}

/**
 * A new probe. Callers make one per scan and per removal: a probe remembers the running processes
 * it listed, and the removal guard must see them fresh.
 */
export function newSystemProbe(home: string, scope: ProbeScope, ownPid?: number): SystemProbe {
  return createMacSystemProbe(home, {
    ...(ownPid === undefined ? {} : { ownPid }),
    isolated: scope.isolated === true,
    homeTools: scope.homeTools === true,
  });
}
