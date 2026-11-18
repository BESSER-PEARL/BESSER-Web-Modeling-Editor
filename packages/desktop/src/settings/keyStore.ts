/**
 * The LLM API key the local modeling agent uses, encrypted at rest with Electron's
 * `safeStorage` (macOS Keychain, Windows DPAPI, libsecret/KWallet on Linux).
 *
 * - The key is never written in plain text: `userData/secrets.json` holds only the
 *   ciphertext (base64) and the provider. When the OS offers no real secret store (Linux
 *   without a keyring, where safeStorage falls back to a fixed, built-in password), the key
 *   is kept in memory for this session only and Settings says so.
 * - The key never leaves the main process except as the agent's environment
 *   (`BESSER_DESKTOP_LLM_KEY`, which the sidecar launcher removes before the agent runs).
 *   Settings and the renderer only ever see `LlmKeyInfo`. Never log it.
 */
import fs from 'node:fs';
import path from 'node:path';

import { LLM_KEY_PROVIDERS, type DesktopText, type LlmKeyInfo, type LlmKeyProvider } from '../shared/contract';
import { english } from '../i18n/desktopI18n';

/** The slice of Electron's `safeStorage` this module uses (injected; mocked in tests). */
export interface SecretCipher {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  /** Linux only: `basic_text` means no keyring, i.e. a fixed password, i.e. not secret. */
  getSelectedStorageBackend?(): string;
}

interface SecretsFile {
  version: 1;
  llm?: { provider: LlmKeyProvider; ciphertext: string };
}

export const isLlmKeyProvider = (value: unknown): value is LlmKeyProvider =>
  typeof value === 'string' && (LLM_KEY_PROVIDERS as readonly string[]).includes(value);

/** Why strong encryption is unavailable, or undefined when it is available. */
/** Why the key cannot be stored encrypted here, as a key of desktop.json (undefined: it can). */
export function encryptionProblemText(cipher: SecretCipher, platform: NodeJS.Platform): DesktopText | undefined {
  let available = false;
  try {
    available = cipher.isEncryptionAvailable();
  } catch {
    available = false;
  }
  if (!available) return { key: 'settings.key.noSecureStorage' };
  if (platform === 'linux' && cipher.getSelectedStorageBackend) {
    const backend = cipher.getSelectedStorageBackend();
    if (backend === 'basic_text' || backend === 'unknown') return { key: 'settings.key.noKeyring' };
  }
  return undefined;
}

/** `encryptionProblemText` in English. */
export function encryptionProblem(cipher: SecretCipher, platform: NodeJS.Platform): string | undefined {
  const text = encryptionProblemText(cipher, platform);
  return text ? english(text) : undefined;
}

export class LlmKeyStore {
  private sessionKey: { provider: LlmKeyProvider; key: string } | null = null;

  constructor(
    private readonly file: string,
    private readonly cipher: SecretCipher,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  info(): LlmKeyInfo {
    const text = encryptionProblemText(this.cipher, this.platform);
    const warning = { storageWarning: text ? english(text) : undefined, storageWarningText: text };
    if (this.sessionKey) {
      return { configured: true, provider: this.sessionKey.provider, storage: 'session', ...warning };
    }
    const stored = this.readFile().llm;
    if (stored && isLlmKeyProvider(stored.provider)) {
      return { configured: true, provider: stored.provider, storage: 'encrypted', ...warning };
    }
    return { configured: false, ...warning };
  }

  /** The key and its provider, or null. Main process only. */
  get(): { provider: LlmKeyProvider; key: string } | null {
    if (this.sessionKey) return { ...this.sessionKey };
    const stored = this.readFile().llm;
    if (!stored || !isLlmKeyProvider(stored.provider) || encryptionProblem(this.cipher, this.platform)) return null;
    try {
      const key = this.cipher.decryptString(Buffer.from(stored.ciphertext, 'base64'));
      return key ? { provider: stored.provider, key } : null;
    } catch {
      // A key encrypted by another user/machine (copied profile) cannot be read: treat as unset.
      return null;
    }
  }

  /** Store a key (encrypted, or for this session); an empty key clears it. */
  set(provider: LlmKeyProvider, key: string): LlmKeyInfo {
    if (!isLlmKeyProvider(provider)) throw new Error('Unsupported provider');
    const trimmed = typeof key === 'string' ? key.trim() : '';
    if (!trimmed) return this.clear();
    if (/[\s\0]/.test(trimmed) || trimmed.length > 4096) throw new Error('That does not look like an API key.');
    if (encryptionProblem(this.cipher, this.platform)) {
      this.writeFile({ version: 1 });
      this.sessionKey = { provider, key: trimmed };
      return this.info();
    }
    const ciphertext = this.cipher.encryptString(trimmed).toString('base64');
    this.sessionKey = null;
    this.writeFile({ version: 1, llm: { provider, ciphertext } });
    return this.info();
  }

  clear(): LlmKeyInfo {
    this.sessionKey = null;
    this.writeFile({ version: 1 });
    return this.info();
  }

  private readFile(): SecretsFile {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as SecretsFile;
      return parsed && typeof parsed === 'object' ? parsed : { version: 1 };
    } catch {
      return { version: 1 };
    }
  }

  private writeFile(content: SecretsFile): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(content, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}
