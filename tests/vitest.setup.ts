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
}
