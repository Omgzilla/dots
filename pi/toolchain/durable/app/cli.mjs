import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getAgentDir, ModelRuntime } from '@earendil-works/pi-coding-agent';
import { run } from './run.mjs';

let models;
try {
  const [, , db, input, resumeId] = process.argv;
  if (input !== '--resume' && !input?.trim()) throw new Error('Provide a non-empty prompt.');
  const { defaultProvider: provider, defaultModel: modelId } = JSON.parse(
    await readFile(join(getAgentDir(), 'settings.json'), 'utf8'),
  );
  if (!provider || !modelId) throw new Error('Set a default provider and model in Pi first.');
  models = await ModelRuntime.create();
  if (!models.getModel(provider, modelId)) throw new Error(`Unknown Pi model: ${provider}/${modelId}`);
  await run({ db, cwd: process.cwd(), models, model: { provider, modelId },
    prompt: input === '--resume' ? undefined : input, resumeId });
} catch (error) {
  console.error(`pi-durable: ${error.message}`);
  process.exitCode = 1;
} finally {
  await models?.settleCredentialWrites();
}
