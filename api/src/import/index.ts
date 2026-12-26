import type { Command } from 'commander';
import { CommandError, exitCode } from '../command.ts';
import { asCommandError, checkReason, requireMaintainer, withDatabase } from './maintainer.ts';
import { readAll } from './read-csv.ts';
import { reportText, type Report } from './report.ts';
import { applyImport, checkImport, ImportRefused } from './run.ts';
import { BadInput } from './text.ts';

/** Checked first, because a refused attempt writes it to the audit log. */
function checkOptions({ source, reason }: { source: string; reason: string }): string {
  try {
    if (!/^[a-z0-9-]{1,60}$/.test(source)) throw new BadInput('That is not a source code.');
    return checkReason(reason);
  } catch (error) {
    throw asCommandError(error);
  }
}

async function readInput(): Promise<Buffer> {
  if (process.stdin.isTTY) {
    throw new BadInput('Give the file to the command by adding: < stations.csv');
  }
  return readAll(process.stdin);
}

export function print(report: Report, planCode: string | null, json: boolean | undefined): void {
  const applied = report.outcome === 'applied';
  const notShown = (): void =>
    console.error(
      'The import was applied, but its report could not be shown completely. ' +
        'The database keeps the whole report, in the table import_run. Do not apply the file again.',
    );
  process.stdout.on('error', ({ code }: NodeJS.ErrnoException) => {
    if (applied) return notShown();
    // The reader stopped early, as "| head" does. That is no mistake.
    if (code === 'EPIPE') return;
    console.error(
      `The report could not be shown completely (${code ?? 'unknown cause'}). ` +
        'Nothing was changed. Run the command again.',
    );
    // A refused import keeps its own exit code.
    process.exitCode ??= exitCode.systemFailure;
  });
  try {
    process.stdout.write(
      json ? `${JSON.stringify({ ...report, planCode })}\n` : reportText(report, planCode),
    );
  } catch (error) {
    // The data is saved, so this must not look like a failed import.
    if (!applied) throw asCommandError(error);
    notShown();
  }
}

const refused = 'Refused by a rule. Nothing was changed. The report says why.';

interface CheckOptions {
  source: string;
  json?: true;
}

/** Adds "evmarg import check" and "evmarg import apply" (architecture, section 6). */
export function addImportCommand(program: Command): void {
  const command = program
    .command('import')
    .description('Compare a downloaded station list with ours, and apply it');

  command
    .command('check')
    .description('Trial run: lists every change and changes nothing')
    .requiredOption('--source <code>', 'where the list comes from: "own" for our own list')
    .option('--json', 'print the report as JSON')
    .action(async ({ source, json }: CheckOptions) => {
      const { report, planCode } = await withDatabase(async (pool) => {
        await requireMaintainer(pool, { command: 'import check', changes: null });
        return checkImport(pool, { source, bytes: await readInput() });
      });
      print(report, planCode, json);
      if (planCode === null) throw new CommandError('refused', refused);
    });

  command
    .command('apply')
    .description('Apply the file that the trial run was made with')
    .requiredOption('--source <code>', 'the same source as in the trial run')
    .requiredOption('--plan <code>', 'the plan code at the end of the trial run')
    .requiredOption('--reason <text>', 'why, for the history. Do not name a person')
    .option('--json', 'print the report as JSON')
    .action(async (options: CheckOptions & { plan: string; reason: string }) => {
      const { source, plan: planCode, json } = options;
      const reason = checkOptions(options);
      const report = await withDatabase(async (pool) => {
        const staffId = await requireMaintainer(pool, {
          command: 'import apply',
          changes: { entity: 'import', entityId: source, reason },
        });
        const bytes = await readInput();
        try {
          return await applyImport(pool, { staffId, reason }, { source, bytes, planCode });
        } catch (error) {
          if (error instanceof ImportRefused) return error.report;
          throw error;
        }
      });
      print(report, null, json);
      if (report.outcome !== 'applied') throw new CommandError('refused', refused);
    });
}
