/**
 * Environment variables that replace what the app loads or executes: the renderer's URL, the
 * served webapp and the bundled Python. They are for development; a packaged (signed) app
 * ignores them, so a launcher or shortcut that sets one cannot turn it into a shell for other
 * content or code.
 */
export const DEV_ONLY_ENV = ['BESSER_DESKTOP_DEV_SERVER_URL', 'BESSER_DESKTOP_WEBAPP_DIR', 'BESSER_DESKTOP_RUNTIME_DIR'] as const;

export type DevOnlyEnv = (typeof DEV_ONLY_ENV)[number];

/** The variable's value in an unpackaged app; always undefined in a packaged one. */
export function devOnlyEnv(env: NodeJS.ProcessEnv, isPackaged: boolean, name: DevOnlyEnv): string | undefined {
  if (isPackaged) return undefined;
  return env[name]?.trim() || undefined;
}

/** The development-only variables that are set but ignored (packaged app), for the log. */
export function ignoredDevEnv(env: NodeJS.ProcessEnv, isPackaged: boolean): DevOnlyEnv[] {
  return isPackaged ? DEV_ONLY_ENV.filter((name) => !!env[name]?.trim()) : [];
}
