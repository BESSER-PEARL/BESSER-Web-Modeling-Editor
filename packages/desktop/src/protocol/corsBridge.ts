/**
 * The hosted services only accept the web editor's own origin, not `app://besser`: the
 * backend's CORS allow-list is `https://editor.besser-pearl.org` plus localhost, and the
 * modeling agent's WebSocket answers 403 to any other Origin. For requests from the app to
 * those hosts, the main process presents the request with the web editor's Origin and hands
 * the answer back to the page with the page's own origin. Only the listed hosts are
 * rewritten (HTTP and WebSocket); everything else keeps Chromium's normal CORS.
 *
 * The local backend needs none of this: it is started with `CORS_ORIGINS` listing `app://besser`.
 */
import type { Session } from 'electron';

import { APP_ORIGIN } from '../shared/contract';

export interface CorsBridgeTarget {
  /** Origin of the backend, e.g. `https://editor.besser-pearl.org`. */
  backendOrigin: string;
  /** The Origin the backend accepts. */
  acceptedOrigin: string;
}

type Headers = Record<string, string | string[]>;

const findKey = (headers: Headers, name: string): string | undefined =>
  Object.keys(headers).find((key) => key.toLowerCase() === name);

/** Outgoing: replace the app's Origin with the one the backend accepts. */
export function rewriteRequestHeaders(
  headers: Record<string, string>,
  target: CorsBridgeTarget,
): Record<string, string> {
  const out = { ...headers };
  const key = findKey(out, 'origin');
  if (key && out[key] === APP_ORIGIN) out[key] = target.acceptedOrigin;
  return out;
}

/** Incoming: point Access-Control-Allow-Origin back at the app's origin. */
export function rewriteResponseHeaders(headers: Headers, target: CorsBridgeTarget): Headers {
  const out: Headers = { ...headers };
  const key = findKey(out, 'access-control-allow-origin');
  if (!key) return out;
  const value = Array.isArray(out[key]) ? (out[key] as string[])[0] : (out[key] as string);
  if (value === target.acceptedOrigin) out[key] = [APP_ORIGIN];
  return out;
}

/** The target whose origin `url` (http(s) or ws(s)) is on, if any. */
export function findTarget(url: string, targets: CorsBridgeTarget[]): CorsBridgeTarget | undefined {
  let origin: string;
  try {
    origin = new URL(url).origin.replace(/^ws/, 'http');
  } catch {
    return undefined;
  }
  return targets.find((target) => target.backendOrigin === origin);
}

export interface CorsBridge {
  setTargets(targets: CorsBridgeTarget[]): void;
}

/** Install the webRequest hooks once; `setTargets([])` turns the rewriting off. */
export function installCorsBridge(session: Session): CorsBridge {
  let targets: CorsBridgeTarget[] = [];

  session.webRequest.onBeforeSendHeaders((details, callback) => {
    const target = findTarget(details.url, targets);
    if (target) {
      callback({ requestHeaders: rewriteRequestHeaders(details.requestHeaders, target) });
      return;
    }
    callback({});
  });
  session.webRequest.onHeadersReceived((details, callback) => {
    const target = findTarget(details.url, targets);
    if (target && details.responseHeaders) {
      callback({ responseHeaders: rewriteResponseHeaders(details.responseHeaders, target) });
      return;
    }
    callback({});
  });

  return {
    setTargets(next) {
      targets = [...next];
    },
  };
}

/**
 * Hosts to bridge for a runtime: the hosted editor's host whenever the backend or the agent
 * is on it (in local mode the agent usually still is).
 */
export function bridgeTargetsFor(urls: string[], hostedOrigin: string): CorsBridgeTarget[] {
  const onHosted = urls.some((url) => findTarget(url, [{ backendOrigin: hostedOrigin, acceptedOrigin: hostedOrigin }]));
  return onHosted ? [{ backendOrigin: hostedOrigin, acceptedOrigin: hostedOrigin }] : [];
}
