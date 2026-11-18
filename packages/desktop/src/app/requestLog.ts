/** Test/diagnostic aid (BESSER_DESKTOP_LOG_REQUESTS=1): every network request's URL to logs/requests.log. */
import path from 'node:path';
import type { Session } from 'electron';

import { RotatingLog } from '../logging/RotatingLog';

/** `https://host/path` of a request: no query or fragment (they may carry tokens). */
export function shownUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return value;
  }
}

export function logRequests(session: Session, logsDir: string): void {
  const requestLog = new RotatingLog(path.join(logsDir, 'requests.log'));
  session.webRequest.onBeforeRequest((details, callback) => {
    if (!details.url.startsWith('app://') && !details.url.startsWith('devtools://')) {
      requestLog.log('request', `${details.method} ${shownUrl(details.url)}`);
    }
    callback({});
  });
}
