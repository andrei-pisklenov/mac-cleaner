import { describe, expect, it, vi } from 'vitest';

import { QuitGuard } from './quitGuard.ts';

/** A guard whose work ends when `finish` is called, and whose question waits for `answer`. */
function setup(busyAtStart = true) {
  let busy = busyAtStart;
  let finish = (): void => undefined;
  let answer: (quitWhenDone: boolean) => void = () => undefined;
  const options = {
    busy: () => busy,
    whenIdle: () => new Promise<void>((resolve) => {
      finish = () => {
        busy = false;
        resolve();
      };
    }),
    ask: vi.fn(() => new Promise<boolean>((resolve) => {
      answer = resolve;
    })),
    hide: vi.fn(),
    quit: vi.fn(),
  };
  const guard = new QuitGuard(options);
  const event = () => ({ preventDefault: vi.fn() });
  const settle = () => new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  return {
    guard,
    options,
    event,
    settle,
    finish: () => {
      finish();
    },
    answer: (quit: boolean) => {
      answer(quit);
    },
  };
}

describe('QuitGuard', () => {
  it('lets the window close and the app quit when nothing runs', () => {
    const { guard, options, event } = setup(false);
    const close = event();
    guard.hold(close);
    expect(close.preventDefault).not.toHaveBeenCalled();
    expect(options.ask).not.toHaveBeenCalled();
  });

  it('holds while work runs and asks once, however often the user closes or quits', () => {
    const { guard, options, event } = setup();
    const first = event();
    const second = event();
    guard.hold(first);
    guard.hold(second);
    expect(first.preventDefault).toHaveBeenCalled();
    expect(second.preventDefault).toHaveBeenCalled();
    expect(options.ask).toHaveBeenCalledTimes(1);
  });

  it('"Keep Open" changes nothing, and the next close asks again', async () => {
    const { guard, options, event, settle, answer } = setup();
    guard.hold(event());
    answer(false);
    await settle();
    expect(options.hide).not.toHaveBeenCalled();
    guard.hold(event());
    expect(options.ask).toHaveBeenCalledTimes(2);
  });

  it('"Quit When Done" hides the window and quits once the work is done, without asking again', async () => {
    const { guard, options, event, settle, answer, finish } = setup();
    guard.hold(event());
    answer(true);
    await settle();
    expect(options.hide).toHaveBeenCalledTimes(1);
    guard.hold(event());
    expect(options.ask).toHaveBeenCalledTimes(1);
    expect(options.quit).not.toHaveBeenCalled();
    finish();
    await settle();
    expect(options.quit).toHaveBeenCalledTimes(1);
  });

  it('stays open when the app is opened again before the work is done', async () => {
    const { guard, options, event, settle, answer, finish } = setup();
    expect(guard.reopen()).toBe(false);
    guard.hold(event());
    answer(true);
    await settle();
    expect(guard.reopen()).toBe(true);
    finish();
    await settle();
    expect(options.quit).not.toHaveBeenCalled();
  });
});
