# View Cost Metrics

Show what the repository has cost, without creating a commit.

## Usage

```bash
/view-cost-metrics
/view-cost-metrics ext
```

Or ask Claude: "how much has this session cost?", "show me the cost", "current costs", etc.

## Report

Cost and token counts by model. `ext` (or `extended`, `full`) adds the last table:

| Table | Covers |
|-------|--------|
| Current worktree, or the main checkout | Usage since its last cost commit, or all its usage if it has none |
| Each other worktree with unrecorded usage | The same |
| All recorded usage (`ext`) | Every transcript Claude Code still has for the repository, 30 days by default |

See [commit-with-costs](../commit-with-costs/README.md#cost-method) for how costs are calculated, and [which worktrees](../commit-with-costs/README.md#worktrees) a cost commit records.

## Requirements

Node.js 24+. The plugin installs [genai-prices](https://github.com/pydantic/genai-prices), which calculates the costs.
