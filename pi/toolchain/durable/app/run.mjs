import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { AssistantEntry, createRegistry, defineExtension, Harness, section } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { createReadTool } from '@earendil-works/pi-durable/tools';

export async function run({ db, cwd, models, model, prompt, resumeId }) {
  const registry = createRegistry();
  registry.install(defineExtension({
    name: 'local-read-only',
    tools: [createReadTool()],
    sections: [
      section('preamble', () => 'You are a read-only coding assistant. Do not modify files.', { tag: false }),
      section('cwd', ({ env }) => env?.cwd),
    ],
  }));
  const harness = await Harness.open(await openNodeSqliteStorage(db), {
    models, registry,
    env: ({ cwd: dir }) => new NodeExecutionEnv({ cwd: dir ?? cwd }),
    onReport: ({ kind, reason }) => console.error(`pi-durable: ${kind}${reason ? ` (${reason})` : ''}`),
  }, context);

  let signal;
  let closing;
  const close = () => closing ??= harness.close(context);
  const stop = (received) => {
    signal = received;
    console.error('pi-durable: stopping; use --resume to pick up pending work.');
    void close().catch(() => {});
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const root = await harness.root(context, { agent: { cwd, model, maxTurns: 20 } });
    const agent = await root.agent(context);
    if (agent.cwd !== cwd) throw new Error(`This session belongs to ${agent.cwd}; run it from there.`);

    const { submissions } = await harness.inspect(context);
    const pending = submissions.find((item) => item.conversationId === root.id && item.type === 'input');
    let submission;
    if (prompt === undefined) {
      const id = resumeId ?? pending?.id;
      if (!id) {
        console.error('No pending input. Pass its submission ID to --resume to retrieve a settled answer.');
        return;
      }
      submission = await harness.submission(id, context);
      if (!submission || (await submission.status(context)).conversationId !== root.id) {
        throw new Error(`No such submission in this session: ${id}`);
      }
    } else {
      if (pending) throw new Error(`Submission ${pending.id} is pending; use --resume before sending a new prompt.`);
      submission = await root.submit({ type: 'input', content: prompt, whenBusy: 'reject' }, context);
    }

    console.error(`Submission: ${submission.id}`);
    harness.resume();
    const settled = await submission.wait(context);
    if (settled.status !== 'done' || settled.type !== 'input') {
      const detail = typeof settled.detail === 'string' ? `: ${settled.detail}` : '';
      throw new Error(`${settled.reason ?? 'No answer'}${detail}`);
    }
    const entry = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
    const answer = entry?.model?.[0];
    if (!answer || answer.role !== 'assistant') throw new Error('Stored assistant answer not found.');
    console.log(answer.content.filter((part) => part.type === 'text').map((part) => part.text).join(''));
  } catch (error) {
    if (!signal) throw error;
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await close();
  }
}
