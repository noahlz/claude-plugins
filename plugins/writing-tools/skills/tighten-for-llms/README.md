# tighten-for-llms

Make skill, agent, reference, rule, or doc files more concise and LLM-friendly.

## Usage

```
/tighten-for-llms [dry-run] [file-path | skill <name> | agent <name> | docs | readme | rules]
```

| Mode | Target |
|------|--------|
| LLM-facing | SKILL.md, agent .md, reference .md, rule .md, CLAUDE.md |
| External-facing | README.md files |

Edits files in place by default. Pass `dry-run` to print the result without changing the file.

## Examples

```
/tighten-for-llms
```
Prompts for a target if none is provided.

```
/tighten-for-llms skill commit-with-costs
```
Tightens `commit-with-costs/SKILL.md`.

```
/tighten-for-llms dry-run skill commit-with-costs
```
Prints the tightened `commit-with-costs/SKILL.md` without editing it.

```
/tighten-for-llms docs
```
Tightens all `README.md` files (excluding `node_modules`).

```
/tighten-for-llms rules
```
Tightens all `.claude/rules/**/*.md` and `CLAUDE.md` files.

In skill and agent files, also tightens the frontmatter `description`, keeping its trigger conditions.

After editing, displays a word count table showing before/after counts and reduction percentage per file.
