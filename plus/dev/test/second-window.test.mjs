/**
 * Which window a launch becomes, on each system. The decision is made as
 * `paths.mjs` loads, so each case loads it afresh with a stand-in Electron.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

registerHooks({
  resolve: (specifier, context, next) => (specifier === 'electron'
    ? { url: 'data:text/javascript,export const app = new Proxy({}, { get: (_, key) => globalThis.__electronStandIn.app[key] });', shortCircuit: true }
    : next(specifier, context)),
});

const SECOND = '--pdc-profile=2';
const home = mkdtempSync(join(tmpdir(), 'pdc-second-'));
test.after(() => rmSync(home, { recursive: true, force: true }));

let turn = 0;
/**
 * @param {string} platform
 * @param {string[]} args
 * @param {Array<'first'|'second'>} taken the places other processes hold
 */
async function launch(platform, args, taken) {
  let userData = home;
  /** @type {string[][]} */
  const relaunched = [];
  /** @type {string[]} */
  const asked = [];
  Object.assign(globalThis, { __electronStandIn: { app: {
    getPath: () => userData,
    setPath: (/** @type {string} */ _name, /** @type {string} */ path) => { userData = path; },
    requestSingleInstanceLock: () => {
      const place = userData === home ? 'first' : 'second';
      asked.push(place);
      return !taken.includes(place);
    },
    relaunch: (/** @type {{args: string[]}} */ options) => relaunched.push(options.args),
  } } });
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  const argv = process.argv;
  try {
    Object.defineProperty(process, 'platform', { ...real, value: platform });
    process.argv = ['game', ...args];
    const { WINDOW_SLOT } = await import(`../../app/main/paths.mjs?${turn += 1}`);
    return { slot: WINDOW_SLOT, relaunched, asked };
  } finally {
    Object.defineProperty(process, 'platform', /** @type {PropertyDescriptor} */ (real));
    process.argv = argv;
  }
}

for (const platform of ['win32', 'linux', 'darwin']) {
  test(`${platform}: the first launch and one that asks for the second place get them`, async () => {
    assert.deepEqual(await launch(platform, [], []), { slot: 1, relaunched: [], asked: ['first'] });
    assert.deepEqual(await launch(platform, [SECOND], ['first']), { slot: 2, relaunched: [], asked: ['second'] });
    assert.deepEqual(await launch(platform, [SECOND], ['first', 'second']), { slot: 0, relaunched: [], asked: ['second'] });
  });
}

test('starting again takes the second place on Windows and Linux', async () => {
  for (const platform of ['win32', 'linux']) {
    assert.deepEqual(await launch(platform, [], ['first']), { slot: 2, relaunched: [], asked: ['first', 'second'] });
    assert.deepEqual(await launch(platform, [], ['first', 'second']), { slot: 0, relaunched: [], asked: ['first', 'second'] });
  }
});

test('on macOS starting again starts over for the second place, trying one lock per process', async () => {
  assert.deepEqual(await launch('darwin', ['--flag'], ['first']), { slot: 0, relaunched: [['--flag', SECOND]], asked: ['first'] });
});
