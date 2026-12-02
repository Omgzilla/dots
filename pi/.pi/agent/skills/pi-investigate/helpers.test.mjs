import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { coordinate } from './helpers.mjs';

const scope = { target: 'fixture-chain', from: '2026-12-02T10:00:00Z', to: '2026-12-02T10:15:00Z', question: 'Private test brief; do not copy it.' };
const jobs = [{ id: 'one', lane: 'rpc' }, { id: 'two', lane: 'signals' }];
const detail = { id: 'case-id', snapshot: 'fixture-snapshot', jobs };
const summarize = (stage, lane, text = 'Aggregate fixture evidence with anonymized labels.') => writeFile(join(stage, lane, 'summary.md'), text);
const defaults = { scope, validate: () => {}, onLive: () => {}, onQueued: () => {} };

test('collects once, queues only approved summaries, and returns both results', async () => {
  let collected = 0;
  let staged;
  let approved;
  const events = [];
  const result = await coordinate({ ...defaults,
    collect: async ({ stage, brief }) => {
      collected++;
      staged = stage;
      assert.match(brief, /Private test brief/);
      await summarize(stage, 'rpc', 'RPC fixture facts.');
      await summarize(stage, 'signals', 'Aggregate fixture facts.');
      return 'live report';
    },
    onLive: (report) => events.push(report),
    onQueued: (job) => events.push(job.id),
    queueCase: async (request) => {
      approved = request.evidenceDir;
      assert.notEqual(staged, approved);
      assert.doesNotMatch(request.question, /Private test brief/);
      assert.equal(await readFile(join(approved, 'rpc/summary.md'), 'utf8'), 'RPC fixture facts.');
      return detail;
    },
    readCase: async (id) => ({ ...detail, id, jobs: jobs.map((job) => ({ ...job, state: 'done', result: `${job.lane} report` })) }),
  });
  assert.equal(collected, 1);
  assert.deepEqual(events, ['live report', 'case-id']);
  assert.deepEqual(result.detail.jobs.map(({ result }) => result), ['rpc report', 'signals report']);
  for (const dir of [staged, approved]) await assert.rejects(stat(dir), { code: 'ENOENT' });
});

test('missing or suspicious summary preserves the live report without queuing anything', async () => {
  for (const bad of [null, 'Authorization: Bearer synthetic-secret']) {
    let live;
    const result = await coordinate({ ...defaults,
      collect: async ({ stage }) => {
        await summarize(stage, 'rpc');
        if (bad) await summarize(stage, 'signals', bad);
        return 'existing live report';
      },
      onLive: (report) => { live = report; },
      queueCase: () => assert.fail('must not queue'),
    });
    assert.equal(live, 'existing live report');
    assert.match(result.note, /missing|disclosure check/);
  }
});

test('pending helpers return their case ID without collecting again', async () => {
  let collected = 0;
  const result = await coordinate({ ...defaults, timeoutMs: 0,
    collect: async ({ stage }) => { collected++; await summarize(stage, 'rpc'); await summarize(stage, 'signals'); return 'report'; },
    queueCase: async () => detail,
    readCase: async () => ({ ...detail, jobs: jobs.map((job) => ({ ...job, state: 'running' })) }),
  });
  assert.equal(collected, 1);
  assert.equal(result.detail.id, detail.id);
  assert.match(result.note, /pending/);
});

test('async backend validation rejects invalid scope before collecting', async () => {
  await assert.rejects(coordinate({ ...defaults,
    validate: async () => { throw new Error('test invalid scope'); },
    collect: () => assert.fail('must not collect'),
    queueCase: () => assert.fail('must not queue'),
  }), /test invalid scope/);
});

test('a live collector failure does not submit a case', async () => {
  let staged;
  await assert.rejects(coordinate({ ...defaults,
    collect: ({ stage }) => { staged = stage; throw new Error('test startup failure'); },
    queueCase: () => assert.fail('must not queue'),
  }), /test startup failure/);
  await assert.rejects(stat(staged), { code: 'ENOENT' });
});
