# View Cost Metrics

Show what the repository has cost, without creating a commit.

## Usage

```bash
/view-cost-metrics
/view-cost-metrics ext
```

Or ask Claude: "how much has this session cost?", "show me the cost", "current costs", etc.

## Report

Cost and token counts by model. `ext` (or `extended`, `full`) adds a second table:

| Table | Covers |
|-------|--------|
| Since the last cost commit | What the next `/commit-with-costs` would record |
| All recorded usage (`ext`) | Every transcript Claude Code still has, 30 days by default. Also shown when there is no cost commit yet |

Costs cover the whole repository, worktrees included. See [commit-with-costs](../commit-with-costs/README.md#cost-method) for how they are calculated.

## Requirements

Node.js 22+. The plugin installs [genai-prices](https://github.com/pydantic/genai-prices), which calculates the costs.
