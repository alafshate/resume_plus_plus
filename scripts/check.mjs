// Runs the independent checks at the same time and reports each one's result.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const node = process.execPath;
const checks = {
  types: [node, ['node_modules/typescript/bin/tsc', '-b']],
  'unit tests': [node, ['--import', './tests/register.mjs', '--test', 'tests/*.test.mjs']],
};
if (process.argv.includes('--all'))
  checks['Rust tests'] = ['cargo', ['test', '--manifest-path', 'src-tauri/Cargo.toml']];

const run = ([command, args]) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn(command, args, { cwd: root });
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('error', (error) => resolve({ code: 1, output: String(error) }));
    child.on('close', (code) => resolve({ code, output }));
  });
const results = await Promise.all(
  Object.entries(checks).map(async ([name, check]) => ({ name, ...(await run(check)) })),
);
for (const { name, code, output } of results) {
  console.log(`${code ? 'FAILED' : 'passed'}  ${name}`);
  if (code) console.log(output);
}
process.exitCode = results.some((r) => r.code) ? 1 : 0;
