import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_KEY = 'dar-chunk-reload-at';
/** A second failure inside this window is a real error, not a stale page: it is shown instead of reloading again and again. */
const RELOAD_WINDOW_MS = 15_000;

/**
 * A page's code, loaded when the visitor first goes there. After a new release the files an old tab knows are gone (their names
 * carry a hash), so the load can fail on a perfectly healthy site: the page is reloaded once to pick up the new files.
 */
function withRecovery<T>(loader: () => Promise<T>): () => Promise<T> {
  return () => loader().catch((error: unknown) => {
    // offline: a reload would only show the browser's own error page; the page's error message (with a retry) is better
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw error;
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last > RELOAD_WINDOW_MS) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
        return new Promise<T>(() => undefined); // the page is going away; nothing to show meanwhile
      }
    } catch {
      // storage blocked: fall through and show the error
    }
    throw error;
  });
}

export interface LazyPage<P> {
  Page: LazyExoticComponent<ComponentType<P>>;
  /** Starts loading the code ahead of the visit (safe to call any number of times). */
  preload: () => Promise<unknown>;
}

export function lazyPage<P = Record<string, never>>(loader: () => Promise<{ default: ComponentType<P> }>): LazyPage<P> {
  const load = withRecovery(loader);
  return { Page: lazy(load), preload: load };
}

/** Runs `task` when the browser is idle after the page has loaded; never on a slow or data-saving connection. */
export function whenIdleAfterLoad(task: () => void): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? '')) return;
  const run = () => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(task, { timeout: 5000 });
    else window.setTimeout(task, 2000);
  };
  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
}
