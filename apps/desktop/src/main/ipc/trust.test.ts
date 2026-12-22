import type { IpcMainInvokeEvent } from 'electron';
import { describe, expect, it } from 'vitest';

import { isTrustedSender, trustedHandle } from './trust.ts';
import type { AppPage } from './trust.ts';

const PAGE = 'app://mac-cleaner/index.html';
const built: AppPage = { pageUrl: PAGE, devServerUrl: undefined };
const dev: AppPage = { pageUrl: PAGE, devServerUrl: 'http://localhost:5173/' };

describe('isTrustedSender', () => {
  it('trusts only the built page, or only the dev server when run from source', () => {
    expect(isTrustedSender(PAGE, built)).toBe(true);
    expect(isTrustedSender('http://localhost:5173/index.html', dev)).toBe(true);
  });

  it.each([
    ['no frame', undefined, built],
    ['an empty URL', '', built],
    ['another page of the app\'s scheme', 'app://mac-cleaner/other.html', built],
    ['another host of the app\'s scheme', 'app://other/index.html', built],
    ['a local file, even the built page itself', 'file:///App/out/renderer/index.html', built],
    ['a web page', 'https://example.com/', built],
    ['the built page while the dev server is in use', PAGE, dev],
    ['another port of the dev host', 'http://localhost:5174/', dev],
  ])('refuses %s', (_name, url, page) => {
    expect(isTrustedSender(url, page)).toBe(false);
  });
});

describe('trustedHandle', () => {
  function registered(page: AppPage): (url: string | undefined, ...args: unknown[]) => unknown {
    const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
    const handle = trustedHandle({
      handle: (channel, listener) => {
        handlers.set(channel, listener);
      },
    }, page);
    handle('test:echo', (_event, ...args) => args);
    return (url, ...args) => {
      const event = { senderFrame: url === undefined ? null : { url } } as unknown as IpcMainInvokeEvent;
      return handlers.get('test:echo')?.(event, ...args);
    };
  }

  it('runs the handler with its arguments for the app window', () => {
    expect(registered(built)(PAGE, 'a', 1)).toEqual(['a', 1]);
  });

  it('refuses any other sender before the handler runs', () => {
    const call = registered(built);
    expect(() => call('https://example.com/', 'a')).toThrow('Refused: request did not come from the app window');
    expect(() => call(undefined)).toThrow('Refused');
  });
});
