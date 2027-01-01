import { describe, expect, it } from 'vitest';

import { hasAccounts, hasStartScript, startCommand, terminalOf, webAppFileName } from '../file-download/webAppStart';

const AT = new Date(2026, 11, 24, 9, 5, 7);

/** The list of files at the end of a ZIP, with only what is read of it: signature, length of the name, name. */
const zipWith = (...names: string[]): Blob => {
  const entry = (name: string) => {
    const bytes = new Uint8Array(46 + name.length);
    bytes.set([0x50, 0x4b, 1, 2]);
    bytes[28] = name.length;
    bytes.set([...name].map((char) => char.charCodeAt(0)), 46);
    return bytes;
  };
  const parts = names.map(entry);
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  parts.reduce((offset, part) => { all.set(part, offset); return offset + part.length; }, 0);
  return { arrayBuffer: async () => all.buffer } as unknown as Blob;
};

describe('the name of a downloaded web app', () => {
  it('is new for every download, so the browser never numbers it', () => {
    expect(webAppFileName('web_app.zip', AT)).toBe('web_app-1224-090507.zip');
    expect(webAppFileName('web_app.zip', new Date(AT.getTime() + 1000))).toBe('web_app-1224-090508.zip');
  });

  it.each([
    ['My hikes.zip', 'My_hikes'],
    ['a"; rm -rf ~; echo ".zip', 'a_rm_rf_echo_'],
    ['$(reboot)`reboot`%PATH%&|.zip', '_reboot_reboot_PATH_'],
    ["-rf '..\\..\\x'\n.zip", '_rf_x_'],
    ['Randonnées 远足.ZIP', 'Randonn_es_'],
    ['.zip', 'web_app'],
  ])('has nothing a shell reads: %j', (fileName, name) => {
    expect(webAppFileName(fileName, AT)).toBe(`${name}-1224-090507.zip`);
    for (const terminal of ['Terminal', 'PowerShell'] as const) {
      // The command is the same but for the name, which stands in it as one plain word.
      expect(startCommand(webAppFileName(fileName, AT), terminal).replaceAll(`${name}-1224-090507`, 'X')).toBe(startCommand('X.zip', terminal));
    }
  });
});

describe('whether the app in a ZIP asks people to sign in', () => {
  it('is told by the accounts of its backend', async () => {
    expect(await hasAccounts(zipWith('start.py', 'backend/accounts.py'))).toBe(true);
    // The screens for the accounts are not the backend's, and a class of the model named Accounts makes no such file.
    expect(await hasAccounts(zipWith('start.py', 'backend/main_api.py', 'frontend/src/accounts/session.ts'))).toBe(false);
  });
});

describe('the command that starts a web app', () => {
  it('unpacks what is not unpacked yet and starts it, on macOS and Linux', () => {
    expect(startCommand('app-1.zip', 'Terminal')).toBe(
      'cd ~/Downloads && { [ -d app-1 ] || python3 -m zipfile -e app-1.zip app-1; } && cd app-1 && python3 start.py',
    );
  });

  it('does the same on Windows, with nothing in its double quotes that PowerShell or the command prompt replaces', () => {
    const command = startCommand('app-1.zip', 'PowerShell');
    expect(command).toBe(
      'powershell -Command "cd ~/Downloads -ErrorAction Stop; if (!(Test-Path app-1)) { python -m zipfile -e app-1.zip app-1; if (Get-Variable LASTEXITCODE -ValueOnly) { exit 1 } }; cd app-1 -ErrorAction Stop; python start.py"',
    );
    expect(command).not.toMatch(/[$`%^&|]/);
  });

  it('goes on to the next step only when the one before worked, or it would run another start.py in Downloads', () => {
    expect(startCommand('app-1.zip', 'Terminal').split(/ && /)).toHaveLength(4);
    const steps = startCommand('app-1.zip', 'PowerShell').match(/"(.*)"/)![1].split('; ');
    // PowerShell goes on after an error: every "cd" is told to stop, and the program that unpacks is asked how it went.
    for (const cd of steps.filter((step) => step.startsWith('cd '))) expect(cd).toMatch(/ -ErrorAction Stop$/);
    expect(steps[steps.findIndex((step) => step.includes('zipfile')) + 1]).toContain('LASTEXITCODE');
  });

  it.each([
    ['Win32 Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'PowerShell'],
    ['MacIntel Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Terminal'],
    ['Linux x86_64 Mozilla/5.0 (X11; Linux x86_64)', 'Terminal'],
  ])('is for the system of the browser: %s', (platform, terminal) => {
    expect(terminalOf(platform)).toBe(terminal);
  });
});

describe('hasStartScript', () => {
  it('finds start.py in the root of the ZIP only', async () => {
    expect(await hasStartScript(zipWith('README.md', 'start.py', 'backend/main_api.py'))).toBe(true);
    expect(await hasStartScript(zipWith('base/start.py', 'clinician/start.py'))).toBe(false);
    expect(await hasStartScript(zipWith('restart.py', 'start.pyc', 'README.md'))).toBe(false);
  });
});
