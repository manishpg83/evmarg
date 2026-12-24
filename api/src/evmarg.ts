// Entry point 2: the evmarg command. Commands belong in cli/ and import/.
import { Command, CommanderError } from 'commander';
import { addCommands } from './cli/index.ts';
import { CommandError, exitCode } from './command.ts';
import { loadEnv, SettingError } from './env.ts';
import { addImportCommand } from './import/index.ts';

function codeFor(error: unknown): number {
  if (error instanceof CommanderError) {
    // Commander has already printed its message. Help is not a mistake.
    return error.exitCode === 0 ? exitCode.done : exitCode.badInput;
  }
  if (error instanceof CommandError) {
    console.error(error.message);
    return error.code;
  }
  console.error(error instanceof SettingError ? error.message : error);
  return exitCode.systemFailure;
}

const program = new Command('evmarg')
  .description('Maintainer commands for EVMarg')
  .exitOverride()
  .showHelpAfterError();
addImportCommand(program);
addCommands(program);

try {
  loadEnv();
  await program.parseAsync();
} catch (error) {
  process.exitCode = codeFor(error);
}
