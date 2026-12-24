// Fails when a text file in the repository, or a new one about to be added, has Windows line endings.
import { execFileSync } from 'node:child_process';

// The working copies of these may differ, because they belong to the agency set-up.
const notOurs = /^(\.agency\/|\.claude\/|AGENCY-README\.md$|\.gitattributes$)/;

const lines = execFileSync(
  'git',
  ['ls-files', '--eol', '--cached', '--others', '--exclude-standard', '-z'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
).split('\0');

const bad = lines.flatMap((line) => {
  const [info = '', path = ''] = line.split('\t');
  const committed = /\bi\/(crlf|mixed)\b/.test(info);
  const onDisk = /\bw\/(crlf|mixed)\b/.test(info) && !notOurs.test(path);
  return committed || onDisk ? [path] : [];
});

if (bad.length > 0) {
  console.error(`These files need LF line endings:\n${bad.map((path) => `  ${path}`).join('\n')}`);
  process.exit(1);
}
console.log('Line endings: all LF.');
