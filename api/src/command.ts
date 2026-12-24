// What every evmarg command shares.
import type { Command } from 'commander';

/** Exit codes from section 6 of the architecture. */
export const exitCode = {
  done: 0,
  refused: 1,
  badInput: 2,
  notAllowed: 3,
  systemFailure: 4,
} as const;

/** Throw this to end a command with a message for the maintainer and an exit code. */
export class CommandError extends Error {
  readonly code: number;

  constructor(kind: Exclude<keyof typeof exitCode, 'done'>, message: string) {
    super(message);
    this.code = exitCode[kind];
  }
}

/** Adds a command that only says which task builds it. */
export function addNotBuiltYet(program: Command, name: string, task: string): void {
  program
    .command(name)
    .description(`Not built yet (task ${task})`)
    .argument('[arguments...]')
    .allowUnknownOption()
    .action(() => {
      throw new CommandError(
        'systemFailure',
        `NOT BUILT YET: evmarg ${name}. Task ${task} builds it. Nothing was changed.`,
      );
    });
}
