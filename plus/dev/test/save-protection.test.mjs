/**
 * The key that protects the saves, on systems with a password store and on the
 * Linux desktops that have none.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createPokemon } from '../../app/renderer/engine/pokemon.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';

// `save.mjs` runs in Electron's main process: a stand-in for the two parts of
// Electron it uses, whose store works only while `store.available`.
const home = mkdtempSync(join(tmpdir(), 'pdc-save-'));
const keyFile = join(home, 'saves-plus-2', '.protection.key');
const store = { available: false };
const refuse = () => { if (!store.available) throw new Error('Encryption is not available.'); };
Object.assign(globalThis, {
  __electronStandIn: {
    app: { getPath: () => home, setPath() {}, requestSingleInstanceLock: () => true },
    safeStorage: {
      isEncryptionAvailable: () => store.available,
      encryptString: (/** @type {string} */ text) => { refuse(); return Buffer.from(`v10${[...text].reverse().join('')}`); },
      decryptString: (/** @type {Buffer} */ data) => { refuse(); return [...data.toString().slice(3)].reverse().join(''); },
    },
  },
});
registerHooks({
  resolve: (specifier, context, next) => (specifier === 'electron'
    ? { url: 'data:text/javascript,export const { app, safeStorage } = globalThis.__electronStandIn;', shortCircuit: true }
    : next(specifier, context)),
});

const real = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(process, 'platform'));
let start = 0;
/**
 * Start the game on a system and have it sign the same catch, which takes the
 * key: two starts that sign alike read the same key.
 * @param {string} platform
 * @param {boolean} available whether there is a password store
 */
async function sign(platform, available) {
  store.available = available;
  Object.defineProperty(process, 'platform', { ...real, value: platform });
  try {
    const { issueOwnership } = await import(`../../app/main/save.mjs?${start += 1}`);
    return (await issueOwnership(0, caught, 'capture')).signature;
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
}
const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };
const caught = ready
  ? Object.assign(createPokemon(new Rng(1), 25, 5), { caughtAt: Date.now(), ball: 'poke-ball' }) : null;
const forgetKey = () => rmSync(join(home, 'saves-plus-2'), { recursive: true, force: true });
test.after(() => rmSync(home, { recursive: true, force: true }));

test('Linux without a password store keeps its key, also once a store turns up', options, async () => {
  forgetKey();
  const first = await sign('linux', false);
  assert.match(readFileSync(keyFile, 'utf8'), /^plain:[a-f0-9]{64}$/);
  assert.equal(await sign('linux', false), first);
  assert.equal(await sign('linux', true), first);
});

test('with a password store the key is encrypted on every system', options, async () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    forgetKey();
    const first = await sign(platform, true);
    assert.match(readFileSync(keyFile, 'utf8'), /^v10/, platform);
    assert.equal(await sign(platform, true), first, platform);
  }
});

test('a plain key is refused where there is always a store', options, async () => {
  for (const platform of ['win32', 'darwin']) {
    forgetKey();
    await sign('linux', false);
    await assert.rejects(sign(platform, true), /Invalid save protection key/, platform);
    forgetKey();
    await assert.rejects(sign(platform, false), /not available/, platform);
  }
});
