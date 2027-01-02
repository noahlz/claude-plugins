// Usage: run-tests.js [--coverage] [<test file> ...]
//
// Exits with a code other than 0 unless every test ran and passed.

import { globSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = join(dirname(__dirname), 'dist');

// Get test files from command line args or default to all tests
const args = process.argv.slice(2).filter(arg => arg !== '--coverage');
const withCoverage = process.argv.includes('--coverage');
const isSingleTestMode = args.length > 0;

const isSilent = process.env.npm_config_loglevel === 'silent' || process.env.npm_config_silent === 'true';

// Use different result files for single vs all tests
const tapLogFile = join(distDir, isSingleTestMode ? 'test-single-results.tap' : 'test-results.tap');

mkdirSync(distDir, { recursive: true });

const testFiles = isSingleTestMode
  ? args
  : globSync('**/*.test.js', { cwd: __dirname }).map(file => join(__dirname, file));

// Git sets GIT_DIR and others for hooks, which would make the tests change the real repository. The user's own git
// config can also break them, e.g. with signed commits or hooks.
const testEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  FORCE_COLOR: '1'
};

const result = spawnSync(
  'node',
  [
    '--test',
    ...(withCoverage ? ['--experimental-test-coverage'] : []),
    '--test-reporter=spec',
    '--test-reporter=tap',
    '--test-reporter-destination=stdout',
    `--test-reporter-destination=${tapLogFile}`,
    ...testFiles
  ],
  {
    stdio: ['inherit', 'pipe', 'pipe'],
    cwd: dirname(__dirname),
    encoding: 'utf-8',
    // Beyond the default of 1 MB, the test run would be killed
    maxBuffer: Infinity,
    env: testEnv
  }
);

// The status is null if the test run was killed or didn't start, and process.exit(null) would report success
const exitCode = result.status ?? 1;
if (result.status === null) {
  console.error(`The test run did not finish: ${result.error?.message ?? `killed by ${result.signal}`}`);
}

const lines = ((result.stdout || '') + (result.stderr || '')).split('\n');
const stripAnsi = (str) => str.replace(/\x1b\[[0-9;]*m/g, '');
const summaryStart = lines.findIndex(line => stripAnsi(line).trim().startsWith('ℹ tests'));

if (summaryStart === -1) {
  if (!isSilent) console.log(lines.join('\n'));
  process.exit(exitCode);
}

if (!isSilent) {
  let summaryEnd = summaryStart;
  while (summaryEnd + 1 < lines.length && stripAnsi(lines[summaryEnd + 1]).trim().startsWith('ℹ')) {
    summaryEnd++;
  }

  const reordered = [
    ...lines.slice(0, summaryStart),
    ...lines.slice(summaryEnd + 1),
    '',
    '======== TEST RESULTS ========',
    '',
    ...lines.slice(summaryStart, summaryEnd + 1)
  ];

  console.log(reordered.join('\n'));
}

process.exit(exitCode);
