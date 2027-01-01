import { strict as assert } from 'node:assert';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execGit, execNodeScript, getPluginScriptPath, setupTestEnv, teardownTestEnv } from '../../lib/helpers.js';
import { addWorktree, setupGitRepo } from '../commit-with-costs/helpers.js';

/** A repository with helpers to work on issues in worktrees and to test their merges. */
export function setupBacklogRepo() {
  const testEnv = setupTestEnv();
  setupGitRepo(testEnv);
  const repo = realpathSync(testEnv.tmpDir);
  const throwaway = join(repo, 'throwaway');

  function git(args, cwd = repo) {
    const result = execGit(args, { cwd });
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout.trim();
  }

  function commitFile(file, cwd = repo, content = file) {
    writeFileSync(join(cwd, file), content);
    git(['add', file], cwd);
    git(['commit', '-m', `Change ${file}`], cwd);
  }

  /** Create a branch with one commit in its own worktree. Returns the worktree. */
  function startIssue(branch, file = `${branch}.txt`) {
    const worktree = realpathSync(addWorktree(testEnv, branch));
    commitFile(file, worktree, branch);
    return worktree;
  }

  /** Merge the branches one after the other in a new throwaway worktree. Returns the test merges. */
  function testMerges(...branches) {
    execGit(['worktree', 'remove', '--force', throwaway], { cwd: repo });
    git(['worktree', 'add', '--detach', throwaway, 'main']);
    return branches.map(branch => {
      git(['merge', '--no-ff', '-m', `Merge ${branch}`, branch], throwaway);
      return git(['rev-parse', 'HEAD'], throwaway);
    });
  }

  /** Like testMerges, for one branch that conflicts with main in `file`. */
  function testConflictingMerge(branch, file, resolution) {
    execGit(['worktree', 'remove', '--force', throwaway], { cwd: repo });
    git(['worktree', 'add', '--detach', throwaway, 'main']);
    assert.notEqual(execGit(['merge', '--no-ff', branch], { cwd: throwaway }).exitCode, 0);
    commitFile(file, throwaway, resolution);
    return git(['rev-parse', 'HEAD'], throwaway);
  }

  const stateFile = join(repo, '.claude', 'worktrees', 'crush-the-backlog-state.json');

  return {
    testEnv,
    repo,
    stateFile,
    git,
    commitFile,
    startIssue,
    testMerges,
    testConflictingMerge,
    /** Save a run with these agents directly, without run-state.js. */
    saveAgents(...agents) {
      mkdirSync(join(stateFile, '..'), { recursive: true });
      writeFileSync(stateFile, JSON.stringify({
        base: 'main', maxAgents: 4, agents, queue: [], decisions: [], nextDecision: 1, problems: []
      }));
    },
    /** A saved agent without a recorded test. */
    agentOn: (branch, changes = {}) => ({ branch, issues: [12], files: [], ...changes }),
    runScript: (script, args, cwd = repo, env = {}) =>
      execNodeScript(getPluginScriptPath('dev-workflow', 'crush-the-backlog', script), { cwd, args, env }),
    teardown: () => teardownTestEnv(testEnv)
  };
}

export function assertFails(result, reason) {
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, reason);
  assert.equal(result.stdout, '');
}
