import type { Command } from 'commander';
import { addNotBuiltYet } from '../command.ts';

/** Adds "evmarg import". Task T11 owns this folder and replaces the line below. */
export function addImportCommand(program: Command): void {
  addNotBuiltYet(program, 'import', 'T11');
}
