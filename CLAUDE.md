# Claude Code Plugins

A collection of Claude Code [plugins](https://code.claude.com/docs/en/plugins) for developer workflow, productivity, and writing — with standard directory conventions and an extensive test suite.

## Development Rules for Skills, Agents and Hooks

- After creating or updating any agent, skill or reference file: use the `writing-tools:tighten-for-llms` skill to make it concise, imperative, and LLM-friendly.
- Write scripts, not ad-hoc Bash commands. Keep shared scripts in `plugins/dev-workflow/lib/`.
- Minimize external dependencies. Use pure Node.js/JavaScript. Do NOT add npm packages without user approval.
- Do NOT preserve backwards compatibility when enhancing or refactoring.
- Write tests for all changes and run `npm --silent test` to verify your work. See [test/CLAUDE.md](./test/CLAUDE.md).

## Cost Tracking

The `dev-workflow` cost skills (`commit-with-costs`, `view-cost-metrics`) read Claude Code's transcripts and price them with [`@pydantic/genai-prices`](https://github.com/pydantic/genai-prices). Only `plugins/dev-workflow/lib/pricing.js` may import it.

## Versioning

`release-it` handles version bumps. Do NOT edit version numbers in `marketplace.json`.

## Examples

`examples/<plugin>/<skill>/` contains sample inputs for manual skill testing. When updating a skill, check for fixtures and test with the appropriate invocation (e.g. `/de-llm <file>`).

