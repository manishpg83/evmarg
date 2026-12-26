// The file that a command reads from its input.
import { BadInput } from '../import/text.ts';

/** A detailed coastline is much longer than a station list. */
const maxBytes = 20 * 1024 * 1024;

export async function readText(example: string): Promise<string> {
  if (process.stdin.isTTY) {
    throw new BadInput(`Give the file to the command by adding: < ${example}`);
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of process.stdin as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > maxBytes) throw new BadInput('The file is larger than 20 MB.');
    parts.push(part);
  }
  if (size === 0) throw new BadInput('The file is empty.');
  try {
    // It also drops a byte order mark at the start.
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts));
  } catch {
    throw new BadInput('The file is not UTF-8 text, so letters could be lost.');
  }
}

/** Refuses the whole file, and says what is wrong with the first of its mistakes. */
export function refuseFile(problems: string[]): void {
  if (problems.length === 0) return;
  const more = problems.length > 20 ? [`and ${problems.length - 20} more`] : [];
  throw new BadInput(
    ['Nothing was changed. The file has mistakes:', ...problems.slice(0, 20), ...more].join('\n  '),
  );
}
