import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getAgentDir, ModelRuntime } from '@earendil-works/pi-coding-agent';
import { queue } from './queue.mjs';
import { work } from './worker-runtime.mjs';

const shutdown = new AbortController();
const stop = () => shutdown.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
let models;
try {
  const { defaultProvider: provider, defaultModel: modelId } = JSON.parse(await readFile(join(getAgentDir(), 'settings.json'), 'utf8'));
  models = await ModelRuntime.create();
  if (!models.getModel(provider, modelId)) throw new Error('Configured Pi model is unavailable.');
  await work(queue, { models, model: { provider, modelId }, signal: shutdown.signal, slots: 2 });
} catch (error) {
  if (!shutdown.signal.aborted) {
    console.error(`pi-durable worker stopped (${error.name}).`);
    process.exitCode = 1;
  }
} finally {
  await models?.settleCredentialWrites();
}