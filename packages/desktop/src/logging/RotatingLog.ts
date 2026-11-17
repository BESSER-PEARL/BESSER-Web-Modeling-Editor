import fs from 'node:fs';
import path from 'node:path';

export interface RotatingLogOptions {
  /** Rotate when the file would grow past this. */
  maxBytes?: number;
  /** Rotated files kept next to the live one (`name.1.log` … `name.N.log`). */
  maxFiles?: number;
}

/** Name of rotated file `index` (1 = newest) for `file`. */
export function rotatedName(file: string, index: number): string {
  const ext = path.extname(file);
  const base = file.slice(0, file.length - ext.length);
  return `${base}.${index}${ext}`;
}

/**
 * A small size-rotating log file. Writes are synchronous: the backend logs a few lines per
 * request and a crash must not lose the last ones.
 */
export class RotatingLog {
  private size: number;
  private readonly maxBytes: number;
  private readonly maxFiles: number;

  constructor(
    readonly file: string,
    options: RotatingLogOptions = {},
  ) {
    this.maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
    this.maxFiles = Math.max(1, options.maxFiles ?? 3);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  }

  write(line: string): void {
    const text = line.endsWith('\n') ? line : `${line}\n`;
    const bytes = Buffer.byteLength(text);
    if (this.size > 0 && this.size + bytes > this.maxBytes) this.rotate();
    try {
      fs.appendFileSync(this.file, text);
      this.size += bytes;
    } catch {
      // Logging must never take the app down (disk full, file locked on Windows).
    }
  }

  /** Prefix each line with an ISO timestamp and a tag. */
  log(tag: string, message: string): void {
    const stamp = new Date().toISOString();
    for (const line of message.split(/\r?\n/)) {
      if (line.length > 0) this.write(`${stamp} [${tag}] ${line}`);
    }
  }

  rotate(): void {
    try {
      const oldest = rotatedName(this.file, this.maxFiles);
      if (fs.existsSync(oldest)) fs.rmSync(oldest);
      for (let i = this.maxFiles - 1; i >= 1; i--) {
        const from = rotatedName(this.file, i);
        if (fs.existsSync(from)) fs.renameSync(from, rotatedName(this.file, i + 1));
      }
      if (fs.existsSync(this.file)) fs.renameSync(this.file, rotatedName(this.file, 1));
    } catch {
      // A failed rotation keeps appending to the current file.
    }
    this.size = fs.existsSync(this.file) ? fs.statSync(this.file).size : 0;
  }
}
