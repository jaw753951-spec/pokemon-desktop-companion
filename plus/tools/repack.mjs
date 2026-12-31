// Packs the working source into app.asar and points the exe's integrity
// hash at it. node repack.mjs <src> <plus> <scratch>
import { cpSync, rmSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire as req } from 'node:module';
import { join } from 'node:path';
const [src, plus, scratch] = process.argv.slice(2);
const asar = req('C:/pokemon-destop-companion/package.json')('@electron/asar');
const stage = join(scratch, 'stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage);
cpSync(join(src, 'app'), join(stage, 'app'), { recursive: true });
copyFileSync(join(src, 'package.json'), join(stage, 'package.json'));
const out = join(scratch, 'new.asar');
rmSync(out, { force: true });
await asar.createPackage(stage, out);
const hash = (p) => createHash('sha256').update(asar.getRawHeader(p).headerString).digest('hex');
const liveAsar = join(plus, 'resources', 'app.asar');
const oldHash = hash(liveAsar), newHash = hash(out);
const exePath = join(plus, 'Pokemon Desktop Companion.exe');
const exe = readFileSync(exePath);
const at = [];
for (let i = exe.indexOf(oldHash, 0, 'latin1'); i >= 0; i = exe.indexOf(oldHash, i + 1, 'latin1')) at.push(i);
if (at.length !== 1) throw Error('old hash found ' + at.length + ' times');
exe.write(newHash, at[0], 'latin1');
writeFileSync(join(scratch, 'new.exe'), exe);
console.log(JSON.stringify({ oldHash, newHash, offset: at[0], exe: exePath }));
