import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider, fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { cancel, captureReview, jobDir, listJobs, readCase, readStatus, submit, submitCase } from './queue.mjs';
import { work } from './worker-runtime.mjs';

const model = { provider: 'faux', modelId: 'faux-1' };
async function until(check) {
  const end = Date.now() + 9000;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await sleep(50);
  }
  throw new Error('Timed out waiting for job state');
}

const childCode = `
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider, fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { work } from './worker-runtime.mjs';
const [dir, phase] = process.argv.slice(1);
const models = createModels();
const faux = fauxProvider();
models.setProvider(faux.provider);
faux.setResponses(phase === 'hang' ? [() => {
  console.log('request-started');
  setInterval(() => {}, 1000);
  return new Promise(() => {});
}] : [fauxAssistantMessage('same job recovered')]);
const stop = new AbortController();
process.once('SIGTERM', () => stop.abort());
await work(dir, { models, model: { provider: 'faux', modelId: 'faux-1' }, signal: stop.signal, pollMs: 50 });
`;

test('jobs persist without the submitting process; a killed worker reuses the same submission', { timeout: 22_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), 'pi-job-test-'));
  const children = [];
  const start = (phase) => {
    const child = spawn(process.execPath, ['--input-type=module', '--eval', childCode, base, phase], {
      cwd: new URL('.', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(child, 'close');
    children.push([child, exited]);
    return [child, exited];
  };
  try {
    const { id } = await submit(base, { profile: 'text', brief: 'test persistence' });
    const cancelled = await submit(base, { profile: 'text', brief: 'must not run' });
    await cancel(base, cancelled.id);
    const dir = jobDir(base, id);
    const [first, firstExit] = start('hang');
    let output = '';
    first.stdout.on('data', (data) => { output += data; });
    await until(() => output.includes('request-started'));
    const submitted = await until(async () => (await readStatus(dir)).submissionId);
    first.kill('SIGKILL');
    assert.equal((await firstExit)[1], 'SIGKILL');
    const [second, secondExit] = start('finish');
    const done = await until(async () => { const status = await readStatus(dir); return status.state === 'done' && status; });
    assert.equal(done.submissionId, submitted);
    assert.equal(done.result, 'same job recovered');
    await until(async () => (await readStatus(jobDir(base, cancelled.id))).state === 'cancelled');
    second.kill('SIGTERM');
    assert.equal((await secondExit)[0], 0);
  } finally {
    for (const [child, exit] of children) { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await exit; }
    await rm(base, { recursive: true, force: true });
  }
});

test('an evidence case runs two confined lanes concurrently under the same case', { timeout: 14_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pi-case-test-'));
  const stop = new AbortController();
  let working;
  let release;
  const barrier = new Promise((resolve) => { release = resolve; });
  try {
    const base = join(dir, 'queue');
    const evidenceDir = join(dir, 'evidence');
    const skillDir = join(dir, 'skill');
    await mkdir(join(evidenceDir, 'rpc'), { recursive: true });
    await mkdir(join(evidenceDir, 'signals'), { recursive: true });
    await mkdir(join(skillDir, 'references'), { recursive: true });
    await writeFile(join(evidenceDir, 'rpc/sample.txt'), 'Synthetic RPC observation');
    await writeFile(join(evidenceDir, 'signals/metric.txt'), 'Synthetic metrics observation');
    await writeFile(join(skillDir, 'SKILL.md'), 'Synthetic investigation guidance');
    for (const name of ['endpoint-discovery', 'routing-ownership', 'architecture', 'reporting', 'data-sources', 'node-debugging']) {
      await writeFile(join(skillDir, 'references', `${name}.md`), `Synthetic ${name} reference`);
    }
    const params = { evidenceDir, target: 'fixture only', from: '2026-12-02T10:00:00Z', to: '2026-12-02T11:00:00Z', question: 'Does the fixture agree?', skillDir };
    await assert.rejects(submitCase(base, { ...params, from: '2026-02-31T10:00:00Z' }), /Invalid UTC timestamp/);
    const detail = await submitCase(base, params);
    assert.deepEqual(await readCase(base, detail.id), detail);
    assert.equal((await listJobs(base)).length, 2);
    const models = createModels();
    const faux = fauxProvider();
    models.setProvider(faux.provider);
    const started = [];
    const answer = async (ctx) => {
      const message = ctx.messages.find((m) => m.role === 'user');
      const text = typeof message.content === 'string' ? message.content : message.content.map((p) => p.text).join('');
      assert.ok(text.includes(detail.id));
      assert.ok(text.includes('skill/SKILL.md'));
      assert.notEqual(text.includes('evidence/rpc/sample.txt'), text.includes('evidence/signals/metric.txt'));
      started.push(text);
      if (started.length === 2) release();
      await barrier;
      return fauxAssistantMessage('fixture only');
    };
    faux.setResponses([answer, answer]);
    working = work(base, { models, model, signal: stop.signal, pollMs: 50, slots: 2 });
    for (const { id } of detail.jobs) {
      const result = await until(async () => { const status = await readStatus(jobDir(base, id)); return ['done', 'failed'].includes(status.state) && status; });
      assert.equal(result.result, 'fixture only');
      assert.equal(result.snapshot, detail.snapshot);
    }
    assert.equal(started.length, 2);
    assert.notEqual(started[0], started[1]);
  } finally {
    release();
    stop.abort();
    await working;
    await rm(dir, { recursive: true, force: true });
  }
});

test('review captures a fixed bundle, rejects symlinks, and cannot read outside it', { timeout: 14_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), 'pi-review-test-'));
  const stop = new AbortController();
  let working;
  try {
    const dir = join(base, 'candidate');
    const skills = join(base, 'skills');
    const role = join(base, 'role.md');
    await mkdir(dir);
    await writeFile(join(dir, 'changes.patch'), 'test diff\n');
    await writeFile(role, 'Review the fixture.');
    for (const name of ['dwellir', 'dwellir-charm-development']) {
      await mkdir(join(skills, name), { recursive: true });
      await writeFile(join(skills, name, 'SKILL.md'), 'Use the fixture.');
    }
    await symlink('/etc/passwd', join(dir, 'outside'));
    await assert.rejects(captureReview(dir, skills, role), /Only regular files/);
    await rm(join(dir, 'outside'));
    const job = await submit(base, { profile: 'review', brief: 'Assess', snapshotDir: dir, reviewOptions: [skills, role] });
    await writeFile(join(dir, 'changes.patch'), 'modified after submission');
    const models = createModels();
    const faux = fauxProvider();
    models.setProvider(faux.provider);
    faux.setResponses([
      fauxAssistantMessage([
        fauxToolCall('read_snapshot', { path: '/etc/passwd', start: 1, count: 1 }, { id: 'outside' }),
        fauxToolCall('read_snapshot', { path: 'snapshot/changes.patch', start: 1, count: 1 }, { id: 'patch' }),
      ], { stopReason: 'toolUse' }),
      (ctx) => {
        const outside = ctx.messages.find((m) => m.role === 'toolResult' && m.toolCallId === 'outside');
        const patch = ctx.messages.find((m) => m.role === 'toolResult' && m.toolCallId === 'patch');
        assert.equal(outside?.isError, true);
        assert.equal(patch?.content[0]?.text, '1: test diff');
        return fauxAssistantMessage('Confirmed confinement and frozen content.');
      },
    ]);
    working = work(base, { models, model, signal: stop.signal, pollMs: 50 });
    const status = await until(async () => {
      const current = await readStatus(jobDir(base, job.id)); return ['done', 'failed'].includes(current.state) && current;
    });
    assert.equal(status.result, 'Confirmed confinement and frozen content.');
    assert.equal(status.snapshot, job.snapshot);
  } finally {
    stop.abort();
    await working;
    await rm(base, { recursive: true, force: true });
  }
});