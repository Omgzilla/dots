import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

// Keep runtime data in the same private location as the pre-npm install.
export const queue = join(homedir(), '.pi/agent/durable/jobs');
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const terminal = new Set(['done', 'failed', 'cancelled']);
const secretName = /^(?:\.env(?:\.|$)|\.git$|\.ssh$|\.aws$|\.kube$|\.gnupg$|\.npmrc$|auth\.json$|mcp-auth\.json$|id_(?:rsa|ed25519)|.*\.(?:pem|key|p12|pfx)$)/i;
const skipped = new Set(['.git', 'node_modules', '.venv', '__pycache__']);
const decoder = new TextDecoder('utf-8', { fatal: true });

export function jobDir(base, id) {
  if (!idPattern.test(id)) throw new Error('Invalid job ID.');
  return join(base, id);
}

export async function writeJson(path, value) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

export async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (err) { if (err.code === 'ENOENT' && arguments.length > 1) return fallback; throw err; }
}

export const readStatus = (dir) => readJson(join(dir, 'status.json'), { state: 'queued' });
export const writeStatus = (dir, data) => writeJson(join(dir, 'status.json'), { ...data, updatedAt: new Date().toISOString() });
export const isTerminal = (state) => terminal.has(state);
export async function isCancelled(dir) {
  try { await access(join(dir, 'cancel')); return true; }
  catch (err) { if (err.code === 'ENOENT') return false; throw err; }
}

export async function cancel(base, id) {
  const dir = jobDir(base, id);
  await readJson(join(dir, 'request.json'));
  const { state } = await readStatus(dir);
  if (isTerminal(state)) return state;
  await writeFile(join(dir, 'cancel'), '', { mode: 0o600 });
  return 'cancellation requested';
}

export async function listJobs(base) {
  await mkdir(base, { recursive: true, mode: 0o700 });
  const jobs = [];
  for (const id of await readdir(base)) {
    if (!idPattern.test(id)) continue;
    const dir = jobDir(base, id);
    const request = await readJson(join(dir, 'request.json'), null);
    if (request && (!request.caseId || await readJson(caseFile(base, request.caseId), null))) {
      const { state } = await readStatus(dir);
      jobs.push({ id, state, createdAt: request.createdAt, profile: request.profile, snapshot: request.snapshot,
        caseId: request.caseId, lane: request.lane });
    }
  }
  return jobs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function caseFile(base, id) {
  if (!idPattern.test(id)) throw new Error('Invalid case ID.');
  return join(base, `case-${id}.json`);
}

export const readCase = (base, id) => readJson(caseFile(base, id));

export async function caseStatus(base, id) {
  const detail = await readCase(base, id);
  const jobs = await Promise.all(detail.jobs.map(async (job) => ({ ...job, ...await readStatus(jobDir(base, job.id)) })));
  return { ...detail, jobs };
}

function updateHash(files) {
  return `sha256:${createHash('sha256').update(JSON.stringify(files)).digest('hex')}`;
}

async function collect(root, prefix, budget, markdownOnly = false) {
  const files = [];
  async function visit(dir) {
    const children = await readdir(dir, { withFileTypes: true });
    children.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1);
    for (const child of children) {
      if (++budget.entries > 1500) throw new Error('Snapshot has too many directory entries.');
      if (skipped.has(child.name)) continue;
      if (secretName.test(child.name)) throw new Error(`Remove possible credentials before submitting: ${child.name}`);
      const path = join(dir, child.name);
      if (child.isDirectory()) { await visit(path); continue; }
      if (markdownOnly && !child.name.endsWith('.md')) continue;
      if (!child.isFile()) throw new Error(`Only regular files are supported: ${relative(root, path)}`);
      files.push({ path: `${prefix}/${relative(root, path).split(sep).join('/')}`, text: await readText(path, budget) });
    }
  }
  await visit(root);
  return files;
}

async function readText(path, budget) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await handle.stat();
    const max = 256 * 1024;
    if (!before.isFile() || before.size > max || budget.bytes + before.size > 2 * 1024 * 1024) {
      throw new Error(`Snapshot text exceeds size limits: ${path}`);
    }
    const buffer = Buffer.alloc(before.size + 1);
    const { bytesRead } = await handle.read(buffer, { offset: 0, length: buffer.length });
    const after = await handle.stat();
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || before.size !== bytesRead) {
      throw new Error(`Snapshot changed while being captured: ${path}`);
    }
    const text = decoder.decode(buffer.subarray(0, bytesRead));
    if (text.includes('\0')) throw new Error(`Binary file in snapshot: ${path}`);
    budget.bytes += bytesRead;
    return text;
  } finally { await handle.close(); }
}

export async function captureReview(snapshotDir, skillRoot = join(homedir(), '.agents/skills'),
  rolePath = join(homedir(), '.pi/agent/skills/pi-charm-workflow/agents/reviewer.md')) {
  if (!(await lstat(snapshotDir)).isDirectory()) throw new Error('Provide a real directory, not a symlink.');
  const budget = { bytes: 0, entries: 0 };
  const files = await collect(await realpath(snapshotDir), 'snapshot', budget);
  const patch = files.find((f) => f.path === 'snapshot/changes.patch');
  if (!patch?.text.trim()) throw new Error('The review directory must contain a non-empty changes.patch.');
  const snapshot = updateHash(files);
  const role = await readText(await realpath(rolePath), budget);
  const references = [];
  for (const name of ['dwellir', 'dwellir-charm-development']) {
    const skill = await collect(await realpath(join(skillRoot, name)), `skills/${name}`, budget, true);
    if (!skill.some((f) => f.path === `skills/${name}/SKILL.md`)) throw new Error(`Missing ${name}/SKILL.md.`);
    references.push(...skill);
  }
  return { snapshot, guidance: updateHash([{ role }, ...references]), files: [...files, ...references], role };
}

export async function submit(base, { profile, brief, snapshotDir, cwd = process.cwd(), reviewOptions }) {
  brief = brief?.trim();
  if (!brief || brief.length > 12_000) throw new Error('Provide a brief between 1 and 12,000 characters.');
  if (!['text', 'review'].includes(profile)) throw new Error('Unknown job profile.');
  const { files, role, snapshot, guidance } = profile === 'review'
    ? await captureReview(resolve(cwd, snapshotDir), ...(reviewOptions ?? [])) : {};
  const id = randomUUID();
  const dir = jobDir(base, id);
  await mkdir(base, { recursive: true, mode: 0o700 });
  await mkdir(dir, { mode: 0o700 });
  if (files) await writeJson(join(dir, 'bundle.json'), { files, role });
  await writeJson(join(dir, 'request.json'), { id, profile, brief, createdAt: new Date().toISOString(), snapshot, guidance });
  return { id, profile, snapshot };
}

const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
function utcTime(value) {
  if (!utc.test(value ?? '')) throw new Error('Use UTC timestamps like 2026-12-02T10:00:00Z.');
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value.replace(/Z$/, '.000Z')) {
    throw new Error('Invalid UTC timestamp.');
  }
  return time;
}

export function validateCaseScope({ target, from, to, question }) {
  if (!target?.trim() || target.length > 300 || !question?.trim() || question.length > 4000) {
    throw new Error('Provide a bounded target and question.');
  }
  if (utcTime(from) >= utcTime(to)) throw new Error('Start must be before end.');
}

export async function submitCase(base, { evidenceDir, target, from, to, question, cwd = process.cwd(),
  skillDir = join(homedir(), '.agents/skills/dwellir-investigation') }) {
  validateCaseScope({ target, from, to, question });
  const root = resolve(cwd, evidenceDir);
  if (!(await lstat(root)).isDirectory()) throw new Error('Provide a real evidence directory, not a symlink.');
  const budget = { entries: 0, bytes: 0 };
  const evidence = await collect(await realpath(root), 'evidence', budget);
  if (evidence.some(({ path }) => !/^evidence\/(rpc|signals|shared)\//.test(path))) {
    throw new Error('Place all evidence under rpc/, signals/, or shared/.');
  }
  const refsByLane = {
    rpc: ['endpoint-discovery.md', 'routing-ownership.md', 'architecture.md'],
    signals: ['reporting.md', 'data-sources.md', 'node-debugging.md', 'architecture.md'],
  };
  const skillRoot = await realpath(skillDir);
  const skill = { path: 'skill/SKILL.md', text: await readText(join(skillRoot, 'SKILL.md'), budget) };
  const caseId = randomUUID();
  const snapshot = updateHash(evidence);
  const createdAt = new Date().toISOString();
  const staged = [];
  for (const [lane, names] of Object.entries(refsByLane)) {
    const inputs = evidence.filter(({ path }) => path.startsWith(`evidence/${lane}/`));
    if (!inputs.length) throw new Error(`Missing evidence files under ${lane}/.`);
    const refs = [skill];
    for (const name of names) {
      refs.push({ path: `skill/references/${name}`, text: await readText(join(skillRoot, 'references', name), budget) });
    }
    const id = randomUUID();
    staged.push({ id, lane, refs, files: [...inputs, ...evidence.filter(({ path }) => path.startsWith('evidence/shared/'))] });
  }
  await mkdir(base, { recursive: true, mode: 0o700 });
  for (const { id, lane, refs, files } of staged) {
    const dir = jobDir(base, id);
    await mkdir(dir, { mode: 0o700 });
    await writeJson(join(dir, 'bundle.json'), { files: [...files, ...refs] });
    await writeJson(join(dir, 'request.json'), { id, caseId, lane, snapshot, createdAt, profile: 'investigate', target,
      from, to, question, guidance: updateHash(refs) });
  }
  // Publishing the case is the commit marker: neither lane is visible until both are staged.
  const detail = { id: caseId, target, from, to, snapshot, jobs: staged.map(({ id, lane }) => ({ id, lane })) };
  await writeJson(caseFile(base, caseId), detail);
  return detail;
}