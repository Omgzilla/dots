import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { getAgentDir, type ExtensionAPI } from '@earendil-works/pi-coding-agent';

export default function upgrade(pi: ExtensionAPI) {
  let busy = false;
  pi.registerCommand('upgrade', {
    description: 'Update Pi, managed extension packages, and local Pi Durable',
    handler: async (args, ctx) => {
      if (!ctx.hasUI) return;
      if (args.trim() || busy || !ctx.isIdle()) {
        ctx.ui.notify(args.trim() ? 'Usage: /upgrade' : 'Wait until Pi is idle before upgrading.', 'warning');
        return;
      }
      busy = true;
      const agent = getAgentDir();
      const cwd = ctx.cwd;
      const trust = ctx.isProjectTrusted() ? '--approve' : '--no-approve';
      const managedRoot = process.env.PI_MANAGED_INSTALL_ROOT;
      const launcher = managedRoot ? resolve(managedRoot, '../bin/pi') : 'pi';
      const durable = join(agent, 'durable');
      const run = async (label: string, command: string, argv: string[], dir = cwd) => {
        const result = await pi.exec(command, argv, { cwd: dir, timeout: 15 * 60_000, maxBuffer: 1024 * 1024 });
        if (result.code !== 0 || result.killed) {
          const detail = (result.stderr.trim() || result.stdout.trim()).slice(-1800);
          throw new Error(`${label}: ${result.killed ? 'interrupted' : `exit ${result.code}`}${detail ? `\n${detail}` : ''}`);
        }
        return result;
      };
      let piAttempted = false;
      try {
        let hasDurable = false;
        try {
          await access(join(durable, 'package.json'));
          hasDurable = agent === join(homedir(), '.pi/agent');
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        if (!await ctx.ui.confirm('Upgrade Pi?', [
          `Update Pi and ${trust === '--approve' ? 'global and current trusted project' : 'global'} managed extension packages.`,
          ...(hasDurable ? ['If the Durable version changes, test it first and briefly stop and restart its background worker if running. Close any pi-durable CLI sessions first.'] : []),
          'Local extension files and pinned package sources are not advanced. Pi will not restart automatically.',
        ].join('\n'))) return;

        ctx.ui.setStatus('upgrade', 'Updating Pi and extension packages…');
        piAttempted = true;
        const update = await run('Pi and package update', launcher, ['update', '--all', trust]);
        const { stdout } = await run('Pi version check', launcher, ['--version']);
        const version = stdout.trim();
        const report = [update.stdout.trim(), update.stderr.trim(), `Pi on disk: ${version}.`].filter(Boolean);
        if (hasDurable) {
          ctx.ui.setStatus('upgrade', 'Checking local Pi Durable…');
          const result = await run('Durable update', 'flock', [
            '--exclusive', '--nonblock', '--conflict-exit-code', '75', '--no-fork',
            join(durable, 'upgrade.lock'), process.execPath, join(agent, 'extensions/upgrade/durable.mjs'), version,
          ], durable).catch((error: Error) => {
            if (error.message === 'Durable update: exit 75') {
              throw new Error('Durable is busy (a CLI session or another upgrade holds the lock). Close pi-durable and retry.');
            }
            throw error;
          });
          report.push(result.stdout.trim());
        } else {
          report.push('No supported local Pi Durable install found.');
        }
        report.push('Restart Pi to load the updated runtime and packages. Use pi -c to continue this session.');
        ctx.ui.notify(report.join('\n'), update.stderr.trim() ? 'warning' : 'info');
      } catch (error) {
        ctx.ui.notify(`${(error as Error).message}${piAttempted ? '\nPi or its packages may already have changed on disk.' : ''}`, 'error');
      } finally {
        busy = false;
        ctx.ui.setStatus('upgrade', undefined);
      }
    },
  });
}
