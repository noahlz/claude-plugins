# View Cost Metrics

Display the repository's cost metrics without creating a commit.

## What It Does

Shows the cost since the last cost commit, broken down by model. This is what the next `/commit-with-costs` would record.

## Prerequisites

- `node` version 22+

## Dependencies

- **genai-prices** - LLM price calculation ([pydantic/genai-prices](https://github.com/pydantic/genai-prices))
  - Installed automatically by the plugin via `package.json`

## Usage

```bash
/view-cost-metrics
```

Or ask Claude: "how much has this session cost?", "show me the cost", "current costs", etc.

## Modes

| Method | Description |
|--------|-------------|
| `incremental` (default) | Cost since the last commit with a cost trailer. The `since` timestamp is that commit's date |
| `cumulative` | All recorded usage. Also used when no commit has a cost trailer |

Costs cover the whole repository, worktrees included. See [commit-with-costs](../commit-with-costs/README.md#cost-method) for how.
