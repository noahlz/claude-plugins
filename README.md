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

- Node.js 24+ (required for dev-workflow only)

### Installation (claude.ai and Cowork)

1. Open [claude.ai/customize](https://claude.ai/customize) and select the **Plugins** tab.
2. Choose **Add → Add marketplace → Add from a repository** and enter `noahlz/claude-plugins`.
3. Install `writing-tools`. Most `dev-workflow` skills need a local git repository, so use that plugin in Claude Code.

See [Use plugins in Claude](https://support.claude.com/en/articles/13837440-use-plugins-in-claude) for plan and feature requirements.

## dev-workflow

Workflows for common development tasks.

### Skills

| Skill | Description | Slash Command |
|-------|-------------|---------------|
| [`commit-with-costs`](./plugins/dev-workflow/skills/commit-with-costs/SKILL.md) | Add the cost since the last cost commit, tracked per worktree, to a commit as a trailer, and optionally merge the branch without a PR. Claude Code does the rest. | `/commit-with-costs [merge <branch>]` |
| [`crush-the-backlog`](./plugins/dev-workflow/skills/crush-the-backlog/SKILL.md) | Work through GitHub issues with parallel sessions, one worktree each. You answer their questions and approve merges in one session. | `/crush-the-backlog [issue ...]` |
| [`view-cost-metrics`](./plugins/dev-workflow/skills/view-cost-metrics/SKILL.md) | Display the cost of each worktree without creating a commit. | `/view-cost-metrics [ext]` |
| [`check-claude-changelog`](./plugins/dev-workflow/skills/check-claude-changelog/SKILL.md) | Check Claude Code changelog for updates since your last commit, with relevance scoring. | `/check-claude-changelog [since <version>]` |
| [`update-changelog`](./plugins/dev-workflow/skills/update-changelog/SKILL.md) | Inspect commits since last release and compose changelog entries matching your project's format. | `/update-changelog` |
| [`review-tests`](./plugins/dev-workflow/skills/review-tests/SKILL.md) | Review new or changed tests by breaking the code in a scratch copy and checking that the tests notice. | `/review-tests [file-path ...]` |
| [`zero-shot`](./plugins/dev-workflow/skills/zero-shot/SKILL.md) | **Experimental.** Aggressively distill LLM-facing prose: skill files → 1–3 imperative sentences, instruction files → imperative bullets per section. | `/zero-shot [apply] [file-path \| skill-name \| agent-name \| rules]` |

## writing-tools

Writing and editing tools for content creation.

### Skills

| Skill | Description | Slash Command |
|-------|-------------|---------------|
| [`craft-linkedin-post`](./plugins/writing-tools/skills/craft-linkedin-post/SKILL.md) | Draft, review, and iterate a LinkedIn post from an outline. | `/craft-linkedin-post` |
| [`de-llm`](./plugins/writing-tools/skills/de-llm/SKILL.md) | Post-process prose to strip AI-telltale patterns: puffery, inline meta-commentary, unsourced evaluative claims. Derived from [Wikipedia: Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing). | `/de-llm [file-path]` |
| [`tighten-for-llms`](./plugins/writing-tools/skills/tighten-for-llms/SKILL.md) | Make skill, agent, reference, rule, or doc files more concise and LLM-friendly. | `/tighten-for-llms [dry-run] [file-path \| skill-name \| agent-name \| docs \| readme \| rules]` |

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

- `${CLAUDE_PLUGIN_ROOT}` – the plugin's installed directory. Skills use it for shared code in `lib/`.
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

**The changelog entry must land before the tag.** [`release.yml`](./.github/workflows/release.yml) extracts the GitHub release notes by matching a `# X.Y.Z` heading in `CHANGELOG.md` — a single `#`, version only, no `v` prefix. A missing or misspelled heading produces an empty release body.

Pushing a `v*` tag creates the GitHub release.

Version choice: a new skill, agent, or plugin is a minor bump; fixes and refinements to existing ones are a patch.

## Testing

Scripts used by skills are tested using Node.js with the native `node:test` module.

Development uses the Node.js version in [.nvmrc](./.nvmrc) (`nvm use`). It is also the minimum for the plugins. CI tests the next LTS version too.

Install the `dev-workflow` dependencies once, then run the tests:

```bash
npm ci --prefix plugins/dev-workflow
npm test
```

See [test/CLAUDE.md](./test/CLAUDE.md) for testing methodology, patterns, and examples.

## Authors

[@noahlz](https://github.com/noahlz)  
[Claude](https://claude.com/product/claude-code)

## License

[MIT License (MIT)](./LICENSE)
