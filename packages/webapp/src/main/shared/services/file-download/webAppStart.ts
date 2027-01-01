/**
 * How a downloaded web app is started: with one command that unpacks its ZIP and runs the `start.py` in it.
 */

const two = (value: number): string => String(value).padStart(2, '0');

/**
 * The name a web app's ZIP is saved under. The time in it makes it a new name for every download: the browser would
 * call a second `web_app.zip` "web_app (1).zip" without telling the page, and the command would start the older app.
 * Only letters, digits, "_" and "-" are left, so that the name needs no quotes in any shell.
 */
export function webAppFileName(fileName: string, now = new Date()): string {
  const name = fileName.replace(/\.zip$/i, '').replace(/[^A-Za-z0-9_]+/g, '_') || 'web_app';
  const time = `${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return `${name}-${time}.zip`;
}

/**
 * Whether the ZIP has a `start.py` in its root, read from its list of files. An app in several versions has a folder
 * for each instead.
 */
export async function hasStartScript(zip: Blob): Promise<boolean> {
  const bytes = new TextDecoder('latin1').decode(await zip.arrayBuffer());
  // An entry of the list: its signature, the length of the name (8) at byte 28 and the name at byte 46.
  return /PK\x01\x02[^]{24}\x08\x00[^]{16}start\.py/.test(bytes);
}

/** Whether the app in the ZIP asks people to sign in: only then does its backend have an `accounts.py`. */
export async function hasAccounts(zip: Blob): Promise<boolean> {
  const bytes = new TextDecoder('latin1').decode(await zip.arrayBuffer());
  // As above: the name has 19 bytes.
  return /PK\x01\x02[^]{24}\x13\x00[^]{16}backend\/accounts\.py/.test(bytes);
}

/** The system the browser runs on, as far as the command and the program to paste it into differ. */
export function terminalOf(platform = `${navigator.platform} ${navigator.userAgent}`): 'Terminal' | 'PowerShell' {
  return /win(32|64|dows)/i.test(platform) ? 'PowerShell' : 'Terminal';
}

/**
 * The command that unpacks `fileName` (from `webAppFileName`) in the Downloads folder and starts the app. It skips what
 * is unpacked already, by an earlier run or by the browser (Safari does), so the same command starts the app again.
 * Python unpacks it: the app needs it anyway, and `unzip` is not on every Linux.
 *
 * It stops at the first step that fails, or it would run another `start.py` that lies in Downloads. On Windows it works
 * in PowerShell and in the command prompt: in the double quotes is nothing that either replaces, so no `$LASTEXITCODE`.
 */
export function startCommand(fileName: string, terminal = terminalOf()): string {
  const folder = fileName.replace(/\.zip$/, '');
  return terminal === 'PowerShell'
    ? `powershell -Command "cd ~/Downloads -ErrorAction Stop; if (!(Test-Path ${folder})) { python -m zipfile -e ${fileName} ${folder}; if (Get-Variable LASTEXITCODE -ValueOnly) { exit 1 } }; cd ${folder} -ErrorAction Stop; python start.py"`
    : `cd ~/Downloads && { [ -d ${folder} ] || python3 -m zipfile -e ${fileName} ${folder}; } && cd ${folder} && python3 start.py`;
}
