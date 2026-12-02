import { execFile } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const lanes = ['rpc', 'signals'];
const publicLabel = /^[a-z0-9][a-z0-9 ._-]{0,159}$/i;
const suspect = /(?:https?:\/\/|\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b|\b(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)\b|\b(?:authorization\s*:|bearer\s+\S+|(?:api[ _-]?key|token|password|secret|customer[ _-]?id|account[ _-]?id|request[ _-]?id)\s*[:=]\s*\S+)|-----BEGIN [^-]+-----)/i;
const maxSummary = 24 * 1024;
const usage = 'Usage: bash launch.sh --helpers TARGET START_UTC END_UTC "investigation brief"';

async function checkStage(dir) {
  const names = (await readdir(dir)).sort();
  if (names.join(',') !== 'rpc,signals') throw new Error('Unexpected collector output paths.');
  const summaries = new Map();
  for (const lane of lanes) {
    const folder = join(dir, lane);
    if (!(await lstat(folder)).isDirectory()) throw new Error('A summary directory was replaced.');
    const files = await readdir(folder);
    if (files.length !== 1 || files[0] !== 'summary.md') throw new Error('Safe summaries were missing or extra files were present.');
    const file = await open(join(folder, 'summary.md'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || !stat.size || stat.size > maxSummary) throw new Error('Invalid summary size or file type.');
      const bytes = Buffer.alloc(maxSummary + 1);
      const { bytesRead } = await file.read(bytes);
      if (bytesRead !== stat.size) throw new Error('A summary changed while being checked.');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytesRead));
      if (!text.trim() || text.includes('\0') || suspect.test(text)) throw new Error('A summary failed the disclosure check.');
      summaries.set(lane, text);
    } finally { await file.close(); }
  }
  return summaries;
}

export async function coordinate({ scope, collect, queueCase, readCase, validate, onLive, onQueued = () => {},
  timeoutMs = 90_000, pollMs = 1000, signal }) {
  const { target, from, to, question } = scope;
  if (!publicLabel.test(target ?? '') || suspect.test(target)) throw new Error('Helpers require a non-sensitive target label, not a URL, key, or customer identifier.');
  await validate(scope);
  signal?.throwIfAborted();
  const stage = await mkdtemp(join(tmpdir(), 'pi-investigate-stage-'));
  let approved;
  try {
    for (const lane of lanes) await mkdir(join(stage, lane), { mode: 0o700 });
    const brief = `Target: ${target}\nUTC window: ${from} to ${to}\nQuestion and approved scope: ${question}`;
    onLive(await collect({ brief, stage, signal }));
    signal?.throwIfAborted();
    let summaries;
    try { summaries = await checkStage(stage); }
    catch (error) {
      const safe = ['Unexpected collector output paths.', 'A summary directory was replaced.',
        'Safe summaries were missing or extra files were present.', 'Invalid summary size or file type.',
        'A summary changed while being checked.', 'A summary failed the disclosure check.'];
      return { note: safe.includes(error.message) ? error.message : 'Summary validation failed.' };
    }
    // Queue only the exact validated bytes, not the collector-controlled paths.
    approved = await mkdtemp(join(tmpdir(), 'pi-investigate-approved-'));
    for (const [lane, text] of summaries) {
      await mkdir(join(approved, lane), { mode: 0o700 });
      await writeFile(join(approved, lane, 'summary.md'), text, { mode: 0o600, flag: 'wx' });
    }
    signal?.throwIfAborted();
    let detail;
    try {
      detail = await queueCase({ target, from, to, evidenceDir: approved,
        question: 'Corroborate the reported behavior from the supplied aggregate observations. Identify limits and plausible explanations supported by this evidence.' });
    } catch { return { note: 'The durable queue did not accept the case.' }; }
    onQueued(detail);
    const deadline = Date.now() + timeoutMs;
    let latest = detail;
    do {
      try { latest = await readCase(detail.id); }
      catch { return { detail: latest, note: 'Unable to read helper status; check the case ID later.' }; }
      if (latest.jobs.every(({ state }) => ['done', 'failed', 'cancelled'].includes(state))) return { detail: latest };
      if (Date.now() >= deadline) break;
      await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())), null, { signal });
    } while (true);
    return { detail: latest, note: 'Helpers still pending; retrieve the case later.' };
  } finally {
    await rm(stage, { recursive: true, force: true });
    if (approved) await rm(approved, { recursive: true, force: true });
  }
}

async function main(args) {
  if (args.length !== 4) throw new Error(usage);
  const [target, from, to, question] = args;
  const launch = fileURLToPath(new URL('./launch.sh', import.meta.url));
  const exec = promisify(execFile);
  const npmBin = join(homedir(), '.pi/agent/npm-bin/pi-durable-jobs');
  const jobs = async (...argv) => JSON.parse((await exec(process.execPath, [npmBin, ...argv], {
    timeout: 15_000, maxBuffer: 512 * 1024,
  })).stdout);
  let backend;
  if (existsSync(npmBin)) {
    backend = {
      validate: ({ target, from, to, question }) => jobs('validate-case', target, from, to, question)
        .catch(() => { throw new Error('Durable helpers rejected the case scope; check the target, UTC window, and brief.'); }),
      queueCase: ({ evidenceDir, target, from, to, question }) => jobs('submit', 'investigate', evidenceDir, target, from, to, question),
      readCase: (id) => jobs('case', id),
    };
  } else {
    const queuePath = join(homedir(), '.pi/agent/durable/queue.mjs');
    const legacy = await import(pathToFileURL(queuePath).href).catch(() => {
      throw new Error('Durable helpers are not installed; use the standard pi-investigate launcher.');
    });
    backend = {
      validate: legacy.validateCaseScope,
      queueCase: (scope) => legacy.submitCase(legacy.queue, scope),
      readCase: (id) => legacy.caseStatus(legacy.queue, id),
    };
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const result = await coordinate({ scope: { target, from, to, question }, signal: controller.signal,
      ...backend,
      collect: async ({ stage, brief, signal }) => {
        try {
          const { stdout } = await exec('bash', [launch, '--collect-for-helpers', stage, brief], {
            signal, timeout: 420_000, maxBuffer: 8 * 1024 * 1024,
          });
          if (!stdout.trim()) throw new Error('Live investigator returned an empty report.');
          return stdout;
        } catch (error) {
          const known = typeof error.stderr === 'string' && error.stderr.split('\n').find((line) =>
            /^Investigator cannot read \/|^Could not load the Dwellir investigation environment\.$/.test(line));
          throw new Error(known || (error.killed ? 'Live investigator stopped or timed out.' : 'Live investigator failed; no helper case was queued.'));
        }
      },
      onLive: (report) => console.log(`## Live investigator report\n${report.trim()}`),
      onQueued: (detail) => console.log(`\nDurable helper case: ${detail.id}\nEvidence snapshot: ${detail.snapshot}`),
    });
    if (result.note) console.log(`\nHelper status: ${result.note}`);
    for (const job of result.detail?.jobs ?? []) {
      console.log(`\n## Helper ${job.lane} (${job.state ?? 'queued'}) [${job.id}]`);
      if (job.result) console.log(job.result);
    }
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { await main(process.argv.slice(2)); }
  catch (error) { console.error(`pi-investigate: ${error.message}`); process.exitCode = 1; }
}
