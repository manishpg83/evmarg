import type { Command } from 'commander';
import { addAreaCommand } from './area.ts';
import { addGeoCommand } from './geo.ts';
import { addLaunchCheckCommand } from './launch.ts';
import { addNetworkCommand } from './network.ts';
import { addPlacesCommand } from './place.ts';
import { addSettingCommand } from './setting.ts';
import { addLeadsCommand, addSourceCommand } from './source.ts';
import { addStaffCommand } from './staff.ts';
import { addRecheckCommand, addStationCommand } from './station.ts';
import { addTotalsCommand } from './totals.ts';

/** Every evmarg command except import (architecture, section 6). */
export function addCommands(program: Command): void {
  addStationCommand(program);
  addRecheckCommand(program);
  addAreaCommand(program);
  addGeoCommand(program);
  addNetworkCommand(program);
  addSourceCommand(program);
  addLeadsCommand(program);
  addPlacesCommand(program);
  addSettingCommand(program);
  addTotalsCommand(program);
  addStaffCommand(program);
  addLaunchCheckCommand(program);
}
