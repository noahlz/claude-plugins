# Claude Code Plugins

Developer workflow, productivity, and writing plugins for Claude Code.

See: [Claude Code: Plugin Marketplaces](https://code.claude.com/docs/en/plugin-marketplaces)

[![Node.js CI](https://github.com/noahlz/claude-plugins/actions/workflows/node.js.yml/badge.svg)](https://github.com/noahlz/claude-plugins/actions/workflows/node.js.yml)

## Plugins

| Plugin | Description |
|--------|-------------|
| [dev-workflow](#dev-workflow) | Workflows for common development tasks. |
| [writing-tools](#writing-tools) | Writing and editing tools for content creation. |

### Installation (Claude Code)

Add the marketplace once, then install the plugins you want:

```bash
claude plugin marketplace add noahlz/claude-plugins
claude plugin install dev-workflow@noahlz.github.io
claude plugin install writing-tools@noahlz.github.io
```

#### Prerequisites

- Node.js 22+ (required for dev-workflow only)

### Installation (Claude.ai Web)

Several writing-oriented skills are available standalone for use on [claude.ai](https://claude.ai). Accounts must be Pro, Max, Team, or Enterprise plan with code execution enabled.

Available web-packaged skills:

- [`de-llm`](./plugins/writing-tools/skills/de-llm/SKILL.md)
- [`craft-linkedin-post`](./plugins/writing-tools/skills/craft-linkedin-post/SKILL.md) — bundles the `linkedin-reviewer` agent
- [`tighten-for-llms`](./plugins/dev-workflow/skills/tighten-for-llms/SKILL.md)

See [writing-tools](#writing-tools) and [dev-workflow](#dev-workflow) sections below for descriptions.

To install:

1. Download zip from the [latest release](https://github.com/noahlz/claude-plugins/releases/latest) page
2. In Claude.ai, open **Settings → Capabilities** and choose **Upload skill**.
3. Drag the skill ZIP file to **Upload skill**. The skill will now be available in your chats.

## dev-workflow

Workflows for common development tasks.

### Skills

| Skill | Description | Slash Command |
|-------|-------------|---------------|
| [`run-tests`](./plugins/dev-workflow/skills/run-tests/SKILL.md) | Run tests, analyze failures, and propose fixes via sub-agents. | `/run-tests` |
| [`commit-with-costs`](./plugins/dev-workflow/skills/commit-with-costs/SKILL.md) | Create git commits with Claude Code attribution and session cost metrics. | `/commit-with-costs` |
| [`merge-with-costs`](./plugins/dev-workflow/skills/merge-with-costs/SKILL.md) | Merge sub-agent worktree branches, resolve any conflicts, and record the project session's cost in the merge commit. | `/merge-with-costs` |
| [`preview-commit-message`](./plugins/dev-workflow/skills/preview-commit-message/SKILL.md) | Draft a commit message from staged changes without committing. | `/preview-commit-message` |
| [`commit-only`](./plugins/dev-workflow/skills/commit-only/SKILL.md) | Commit staged changes with an AI-generated message. No cost metrics. | `/commit-only` |
| [`view-cost-metrics`](./plugins/dev-workflow/skills/view-cost-metrics/SKILL.md) | Display current session cost metrics without creating a commit. | `/view-cost-metrics` |
| [`check-claude-changelog`](./plugins/dev-workflow/skills/check-claude-changelog/SKILL.md) | Check Claude Code changelog for updates since your last commit, with relevance scoring. | `/check-claude-changelog [since <version>]` |
| [`update-changelog`](./plugins/dev-workflow/skills/update-changelog/SKILL.md) | Inspect commits since last release and compose changelog entries matching your project's format. | `/update-changelog` |
| [`tighten-for-llms`](./plugins/dev-workflow/skills/tighten-for-llms/SKILL.md) | Make skill, agent, reference, rule, or doc files more concise and LLM-friendly. | `/tighten-for-llms [file-path \| skill-name \| agent-name \| docs \| readme \| rules]` |
| [`zero-shot`](./plugins/dev-workflow/skills/zero-shot/SKILL.md) | **Experimental.** Aggressively distill LLM-facing prose: skill files → 1–3 imperative sentences, instruction files → imperative bullets per section. | `/zero-shot [apply] [file-path \| skill-name \| agent-name \| rules]` |

### Agents

| Agent | Description |
|-------|-------------|
| [`broken-build-analyzer`](./plugins/dev-workflow/agents/broken-build-analyzer.md) | Analyzes build/compilation failures and provides diagnosis suitable for creating a plan to fix the build. Used by `run-tests`. |
| [`failed-test-analyzer`](./plugins/dev-workflow/agents/failed-test-analyzer.md) | Analyzes test failures and provides diagnosis suitable for creating a plan to fix the tests. Used by `run-tests`. |
| [`react-code-reviewer`](./plugins/dev-workflow/agents/react-code-reviewer.md) | Reviews React/TypeScript code changes for quality, maintainability, and best practices. Reports findings by priority with concrete fixes. |
| [`test-quality-reviewer`](./plugins/dev-workflow/agents/test-quality-reviewer.md) | Reviews written or modified tests for assertion quality, mock validity, and clean test structure. Reports findings by severity. |

## writing-tools

Writing and editing tools for content creation.

### Skills

| Skill | Description | Slash Command |
|-------|-------------|---------------|
| [`craft-linkedin-post`](./plugins/writing-tools/skills/craft-linkedin-post/SKILL.md) | Draft, review, and iterate a LinkedIn post from an outline. Uses the `linkedin-reviewer` agent. | `/craft-linkedin-post` |
| [`de-llm`](./plugins/writing-tools/skills/de-llm/SKILL.md) | Post-process prose to strip AI-telltale patterns: puffery, inline meta-commentary, unsourced evaluative claims. Derived from [Wikipedia: Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing). | `/de-llm [file-path]` |

### Agents

| Agent | Description |
|-------|-------------|
| [`linkedin-reviewer`](./plugins/writing-tools/agents/linkedin-reviewer.md) | Reviews a LinkedIn draft post for hook strength, clarity, mobile structure, authenticity, and engagement potential. |

## Development

### Local Development

| Mode | Plugins load from | Command |
|------|-------------------|---------|
| Normal | The installed release, copied to `~/.claude/plugins/cache/` | `claude` |
| Dev | Each folder under `./plugins`, for that session only | `./dev.sh` |

[`dev.sh`](./dev.sh) passes each plugin folder to `claude --plugin-dir`, which [replaces an installed plugin of the same name](https://code.claude.com/docs/en/plugins/loading.md#name-conflicts). Any arguments you add go to `claude`.

After editing a plugin, run `/reload-plugins` in the dev session.

`claude plugin list` shows the installed release even in dev mode. To check which copy is in use, look at the base directory Claude Code reports when a skill loads.

Install the release from GitHub, as in [Installation](#installation-claude-code). A marketplace added from a local folder (`claude plugin marketplace add ./`) loads source edits into every session. To update to a new release:

```bash
claude plugin marketplace update noahlz.github.io
claude plugin update dev-workflow@noahlz.github.io
claude plugin update writing-tools@noahlz.github.io
```

### Plugin Root Resolution

Claude Code substitutes two variables in SKILL.md content at load time:

- `${CLAUDE_PLUGIN_ROOT}` – the plugin's installed directory. Skills use it for shared code in `lib/` and shared docs in `references/`.
- `${CLAUDE_SKILL_DIR}` – the skill's own directory (added in Claude Code 2.1.69). Skills use it for their own `scripts/`.

**Minimum required version: Claude Code 2.1.69**

### Releasing

[`release-it`](https://github.com/release-it/release-it) drives releases, configured in [`.release-it.json`](./.release-it.json).

**Never edit version numbers by hand.** The `@release-it/bumper` plugin writes all of them: `package.json`, `package-lock.json`, and `.claude-plugin/marketplace.json` (both `metadata.version` and each plugin's `version`).

| Step | Command | Notes |
|------|---------|-------|
| 1. Write the changelog | `/update-changelog` | Composes `CHANGELOG.md` entries from commits since the last tag |
| 2. Preview | `npm run release:dry-run` | Shows the version bump and files it would touch |
| 3. Release | `npm run release` | Bumps versions, commits `Version X.Y.Z`, tags `vX.Y.Z` |
| 4. Push | `git push --follow-tags` | `.release-it.json` sets `git.push: false`, so this is manual |

**The changelog entry must land before the tag.** [`release-web-skills.yml`](./.github/workflows/release-web-skills.yml) extracts the GitHub release notes by matching a `# X.Y.Z` heading in `CHANGELOG.md` — a single `#`, version only, no `v` prefix. A missing or misspelled heading produces an empty release body.

Pushing a `v*` tag builds the claude.ai-uploadable ZIPs listed in [`scripts/build-web-skills/manifest.js`](./scripts/build-web-skills/manifest.js) and attaches them to the GitHub release. To dry-run that build without cutting a tag, dispatch the workflow manually — it uploads the zips as workflow artifacts instead.

Version choice: a new skill, agent, or plugin is a minor bump; fixes and refinements to existing ones are a patch.

## Testing

Scripts used by skills are tested using Node.js with the native `node:test` module.

Run tests with this plugin's `dev-workflow:run-tests` skill ("eat your own dogfood") or:

```bash
npm test
```

See [test/CLAUDE.md](./test/CLAUDE.md) for testing methodology, patterns, and examples.

## Authors

[@noahlz](https://github.com/noahlz)  
[Claude](https://claude.com/product/claude-code)

## License

[MIT License (MIT)](./LICENSE)
