# Changelog

# 0.16.2
- Added: `crush-the-backlog` starts issues without a known cause or solution with an investigation only, then asks whether to build the solution or leave the findings as a comment on the issue (#74)
- Added: `crush-the-backlog` saves its run – agents, queue, open decisions, test results and approvals – with a script, and refuses a merge that isn't approved for the branch's latest commit and conflict resolution (#80)
- Added: `crush-the-backlog` records which issue owns which files, reports conflicting claims, and finds files that a branch changed without owning them (#80)
- Added: `crush-the-backlog` checks the default branch, uncommitted changes, the ignored worktree folder and leftover worktrees with one script (#80)
- Added: `crush-the-backlog` creates, checks and removes its throwaway test merges with one script, instead of working out the git commands each time
- Changed: `dev-workflow` needs Node.js 24 or newer, instead of 22
- Changed: agents in `crush-the-backlog` take turns with full test runs, using a lock that all worktrees of the repository share, because several at once can cause false timeouts (#74)
- Changed: `crush-the-backlog` agents accept feedback in their own session and pass it on, and a merge is tested again if its branch changed after the test (#74)
- Changed: cost tracking in `crush-the-backlog` is optional – add "track costs" or "no costs" to the prompt, or it asks once and saves the answer for the repository (#75)
- Changed: without cost tracking, `crush-the-backlog` fast-forwards the default branch to the merge commit that was tested (#75)
- Changed: `crush-the-backlog` keeps its state file in `.claude/worktrees/` in the main checkout while a branch is unmerged, and names one session to continue that branch in (#77)
- Changed: `crush-the-backlog` agents run the checks on their own branch only, and the orchestrator tests it merged with the default branch, so the same merge isn't tested twice
- Changed: `crush-the-backlog` shows the actual values when a question sets numbers, and asks about a drawback that an agent reports before it tests the merge
- Changed: `crush-the-backlog` agents decide minor details themselves and list the choices that matter in their report
- Fixed: `crush-the-backlog` names git-ignored files worth keeping, such as `.env`, before it asks to remove a worktree, and offers to copy them (#77)
- Fixed: `crush-the-backlog` could ask the same question in two sessions, or ask again about an issue already decided in an agent's session (#77)
- Fixed: `crush-the-backlog` could run merges and cost records in the wrong folder after entering an agent's worktree (#77)
- Fixed: a `crush-the-backlog` agent's final report could fail to reach the orchestrator

# 0.16.1
- Announce merges that may need approval in the crush-the-backlog skill

# 0.16.0
- Added new skill: /crush-the-backlog

# 0.15.2
- Added: `commit-with-costs` adds an `Issue` trailer for each issue you, the conversation or the merged commits name, so costs can be traced to issues (#71)
- Changed: cost trailers have a new `branch` field, which tells apart worktrees that reuse a folder name (#71)
- Changed: the `commit-with-costs` summary lists leftover usage from other worktrees separately, with its own total (#70)
- Fixed: amending, rebasing or squashing a cost commit could double-count or lose usage – cost trailers now record the end of their cost window in a new `until` field, and the next one starts there (#70)

# 0.15.1
- Added: `commit-with-costs` can commit and merge the branch into the default branch without a PR (#68)
- Changed: costs are tracked per worktree instead of pooled per repository – a cost commit has one trailer each for the current worktree, the merged branch's worktree, the main checkout, and removed worktrees, if they have unrecorded usage (#67)
- Changed: subagents dispatched from the main checkout count toward the worktree their prompt names by path (#67)
- Changed: `view-cost-metrics` shows a table for each worktree with unrecorded usage (#67)
- Changed: `commit-with-costs merge` fast-forwards when the branch ends with a cost commit, and asks whether to rebase or make a merge commit when the target has new commits (#68)
- Changed: cost trailers have a new `worktree` field and no `method` field – don't use 0.15.0 or older in the same repository, because it reads any trailer as covering all worktrees (#67, #69)
- Changed: `commit-with-costs` warns about actions that lose costs, such as squash-merging a branch that has a cost commit (#69)
- Fixed: `update-changelog` shows the proposed entries inside its dialogs, which could hide them before

# 0.15.0
- Removed: `commit-only` and `preview-commit-message` skills – Claude Code's built-in commit behavior covers them (#57)
- Removed: `merge-with-costs` skill – use `/commit-with-costs merge <branch>` instead (#58)
- Removed: `run-tests` skill and its `broken-build-analyzer` and `failed-test-analyzer` agents – current models run tests and diagnose failures directly (#56)
- Removed: `react-code-reviewer` agent (#64)
- Changed: replaced the `test-quality-reviewer` agent with the `review-tests` skill, and folded the `linkedin-reviewer` agent into `craft-linkedin-post` (#64)
- Changed: moved `tighten-for-llms` from `dev-workflow` to `writing-tools` (#64)
- Removed: claude.ai skill ZIPs – add this repository as a plugin marketplace on claude.ai instead (#64)
- Removed: skill config files – `commit-with-costs` and `view-cost-metrics` need no setup, and `update-changelog` uses `CHANGELOG.md` at the repo root or the path named in `CLAUDE.md` (#58, #60)
- Added: `review-tests` skill in `dev-workflow` breaks the code in a scratch copy and reports which changes no test catches (#64)
- Changed: costs are tracked per repository, pooling the main checkout and all worktrees, and counted from the latest cost commit on any ref (#58)
- Changed: costs are priced with `@pydantic/genai-prices` instead of `ccusage` (#59)
- Changed: `commit-with-costs` rewritten – Claude Code's own git instructions handle the commit, and the skill adds message approval and a cost trailer (#57)
- Changed: `view-cost-metrics` prints its report without tool calls, and shows total costs only with `ext` or `full` (#59)
- Changed: `zero-shot` treats reduction percentages as typical results rather than quotas, and tightens frontmatter descriptions (#62)
- Changed: `tighten-for-llms` tightens frontmatter descriptions, and keeps output formats and the reasons for non-obvious rules (#62)
- Changed: `craft-linkedin-post` asks only for details missing from the outline (#62)
- Fixed: cost figures missed some usage and double-counted other usage when sessions entered or left a worktree (#58)
- Fixed: 1-hour cache writes were priced at the 5-minute rate, long-prompt rates were ignored, and missing prices were reported as $0 (#59)
- Fixed: `check-claude-changelog` failed once Claude Code's changelog exceeded 1 MB (#54)
- Fixed: `check-claude-changelog` finds versions through GitHub releases, no longer stops at 10, and says when the list is incomplete (#61)
- Fixed: `de-llm` no longer adds facts the source doesn't contain (#62)

# 0.14.3
- Fixed: cost anchor lookup failed silently on large git histories; git failures now report an error instead of `no_anchor` or a silent cumulative figure (#46)
- Fixed: skill configs now resolve against the project root (`CLAUDE_PROJECT_DIR`, else git toplevel) instead of cwd; first-time setup refuses to overwrite an existing config (#44)
- Added: `merge-with-costs` can pool worktree sessions via `--include-sessions`, and the skill lets users include, skip, or cancel unaccounted worktree sessions (#45)
- Added: `merge-with-costs` reports cost dropped by the project-anchor floor (opt in with `--no-floor`) and warns in preflight about worktree sessions active since the last cost commit (#45)
- Added: `--since`/`--until` options for `prepare-merge` to re-measure a past merge's cost (re-measured costs use current pricing)
- Changed: `dev-workflow` skills use `${CLAUDE_PLUGIN_ROOT}` for plugin-level paths instead of `${CLAUDE_SKILL_DIR}/../..` traversal (closes #47)

# 0.14.2
- Enhanced `de-llm` skill: added `lands`/`landed`, `gap`/`gaps`, and plural `gates` to the pattern 12 metaphor blacklist

# 0.14.1
- Changed: `merge-with-costs` now counts merge costs from the project-root session only — sub-agent transcripts already belong to the dispatching session, so pooling worktree sessions re-counted a reused worktree on every merge
- Changed: `merge-with-costs` refuses to run from a linked worktree, with a config naming another project, or from an unanchored session, rather than recording a figure it cannot stand behind
- Fixed: a conflicted single-branch merge in `merge-with-costs` now stays staged for in-place resolution, crediting paths git settled from a recorded rerere resolution; a failed octopus merge still rolls back
- Changed: `merge-with-costs` no longer tells the user merged worktrees can be removed

# 0.14.0
- Added `merge-with-costs` skill to `dev-workflow`: merges sub-agent worktree branches and records every contributing session's cost — each worktree plus the orchestrator — in one merge commit
- Fixed: worktree session IDs were unresolvable because path encoding replaced only `/` rather than every non-alphanumeric character, which also broke `commit-with-costs` when run inside a worktree
- Fixed: `dev-workflow` git operations ran through a shell, mangling arguments containing spaces or metacharacters; git now receives arguments verbatim
- Changed: `dev-workflow` analyzer and reviewer subagents are now pinned to Sonnet instead of inheriting the main session's model
- Changed: mechanical skills declare `effort: low` rather than a model pin, which had overridden the live session model for the rest of the turn
- Fixed: `commit-only` skill frontmatter never parsed — a stray duplicate description line preceded the opening fence

# 0.13.3
- Enhanced `de-llm` skill: added "spine" and "load-bearing" to the metaphor blacklist
- Fixed: `commit-only` and `commit-with-costs` skills no longer write stray flag-named files (e.g. `--session-id`) as literal files on Windows; `commit-only` now includes the Claude attribution trailer, matching `commit-with-costs`

# 0.13.2
- Fixed: Windows path bugs in `dev-workflow` CLI scripts (drive-letter project paths and backslash entry-point checks broke cost-tracking session discovery on Windows)

# 0.13.1
- Enhanced `de-llm` skill: added zero-tolerance metaphor blacklist (15 always-flagged words like "shape", "tension", "boundary") to Pattern 12, with stronger delete directive and unit test coverage
- Fixed: commit message now displays correctly during the commit approval flow in `commit-only`/`commit-with-costs` skills

# 0.13.0
- Enhanced `de-llm` skill: added cleft sentence detection (pattern for "It is X that Y" constructions)
- Added experimental `zero-shot` skill to `dev-workflow`: aggressively distills LLM-facing prose to imperative essentials
- `tighten-for-llms`: added dry-run mode — outputs tightened content as a fenced block without modifying the file
- `tighten-for-llms`: catch passive "[Subject] should" constructions and result descriptions

# 0.12.6
- Converted `PreToolUse` dist/ guard hook to exec form (`string[]` args); added `PostToolUse` prompt hook with `continueOnBlock: true`
- GitHub releases now use CHANGELOG.md notes instead of auto-generated release notes
- Reduced token cost for `check-claude-changelog`, `commit-with-costs`, and `update-changelog` skill files

# 0.12.5
- Enhanced `de-llm` skill: pattern 13 now catches numeric lead-ins to tables and section headers

# 0.12.4
- `tighten-for-llms`: added code block pruning rule; refined collapse/preserve criteria and structural rewrite constraint
- Added Stop hook reminding reinstall after plugin edits
- Improved `de-llm` skill: strip filler from action descriptions

# 0.12.3
- Overhauled `de-llm` skill: restructured as pre-scan checklist, merged patterns 4 & 8, added pattern 13 (numeric lead-in to bullets)
- Fixed: `tighten-for-llms` and `craft-linkedin-post` skills no longer emit process-speak
- Added `dist/` edit guard hook (blocks edits to built files); fixed `.gitignore` to track shared `settings.json` and ignore personal settings files
- Added `examples/` directory with manual test fixtures for `de-llm` and `tighten-for-llms`

# 0.12.2
- Enhance `de-llm` skill to expand "compressed" language (metaphors often added by LLMs)

# 0.12.1
- `tighten-for-llms` and `craft-linkedin-post` web skills now work on claude.ai with attached files or pasted text

# 0.12.0
- Added claude.ai web support: `de-llm`, `craft-linkedin-post`, and `tighten-for-llms` available as installable ZIPs
- Minor refinements to `de-llm`, `craft-linkedin-post`, and `tighten-for-llms`

# 0.11.1
- Enhanced `de-llm` skill with additional LLM indicators to detect/rewrite.

# 0.11.0
- Added `de-llm` skill to `writing-tools` plugin: post-processes prose to strip AI-telltale patterns (puffery, inline meta-commentary, unsourced evaluative claims). Invoke as `/de-llm <path>`.

# 0.10.4
- Fixed: `DELEGATE_TO` rule now prevents command guessing in commit skills
- Improvement: `update-changelog` skill now uses `AskUserQuestion` prompts for interactive confirmation

# 0.10.3
- Improvement: dev-workflow git commit skills revised to have more concise, direct instructions.

# 0.10.2
- Fixed: removed `context: fork` from all six dev-workflow skills (`commit-with-costs`, `commit-only`, `update-changelog`, `preview-commit-message`, `view-cost-metrics`, `check-claude-changelog`) — Claude Code 2.1.101 began honoring this frontmatter field, causing `AskUserQuestion` to become a deferred tool in forked contexts and breaking interactive commit workflows

# 0.10.1
- Added `AskUserQuestion` to commit skill allowed-tools to support interactive prompts during commit workflow

# 0.10.0
- Replaced `revise-for-linkedin` with `craft-linkedin-post` skill – covers full post lifecycle: outline, draft, review, and passage-by-passage revision

# 0.9.0
- Added `writing-tools` plugin with `/revise-for-linkedin` skill and `linkedin-reviewer` agent
- Renamed `tighten` → `tighten-for-llms` skill (`/dev-workflow:tighten-for-llms`)
- Fixed release-it bumper race condition for same-file multi-path writes
- Fixed `/reload-plugins` documentation to explain version-keyed cache behavior

# 0.8.0
- Added `tighten` skill for making skill, agent, reference, rule, and doc files more concise and LLM-friendly (`/tighten`)
- Added `commit-only` skill for plain git commits without cost metrics (`/commit-only`)
- Added `release-it` for automated version bumping (local tag only — no push, GitHub release, or npm publish)
- Added `update-changelog` skill for composing changelog entries from commits since last release
- Narrowed `commit-with-costs` triggers to cost-specific prompts only
- Renamed `draft-commit-message` → `preview-commit-message` skill

# 0.7.1
- Fixed duplicate commit message display in `commit-with-costs` and `draft-commit-message` skills

# 0.7.0
- Added check-claude-changelog skill. See README
- Fixed bug in commit-with-costs skill where Claude Code required permissions frequently due to the SESSION_ID typically starting with a hyphen (it looks like a flag injected into the node command line)

# 0.6.1

**Bug Fix**
- Fixed: skills fail in new projects due to guardrail preventing ad-hoc ("ambiguous") Bash ! literals in skill files.

# 0.6.0

**Skills & Features**
- Renamed `run-and-fix-tests` skill to `run-tests` (slash command: `/run-tests`)
- Replaced config-file system with LLM-driven inference for test command detection
- Added `run-command.js` script to capture all test/build output to file
- Cost tracking uses more compact JSON format (abbreviated fields) – with old formats documented for backwards compatibility.

**Architecture & Code Quality**
- Refactored `parse-test-failures.js` and `parse-build-errors.js` to CLI-arg interface with built-in format registries
- Removed:
  - Scripts for detecting build configuration (no longer needed)
  - Default config assets (`assets/defaults/`) and config detection/loading scripts
  - Shared lib scripts and reference files (no longer needed)
- Cost Tracking: added more documentation on methodology.

**Testing**
- Added `run-command.test.js` integration tests for the new command runner script
- Updated `parse-build-errors.test.js` and `parse-test-failures.test.js` for new CLI-arg interface
- Cost tracking: added more test cases for sub-agents, worktrees, and other cases. Verified incremental cost tracking works.
- Removed obsolete test files, fixtures and directories.

# 0.5.0

**Skills & Features**
- Replaced `write-git-commit` skill with `commit-with-costs` for more control over when to commit
- Added `draft-commit-message` skill for drafting commit messages without committing
- Added `get-cost-trailer` skill for viewing session cost metrics without committing
- Cost metrics now track incremental cost since the last git commit (cumulative for first commit of a session)

**Architecture & Code Quality**
- Refactored cost fetching, git operations, and cost computation into shared lib modules under `plugins/dev-workflow/lib/`
- Extracted shared reference files to `plugins/dev-workflow/references/` for reuse across skills
- Added `react-code-reviewer` and `test-quality-reviewer` agents for code review workflows
- Added knip configuration for dead code detection
- Improved test structure and code coverage
- Code cleanup and dead code removal

**Testing & Validation**
- Migrated all tests to new structure under `test/dev-workflow/`
- Fixed false-negative detection in test output format matching
- Improved skill self-checks for dependencies and git instructions

# 0.4.0

- Removed legacy command wrappers (`/commit` and `/test`) now that Claude Code properly recognizes plugin skills as slash commands
- Updated all documentation to use full skill names (`/write-git-commit` and `/run-and-fix-tests`)
- Clarified that `write-git-commit` skill overrides the system commit functionality

# 0.3.0

- Yet more revisions to skills and commands to ensure consistent activation and successful execution.
- Consolidated / deleted skill instructions and reference files that were redundant / added too much cognitive load.
- Removed support for polyglot (multi-language/framework) projects - for now.
- BUG: Costs from subagents were not being captured in git commit Claude-Cost-Metrics trailer (ccusage tracks separately as "subagent" sessions)
- Improved test code coverage to >90% lines

# 0.2.0

Updated for Claude Code 2.1.0 (https://github.com/anthropics/claude-code/commit/870624)

- Added wildcard permissions to skills
- Added note to README that plugin-installed skills are not yet obeying "user-invocable: true" frontmatter (slash commandable)
- Kept install script as plugin-installed skills/commands do not seem to be hot-reloadable (yet).
- Fixed install.sh script bug

# 0.1.0

- Initial release.
