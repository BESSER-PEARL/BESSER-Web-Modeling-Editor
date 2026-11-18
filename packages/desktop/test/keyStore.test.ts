import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { encryptionProblem, LlmKeyStore, type SecretCipher } from '../src/settings/keyStore';
import { localize } from '../src/i18n/desktopI18n';

/** A stand-in for Electron's safeStorage: reversible, but never the plain text. */
function fakeCipher(options: { available?: boolean; backend?: string } = {}): SecretCipher & { calls: number } {
  const cipher = {
    calls: 0,
    isEncryptionAvailable: () => options.available ?? true,
    encryptString: (plain: string) => {
      cipher.calls += 1;
      return Buffer.from(`enc:${[...plain].reverse().join('')}`, 'utf8');
    },
    decryptString: (data: Buffer) => {
      const text = data.toString('utf8');
      if (!text.startsWith('enc:')) throw new Error('bad ciphertext');
      return [...text.slice(4)].reverse().join('');
    },
    getSelectedStorageBackend: () => options.backend ?? 'gnome_libsecret',
  };
  return cipher;
}

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'besser-keys-')), 'secrets.json');
const KEY = 'sk-ant-api03-SECRETVALUE';

describe('LlmKeyStore', () => {
  it('stores the key encrypted, never in plain text, and reads it back', () => {
    const file = tmpFile();
    const store = new LlmKeyStore(file, fakeCipher(), 'linux');
    expect(store.info()).toEqual({ configured: false, storageWarning: undefined });
    expect(store.set('anthropic', `  ${KEY}  `)).toEqual({ configured: true, provider: 'anthropic', storage: 'encrypted', storageWarning: undefined });
    const raw = fs.readFileSync(file, 'utf8');
    expect(raw).not.toContain(KEY);
    expect(raw).toContain('"provider": "anthropic"');
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o077).toBe(0);
    // A new store (next launch) decrypts it.
    expect(new LlmKeyStore(file, fakeCipher(), 'linux').get()).toEqual({ provider: 'anthropic', key: KEY });
  });

  it('info never carries the key', () => {
    const store = new LlmKeyStore(tmpFile(), fakeCipher(), 'darwin');
    store.set('openai', KEY);
    expect(JSON.stringify(store.info())).not.toContain(KEY);
  });

  it('an empty key, or clear(), removes it', () => {
    const file = tmpFile();
    const store = new LlmKeyStore(file, fakeCipher(), 'win32');
    store.set('openai', KEY);
    expect(store.set('openai', '   ').configured).toBe(false);
    store.set('mistral', KEY);
    expect(store.clear()).toMatchObject({ configured: false });
    expect(store.get()).toBeNull();
    expect(fs.readFileSync(file, 'utf8')).not.toContain('ciphertext');
  });

  it('keeps the key in memory only when there is no real secret store', () => {
    for (const cipher of [fakeCipher({ available: false }), fakeCipher({ backend: 'basic_text' })]) {
      const file = tmpFile();
      const store = new LlmKeyStore(file, cipher, 'linux');
      const info = store.set('nebius', KEY);
      expect(info).toMatchObject({ configured: true, storage: 'session' });
      expect(info.storageWarning).toMatch(/this session only/);
      expect(info.storageWarningText?.key).toMatch(/^settings\.key\.(noSecureStorage|noKeyring)$/);
      expect(localize('fr', info.storageWarningText!)).toMatch(/cette session/);
      expect(store.get()).toEqual({ provider: 'nebius', key: KEY });
      expect(cipher.calls).toBe(0);
      expect(fs.readFileSync(file, 'utf8')).not.toContain(KEY);
      // The next launch has no key.
      expect(new LlmKeyStore(file, cipher, 'linux').get()).toBeNull();
    }
  });

  it('a ciphertext it cannot decrypt (copied profile) counts as no key', () => {
    const file = tmpFile();
    fs.writeFileSync(file, JSON.stringify({ version: 1, llm: { provider: 'openai', ciphertext: Buffer.from('garbage').toString('base64') } }));
    expect(new LlmKeyStore(file, fakeCipher(), 'linux').get()).toBeNull();
  });

  it('rejects unknown providers and malformed keys', () => {
    const store = new LlmKeyStore(tmpFile(), fakeCipher(), 'linux');
    expect(() => store.set('google' as never, KEY)).toThrow(/Unsupported provider/);
    expect(() => store.set('openai', 'two words')).toThrow(/API key/);
  });

  it('basic_text matters only on Linux', () => {
    expect(encryptionProblem(fakeCipher({ backend: 'basic_text' }), 'darwin')).toBeUndefined();
    expect(encryptionProblem(fakeCipher({ backend: 'kwallet5' }), 'linux')).toBeUndefined();
  });
});
