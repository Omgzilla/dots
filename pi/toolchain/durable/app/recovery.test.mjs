import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

// Run the same host as the CLI without making external requests. The first
// provider hangs after the model request starts; the reopened one answers.
const childCode = `
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider, fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { run } from './run.mjs';
const [db, phase] = process.argv.slice(1);
const models = createModels();
const faux = fauxProvider();
models.setProvider(faux.provider);
faux.setResponses(phase === 'start' ? [() => {
  console.log('request-started');
  setInterval(() => {}, 1000);
  return new Promise(() => {});
}] : [fauxAssistantMessage('recovered')]);
await run({ db, cwd: process.cwd(), models, model: { provider: 'faux', modelId: 'faux-1' },
  prompt: phase === 'start' ? 'Finish this after a restart.' : undefined,
  resumeId: phase === 'start' || phase === 'resume' ? undefined : phase });
`;
const cwd = new URL('.', import.meta.url);
const args = (db, phase) => ['--input-type=module', '--eval', childCode, db, phase];

test('SIGKILL during a model request, then resume and retrieve the answer', { timeout: 20_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pi-durable-test-'));
  const db = join(dir, 'session.sqlite');
  const first = spawn(process.execPath, args(db, 'start'), { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = once(first, 'close');
  let out = '', err = '';
  first.stderr.setEncoding('utf8').on('data', (chunk) => { err += chunk; });
  first.stdout.setEncoding('utf8').on('data', (chunk) => {
    out += chunk;
    if (out.includes('request-started')) first.kill('SIGKILL');
  });
  const timer = setTimeout(() => first.kill('SIGKILL'), 6000);
  timer.unref();
  try {
    const [, signal] = await closed;
    assert.match(out, /request-started/, err);
    assert.equal(signal, 'SIGKILL', err);
    const id = /^Submission: (.+)$/m.exec(err)?.[1];
    assert.ok(id, err);

    const exec = promisify(execFile);
    const resumed = await exec(process.execPath, args(db, 'resume'), { cwd, timeout: 6000 });
    assert.equal(resumed.stdout.trim(), 'recovered');
    assert.match(resumed.stderr, new RegExp(`^Submission: ${id}$`, 'm'));
    const settled = await exec(process.execPath, args(db, id), { cwd, timeout: 6000 });
    assert.equal(settled.stdout.trim(), 'recovered');
  } finally {
    clearTimeout(timer);
    if (first.exitCode === null && first.signalCode === null) {
      first.kill('SIGKILL');
      await closed;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
