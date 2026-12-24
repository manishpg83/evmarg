import type { Command } from 'commander';
import { addNotBuiltYet } from '../command.ts';

/** Every evmarg command except import. Task T12 owns this folder and replaces the list below. */
export function addCommands(program: Command): void {
  const names = [
    'station',
    'recheck',
    'area',
    'geo',
    'network',
    'source',
    'leads',
    'places',
    'setting',
    'totals',
    'staff',
    'launch-check',
  ];
  for (const name of names) addNotBuiltYet(program, name, 'T12');
}
