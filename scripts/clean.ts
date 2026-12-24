// Deletes one build folder. Only folders named here can be deleted.
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

const allowed = ['api/dist', 'release'];
const target = process.argv[2] ?? '';
if (!allowed.includes(target)) {
  console.error(`clean: "${target}" is not one of ${allowed.join(', ')}`);
  process.exit(1);
}
rmSync(resolve(import.meta.dirname, '..', target), { recursive: true, force: true });
