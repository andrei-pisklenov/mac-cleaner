// The decision behind "never stop a removal halfway": while a removal, restore or purge runs,
// closing the window or quitting waits, and the user chooses to keep the app open or to let it
// quit by itself once the work is done. No Electron here, so it is unit-tested (quitGuard.test.ts);
// window.ts connects it to the window, the app and the dialog.

export interface QuitGuardOptions {
  /** True while a removal, restore or purge waits or runs (RemovalService.busy). */
  busy: () => boolean;
  /** Resolves once nothing waits or runs any more (RemovalService.whenIdle). */
  whenIdle: () => Promise<void>;
  /** Asks the user; resolves true for "Quit When Done", false for "Keep Open". */
  ask: () => Promise<boolean>;
  /** Hides the window while the app waits to quit. */
  hide: () => void;
  quit: () => void;
}

export class QuitGuard {
  private readonly options: QuitGuardOptions;
  /** The question is on screen: a second close or quit does not ask again. */
  private asking = false;
  /** The user chose "Quit When Done": the window is hidden until the work is done. */
  private quitWhenIdle = false;

  constructor(options: QuitGuardOptions) {
    this.options = options;
  }

  /** For the window's `close` and the app's `before-quit`: holds them while work runs. */
  hold(event: { preventDefault: () => void }): void {
    if (!this.options.busy()) {
      return;
    }
    event.preventDefault();
    if (!this.quitWhenIdle && !this.asking) {
      void this.askThenWait();
    }
  }

  /**
   * The app was opened again (a second launch or a click on its Dock icon): it stays open after
   * all. Returns true when it was waiting to quit, so the caller shows the window again.
   */
  reopen(): boolean {
    const wasWaiting = this.quitWhenIdle;
    this.quitWhenIdle = false;
    return wasWaiting;
  }

  private async askThenWait(): Promise<void> {
    this.asking = true;
    let quitWhenDone: boolean;
    try {
      quitWhenDone = await this.options.ask();
    } finally {
      this.asking = false;
    }
    if (!quitWhenDone) {
      return;
    }
    this.quitWhenIdle = true;
    this.options.hide();
    await this.options.whenIdle();
    // Opened again meanwhile (reopen): stay open.
    if (this.stillQuitting()) {
      this.options.quit();
    }
  }

  /** Read after an await: reopen() may have changed it meanwhile. */
  private stillQuitting(): boolean {
    return this.quitWhenIdle;
  }
}
