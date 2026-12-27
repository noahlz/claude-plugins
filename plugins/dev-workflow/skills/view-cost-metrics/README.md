# View Cost Metrics

Show what the repository has cost, without creating a commit.

## Usage

```bash
/view-cost-metrics
```

Or ask Claude: "how much has this session cost?", "show me the cost", "current costs", etc.

## Report

One table per time window, with cost and token counts by model:

| Window | Covers |
|--------|--------|
| Since the last cost commit | What the next `/commit-with-costs` would record |
| All recorded usage | Every transcript Claude Code still has, 30 days by default |

Costs cover the whole repository, worktrees included. See [commit-with-costs](../commit-with-costs/README.md#cost-method) for how they are calculated.

## Requirements

Node.js 22+. The plugin installs [genai-prices](https://github.com/pydantic/genai-prices), which calculates the costs.
