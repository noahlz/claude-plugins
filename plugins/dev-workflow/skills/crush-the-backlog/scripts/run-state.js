#!/usr/bin/env node

// Usage: run-state.js <command> (see COMMANDS)
//
// Keeps the state of a run, so that it survives a compaction or a pause. Prints a one-line confirmation, and for
// `show` the state as JSON, with what git knows about each branch added.
//
// On failure: reason on stderr, nothing saved, exit 1.

import { parseArgs } from 'node:util';
import { countUnmergedCommits, listWorktrees, resolveCommit } from '../../../lib/git-operations.js';
import { findAgent, findMergeProblem, readState, updateState } from '../../../lib/run-state.js';

const text = { type: 'string' };
const list = { type: 'string', multiple: true };
const flag = { type: 'boolean' };

const COMMANDS = {
  start: { usage: '--base <default branch> --agents <number> [--new]', options: { base: text, agents: text, new: flag }, run: start },
  show: { usage: '', run: show },
  agents: { usage: '<number>', args: 1, run: setAgentLimit },
  agent: {
    usage: '<branch> [--issue <number> ...] [--session <name and ID>] [--port <port>] [--status <text>] [--file <path> ...] [--drop-file <path> ...]',
    args: 1,
    options: { issue: list, session: text, port: text, status: text, file: list, 'drop-file': list },
    run: saveAgent
  },
  queue: { usage: '<issue> [--after <issue> ...] [--note <text>]', args: 1, options: { after: list, note: text }, run: queueIssue },
  unqueue: { usage: '<issue>', args: 1, run: unqueueIssue },
  ask: { usage: '<question>', args: 1, run: addDecision },
  settle: { usage: '<decision number>', args: 1, run: settleDecision },
  problem: { usage: '<text>', args: 1, run: addProblem },
  tested: {
    usage: '<branch> --test-merge <commit> --checks <passed|failed> [--note <text>]',
    args: 1,
    options: { 'test-merge': text, checks: text, note: text },
    run: recordTest
  },
  approve: {
    usage: '<branch> --test-merge <commit> [--accept-failed-checks]',
    args: 1,
    options: { 'test-merge': text, 'accept-failed-checks': flag },
    run: approve
  },
  withdraw: { usage: '<branch>', args: 1, run: withdraw },
  delete: { usage: '', run: deleteState }
};

function parseNumber(value, name) {
  if (!/^[1-9]\d*$/.test(value ?? '')) throw new Error(`Invalid ${name} "${value ?? ''}": use a number`);
  return Number(value);
}

const parseIssue = value => parseNumber(value, 'issue');

/** Change the saved run, which must exist. */
function change(edit) {
  updateState(state => {
    if (!state) throw new Error('No saved run. Create one with "start".');
    edit(state);
    return state;
  });
}

function requireAgent(state, branch) {
  const agent = findAgent(state, branch);
  if (!agent) throw new Error(`No agent is recorded for ${branch}`);
  return agent;
}

/** A deleted branch has nothing left to merge. */
function hasUnmergedCommits(base, { branch }) {
  return resolveCommit(`refs/heads/${branch}`) !== null && countUnmergedCommits(base, branch) > 0;
}

function start(_, { base, agents, new: startNew }) {
  if (!base || !resolveCommit(`refs/heads/${base}`)) throw new Error(`No such branch for --base: ${base ?? ''}`);
  const maxAgents = parseNumber(agents, '--agents');
  let kept = [];
  updateState(old => {
    if (old && !startNew) {
      throw new Error('A run is already saved. Ask the user whether to resume it, or pass --new to start another.');
    }
    kept = (old?.agents ?? []).filter(agent => hasUnmergedCommits(old.base, agent));
    return { base, maxAgents, agents: kept, queue: [], decisions: [], nextDecision: 1, problems: [] };
  });
  return ['Saved a new run', ...kept.map(({ branch }) => `Kept the unmerged ${branch}`)].join('\n');
}

function describeAgent(agent, base, worktrees) {
  const { branch } = agent;
  const head = resolveCommit(`refs/heads/${branch}`);
  if (!head) return { ...agent, git: 'The branch was deleted' };

  const unmergedCommits = countUnmergedCommits(base, branch);
  // A branch without commits also has nothing to merge, but only a tested one can have been merged
  const merged = unmergedCommits === 0 && Boolean(agent.test) && resolveCommit(`${agent.test.commit}^2`) === head;
  return {
    ...agent,
    git: {
      head,
      worktree: worktrees.find(worktree => worktree.branch === branch)?.path ?? null,
      unmergedCommits,
      merged
    },
    ...(unmergedCommits > 0 && { merge: findMergeProblem(agent) ?? 'approved' })
  };
}

function show() {
  const state = readState();
  if (!state) return 'No saved run';
  const worktrees = listWorktrees();
  const agents = state.agents.map(agent => describeAgent(agent, state.base, worktrees));
  return JSON.stringify({ ...state, agents }, null, 2);
}

function setAgentLimit([number]) {
  const maxAgents = parseNumber(number, 'number of agents');
  change(state => { state.maxAgents = maxAgents; });
  return `Agreed number of agents: ${maxAgents}`;
}

function saveAgent([branch], { issue, session, port, status, file = [], 'drop-file': dropFile = [] }) {
  const issues = issue?.map(parseIssue);
  const fields = {
    ...(issues && { issues }),
    ...(session !== undefined && { session }),
    ...(port !== undefined && { port: parseNumber(port, '--port') }),
    ...(status !== undefined && { status })
  };
  change(state => {
    let agent = findAgent(state, branch);
    if (!agent) {
      if (!resolveCommit(`refs/heads/${branch}`)) throw new Error(`No such branch: ${branch}`);
      if (!issues) throw new Error(`Missing --issue for the new agent on ${branch}`);
      agent = { branch, files: [] };
      state.agents.push(agent);
    }
    Object.assign(agent, fields);
    agent.files = [...new Set([...agent.files, ...file])].filter(name => !dropFile.includes(name));
    state.queue = state.queue.filter(queued => !agent.issues.includes(queued.issue));
  });
  return `Saved ${branch}`;
}

function queueIssue([number], { after = [], note }) {
  const entry = { issue: parseIssue(number), after: after.map(parseIssue), ...(note && { note }) };
  change(state => {
    const index = state.queue.findIndex(({ issue }) => issue === entry.issue);
    if (index === -1) state.queue.push(entry);
    else state.queue[index] = entry;
  });
  return `Queued #${entry.issue}`;
}

function unqueueIssue([number]) {
  const issue = parseIssue(number);
  change(state => {
    const rest = state.queue.filter(queued => queued.issue !== issue);
    if (rest.length === state.queue.length) throw new Error(`#${issue} is not queued`);
    state.queue = rest;
  });
  return `Removed #${issue} from the queue`;
}

function addDecision([question]) {
  let id;
  change(state => {
    // Never reuse a number, because the user may still answer by the old one
    id = state.nextDecision++;
    state.decisions.push({ id, question });
  });
  return `Decision ${id}`;
}

function settleDecision([number]) {
  const id = parseNumber(number, 'decision');
  change(state => {
    const rest = state.decisions.filter(decision => decision.id !== id);
    if (rest.length === state.decisions.length) throw new Error(`Decision ${id} is not open`);
    state.decisions = rest;
  });
  return `Settled decision ${id}`;
}

function addProblem([problem]) {
  change(state => { state.problems.push(problem); });
  return 'Saved the problem';
}

function resolveTestMerge(revision) {
  if (!revision) throw new Error('Missing --test-merge');
  const commit = resolveCommit(revision);
  if (!commit) throw new Error(`No such commit: ${revision}`);
  return commit;
}

function recordTest([branch], { 'test-merge': testMerge, checks, note }) {
  if (!['passed', 'failed'].includes(checks)) throw new Error('Pass --checks passed or --checks failed');
  const commit = resolveTestMerge(testMerge);
  const testedHead = resolveCommit(`${commit}^2`);
  if (!testedHead) throw new Error(`${testMerge} is not a merge commit`);
  if (testedHead !== resolveCommit(`refs/heads/${branch}`)) {
    throw new Error(`${testMerge} does not merge the latest commit of ${branch}. Test the merge again.`);
  }
  change(state => {
    requireAgent(state, branch).test = { commit, checks, ...(note && { note }) };
  });
  return `Recorded the test of ${branch}: checks ${checks}`;
}

function approve([branch], { 'test-merge': testMerge, 'accept-failed-checks': acceptFailed }) {
  const commit = resolveTestMerge(testMerge);
  change(state => {
    const agent = requireAgent(state, branch);
    if (agent.test?.commit !== commit) throw new Error(`${testMerge} is not the latest recorded test of ${branch}`);
    if (agent.test.checks === 'failed' && !acceptFailed) {
      throw new Error(`The checks of ${branch} failed. Pass --accept-failed-checks only if the user accepted that.`);
    }
    const problem = findMergeProblem({ ...agent, approved: commit });
    if (problem) throw new Error(problem);
    agent.approved = commit;
  });
  return `Recorded the approval of ${branch}`;
}

function withdraw([branch]) {
  change(state => { delete requireAgent(state, branch).approved; });
  return `${branch} is not approved`;
}

function deleteState() {
  updateState(state => {
    const unmerged = (state?.agents ?? []).filter(agent => hasUnmergedCommits(state.base, agent));
    if (unmerged.length > 0) {
      throw new Error(`Kept the state, because these are unmerged: ${unmerged.map(({ branch }) => branch).join(', ')}`);
    }
    return null;
  });
  return 'Deleted the state';
}

function runCommand([name, ...rest]) {
  if (!Object.hasOwn(COMMANDS, name ?? '')) {
    const usages = Object.entries(COMMANDS).map(([command, { usage }]) => `  ${command} ${usage}`.trimEnd());
    throw new Error(['Usage: run-state.js <command>', ...usages].join('\n'));
  }
  const { usage, args = 0, options = {}, run } = COMMANDS[name];
  const { values, positionals } = parseArgs({ args: rest, options, allowPositionals: true });
  if (positionals.length !== args || positionals.some(value => !value.trim())) {
    throw new Error(`Usage: run-state.js ${name} ${usage}`.trimEnd());
  }
  return run(positionals, values);
}

try {
  console.log(runCommand(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
