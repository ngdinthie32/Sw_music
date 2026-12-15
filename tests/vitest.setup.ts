import { createRequire } from 'node:module';

// Forward happy-dom's internal BrowserPage console dynamically through globalThis.console
// so Vitest's test.onConsoleLog hook in vitest.config.ts receives iframe DOMException logs
// without muting any React, application, or other console warnings/errors.
if (typeof document !== 'undefined') {
  const requireEsm = createRequire(import.meta.url);
  const { default: WindowBrowserContext } = requireEsm(
    'happy-dom/lib/window/WindowBrowserContext.js',
  ) as typeof import('happy-dom/lib/window/WindowBrowserContext.js');
  const PropertySymbol = requireEsm(
    'happy-dom/lib/PropertySymbol.js',
  ) as typeof import('happy-dom/lib/PropertySymbol.js');

  const docSymbols = document as unknown as Record<symbol, unknown>;
  const rawWindow = docSymbols[PropertySymbol.window] ?? document.defaultView;
  if (rawWindow) {
    type BrowserWindowCtorArg = ConstructorParameters<typeof WindowBrowserContext>[0];
    const browserPage = new WindowBrowserContext(
      rawWindow as BrowserWindowCtorArg,
    ).getBrowserPage();

    if (browserPage) {
      const dynamicConsole = new Proxy(globalThis.console, {
        get(_target, prop) {
          const activeConsole = globalThis.console as unknown as Record<PropertyKey, unknown>;
          const member = activeConsole[prop];
          return typeof member === 'function' ? member.bind(activeConsole) : member;
        },
      });
      Reflect.set(browserPage, 'console', dynamicConsole);
    }
  }

  // Lightweight fallback for unmocked relative `/api/...` calls in happy-dom component unit tests
  // so happy-dom never opens real TCP connections to 127.0.0.1:3000 (ECONNREFUSED).
  // Node-env API/integration tests (typeof document === 'undefined') and tests stubbing globalThis.fetch
  // are completely unaffected.
  const originalFetch = globalThis.fetch.bind(globalThis);
  const resolveRelativeApiPath = (input: RequestInfo | URL): string | null => {
    if (typeof input === 'string') {
      if (input.startsWith('/api/')) return input;
      return null;
    }
    if (input instanceof URL) {
      if (typeof window !== 'undefined' && input.origin === window.location.origin && input.pathname.startsWith('/api/')) {
        return `${input.pathname}${input.search}`;
      }
      return null;
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      if (typeof window !== 'undefined' && input.url.startsWith(`${window.location.origin}/api/`)) {
        return input.url.slice(window.location.origin.length);
      }
    }
    return null;
  };

  const happyDomApiFallbackFetch: typeof fetch = async (input, init) => {
    const apiPath = resolveRelativeApiPath(input);
    if (!apiPath) {
      return originalFetch(input, init);
    }
    if (init?.signal?.aborted) {
      throw init.signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
    }
    const cleanPath = apiPath.split('?')[0];
    if (cleanPath === '/api/auth/session') {
      return Response.json({ user: null, registrationInviteRequired: false });
    }
    if (cleanPath === '/api/tracks/curated') {
      return Response.json({ shelves: [] });
    }
    if (cleanPath === '/api/albums') {
      return Response.json({ data_origin: 'synthetic_fixture', albums: [] });
    }
    if (cleanPath === '/api/tracks/daily-mixes') {
      return Response.json({ status: 'active', cadence: 'daily_midnight_vietnam' });
    }
    if (cleanPath === '/api/analytics/catalog-funnel') {
      return Response.json({ funnel: null, catalog_health: null });
    }
    return Response.json({ error: 'unit_test_unmocked_api' }, { status: 503 });
  };

  globalThis.fetch = happyDomApiFallbackFetch;
  if (typeof window !== 'undefined') {
    window.fetch = happyDomApiFallbackFetch;
  }
}
