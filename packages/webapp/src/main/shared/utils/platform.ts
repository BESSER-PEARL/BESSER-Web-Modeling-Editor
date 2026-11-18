/** True on Apple platforms, where shortcuts use the Command key. */
export const isMacPlatform = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent);

/** Label of the shortcut modifier key: ⌘ on Apple platforms, Ctrl elsewhere. */
export const modKeyLabel = isMacPlatform ? '⌘' : 'Ctrl';
