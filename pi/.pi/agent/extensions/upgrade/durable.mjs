// Run with the local Durable directory as cwd and its upgrade.lock held exclusively.
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const unit = 'pi-durable-worker.service';
const files = ['package.json', 'package-lock.json', 'node_modules'];
const packages = ['chord', 'pi-coding-agent', 'pi-durable', 'pi-schema', 'pi-ai'];
const release = /^\d+\.\d+\.\d+$/;

async function run(command, args, cwd, timeout) {
  try {
    return (await exec(command, args, { cwd, timeout })).stdout.trim();
  } catch (error) {
    const detail = (error.stderr?.trim() || error.stdout?.trim() || error.message).slice(-1600);
    throw new Error(`${command} ${args.join(' ')} failed: ${detail}`, { cause: error });
  }
}

const systemctl = (...args) => run('systemctl', ['--user', ...args, unit], undefined, 60_000);

async function upgrade(version) {
  if (!release.test(version ?? '')) throw new Error(`Not a supported Pi release: ${version}`);
  const manifest = JSON.parse(await readFile('package.json', 'utf8'));
  if (manifest.name !== 'local-pi-durable') throw new Error('Unrecognized Durable installation.');
  const pins = packages.map((name) => {
    const key = `@earendil-works/${name}`;
    const group = name === 'pi-ai' ? manifest.devDependencies : manifest.dependencies;
    if (!release.test(group?.[key] ?? '')) throw new Error(`Expected an exact release pin for ${key}.`);
    return { key, group };
  });
  if (pins.every(({ key, group }) => group[key] === version)) {
    console.log(`Pi Durable is already pinned to ${version}.`);
    return;
  }
  for (const { key, group } of pins) group[key] = version;

  const stage = await mkdtemp('.upgrade-');
  const undo = [];
  let restoreWorker = false;
  let keepStage = false;
  try {
    await writeFile(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    await copyFile('package-lock.json', join(stage, 'package-lock.json'));
    for (const entry of await readdir('.', { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.mjs')) await copyFile(entry.name, join(stage, entry.name));
    }
    await run('npm', ['install', '--include=dev', '--no-audit', '--no-fund'], stage, 8 * 60_000);
    await run(process.execPath, ['--test'], stage, 60_000);

    const state = await systemctl('show', '--property=ActiveState', '--value');
    if (!['active', 'inactive', 'failed'].includes(state)) throw new Error(`Durable worker is in an unexpected state: ${state}.`);
    restoreWorker = state === 'active';
    if (restoreWorker) await systemctl('stop');
    for (const file of files) {
      const backup = join(stage, `previous-${file}`);
      await rename(file, backup);
      undo.push(() => rename(backup, file));
      await rename(join(stage, file), file);
      undo.push(() => rename(file, join(stage, file)));
    }
    if (restoreWorker) {
      await systemctl('start');
      await systemctl('is-active');
    }
    console.log(`Pi Durable upgraded to ${version}; staged tests passed${restoreWorker ? ' and the worker restarted' : ''}.`);
  } catch (error) {
    try {
      if (undo.length && restoreWorker) await systemctl('stop');
      for (const revert of undo.reverse()) await revert();
      if (restoreWorker) await systemctl('start');
    } catch (recovery) {
      keepStage = undo.length > 0;
      throw new Error(`${error.message}\nAutomatic recovery failed: ${recovery.message}${keepStage ? `\nUpgrade files retained in ${join(process.cwd(), stage)}.` : ''}`);
    }
    throw error;
  } finally {
    if (!keepStage) await rm(stage, { recursive: true, force: true });
  }
}

try {
  await upgrade(process.argv[2]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
