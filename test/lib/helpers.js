import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, tmpdir } from 'node:os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = join(dirname(__filename), '..'); // test/
const TESTS_ROOT = __dirname; // test/
const PLUGIN_ROOT = join(dirname(TESTS_ROOT), 'plugins'); // project root plugins directory

/**
 * Build a child-process environment. CLAUDE_PROJECT_DIR is dropped so a test run inside
 * Claude Code cannot resolve project paths to the real repository; tests opt back in via
 * `overrides`. An override of `undefined` removes the variable.
 * @param {Object} overrides - Variables to set or remove
 * @returns {Object} Environment for spawnSync
 */
function childEnv(overrides) {
  const env = { ...process.env, ...overrides };
  if (!('CLAUDE_PROJECT_DIR' in overrides)) delete env.CLAUDE_PROJECT_DIR;
  for (const key of Object.keys(env)) {
    if (env[key] === undefined) delete env[key];
  }
  return env;
}

/**
 * Generic command executor
 * @param {string} command - Command to execute
 * @param {string[]} args - Command arguments
 * @param {Object} options - Options object
 * @param {string} options.cwd - Working directory
 * @param {string} options.input - stdin input
 * @returns {Object} { exitCode, stdout, stderr, output } exitCode is 128 plus the signal's number if one killed it
 * @throws {Error} when the command can't be started or its output is too large
 */
function execCommand(command, args, options = {}) {
  const {
    cwd = process.cwd(),
    input = '',
    env = {}
  } = options;

  const { status, signal, stdout, stderr, error } = spawnSync(command, args, {
    cwd,
    input,
    env: childEnv(env),
    encoding: 'utf8'
  });
  if (error) throw error;

  return {
    exitCode: status ?? 128 + constants.signals[signal],
    stdout,
    stderr,
    output: stdout
  };
}

/**
 * Setup test environment
 * @returns {Object} Test environment object
 */
export function setupTestEnv() {
  const tmpDir = mkdtempSync(join(tmpdir(), 'node-test-'));

  // Create .claude directory
  mkdirSync(join(tmpDir, '.claude'), { recursive: true });

  const testEnv = {
    tmpDir,
    pluginRoot: PLUGIN_ROOT,
    cleanup: () => {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  };

  return testEnv;
}

/**
 * Teardown test environment
 * @param {Object} testEnv - Test environment object from setupTestEnv
 */
export function teardownTestEnv(testEnv) {
  if (testEnv && testEnv.cleanup) {
    try {
      testEnv.cleanup();
    } catch (e) {
      // Ignore cleanup errors
    }
  }
}


/**
 * Execute a Node.js script with given options
 * @param {string} scriptPath - Path to Node.js script
 * @param {object} options - Options { cwd, env, input, args }
 * @returns {object} Result object { exitCode, stdout, stderr, output }
 */
export function execNodeScript(scriptPath, options = {}) {
  const {
    cwd = process.cwd(),
    input = '',
    args = [],
    env = {}
  } = options;

  return execCommand('node', [scriptPath, ...args], { cwd, input, env });
}

/**
 * Execute a git command and capture output/exit code
 * @param {string[]} args - Git command arguments (e.g., ['init'] or ['config', 'user.email', 'test@example.com'])
 * @param {Object} options - Options object
 * @param {string} options.cwd - Working directory
 * @param {string} options.input - stdin input
 * @returns {Object} { exitCode, stdout, stderr, output }
 */
export function execGit(args, options = {}) {
  const { cwd = process.cwd(), input = '' } = options;
  return execCommand('git', args, { cwd, input });
}

/**
 * Get the path to a plugin script
 * @param {string} pluginName - Plugin name (e.g., 'dev-workflow')
 * @param {string} skillName - Skill name (e.g., 'commit-with-costs')
 * @param {string} scriptName - Script name (e.g., 'load-config.sh' or 'load-config.js')
 * @returns {string} Full path to script
 */
export function getPluginScriptPath(pluginName, skillName, scriptName) {
  return join(PLUGIN_ROOT, pluginName, 'skills', skillName, 'scripts', scriptName);
}

/**
 * Get the path to a shared lib script
 * @param {string} pluginName - Plugin name (e.g., 'dev-workflow')
 * @param {string} scriptName - Script name (e.g., 'cost-computation.js')
 * @returns {string} Full path to lib script
 */
export function getPluginLibPath(pluginName, scriptName) {
  return join(PLUGIN_ROOT, pluginName, 'lib', scriptName);
}

