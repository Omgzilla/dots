#!/usr/bin/env node
import { join } from 'node:path';
import { cancel, caseStatus, jobDir, listJobs, queue, readJson, readStatus, submit, submitCase, validateCaseScope } from './queue.mjs';

const [command, ...args] = process.argv.slice(2);
try {
  let response;
  if (command === 'validate-case' && args.length === 4) {
    const [target, from, to, question] = args;
    validateCaseScope({ target, from, to, question });
    response = { valid: true };
  } else if (command === 'submit' && args[0] === 'text' && args.length === 2) {
    response = await submit(queue, { profile: 'text', brief: args[1] });
  } else if (command === 'submit' && args[0] === 'review' && args.length === 3) {
    response = await submit(queue, { profile: 'review', snapshotDir: args[1], brief: args[2] });
  } else if (command === 'submit' && args[0] === 'investigate' && args.length === 6) {
    const [, evidenceDir, target, from, to, question] = args;
    response = await submitCase(queue, { evidenceDir, target, from, to, question });
  } else if (command === 'case' && args.length === 1) {
    response = await caseStatus(queue, args[0]);
  } else if (command === 'list' && !args.length) {
    response = (await listJobs(queue)).reverse().slice(0, 25);
  } else if (['get', 'cancel'].includes(command) && args.length === 1) {
    const [id] = args;
    if (command === 'cancel') response = { id, state: await cancel(queue, id) };
    else {
      const dir = jobDir(queue, id);
      const { profile, snapshot, lane, caseId } = await readJson(join(dir, 'request.json'));
      response = { id, profile, snapshot, lane, caseId, ...await readStatus(dir) };
    }
  } else {
    throw new Error('Usage: pi-durable-jobs validate-case TARGET FROM_UTC TO_UTC QUESTION | submit text BRIEF | submit review DIRECTORY BRIEF | submit investigate DIRECTORY TARGET FROM_UTC TO_UTC QUESTION | list | get ID | cancel ID | case CASE_ID');
  }
  console.log(JSON.stringify(response));
} catch (error) {
  console.error(error.code === 'ENOENT' ? 'Job or required review input not found.' : error.message);
  process.exitCode = 1;
}