# ChangeRadar (`@mohmad-dev/changeradar`)

[![CI](https://github.com/mohmad-dev/changeradar/actions/workflows/ci.yml/badge.svg)](https://github.com/mohmad-dev/changeradar/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/%40mohmad-dev%2Fchangeradar)](https://www.npmjs.com/package/@mohmad-dev/changeradar)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/mohmad-dev/changeradar/blob/main/LICENSE)

Zero-dependency **breaking-change**, **migration risk**, **env contract**, and **release impact analyzer** for Git diffs and CI — built as a CLI, TypeScript library, and GitHub Action.

---

## Why ChangeRadar?

Code reviews and test suites miss release-impact regressions that happen across **contracts**, **infrastructure**, and **schemas**:
- Removed TypeScript/JavaScript exports or deleted `src/` modules that break downstream consumers.
- Removed `package.json` entrypoints (`main`, `module`, `types`, `bin`, `exports`) or bumped `engines.node` major versions.
- Destructive SQL / Laravel migrations (`DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, `Schema::drop`, `NOT NULL` without `DEFAULT`).
- `.env.example` / `.env.template` key removals or newly added empty variables that break deployments.
- Removed OpenAPI/Swagger endpoints or newly added `required` request fields.
- Major dependency upgrades or `package.json` changes without lockfile updates.
- Changes to `.github/workflows/*`, auth/security/infra paths, or oversized PR blast radius.

ChangeRadar parses unified Git diffs locally or in CI, computes a **0–100 Risk Score**, recommends a **SemVer bump** (`major`, `minor`, `patch`, `none`), generates a **pre-deploy checklist**, and emits `pretty`, `json`, `markdown`, `github`, or **SARIF 2.1.0** output.

---

## Quick Start

Run directly in any Git repository:

```bash
npx @mohmad-dev/changeradar analyze --base origin/main --head HEAD
```

Or install as a dev dependency:

```bash
npm install -D @mohmad-dev/changeradar
npx changeradar init
npx changeradar check --base HEAD~1 --head HEAD
```

---

## CLI Commands & Options

```text
Usage:
  changeradar [analyze] [options]   Analyze Git diff (or --diff-file) and exit 1 if threshold breached
  changeradar check [options]       Alias for analyze (CI gate)
  changeradar summary [options]     Print Markdown PR summary (always exits 0 unless invalid args)
  changeradar init [dir]            Create a starter changeradar.config.json

Options:
  --base <ref>         Base git ref (e.g. origin/main or HEAD~1)
  --head <ref>         Head git ref (e.g. HEAD)
  --staged             Analyze staged git diff (--cached)
  --diff-file <path>   Analyze a saved unified diff patch file instead of running git
  --cwd <dir>          Target repository directory (default: current directory)
  --format <fmt>       pretty | json | markdown | github | sarif (default: pretty)
  --fail-on <level>    breaking | critical | high | medium | low | none (default: breaking)
  --config <path>      Path to changeradar.config.json
  --force              Overwrite existing changeradar.config.json in init
  --no-color           Disable ANSI colors
  -h, --help           Show help
  -v, --version        Show version
```

---

## Built-in Rules

| Rule ID | Category | Severity | Breaking | What It Catches |
| --- | --- | --- | --- | --- |
| `exports/removed-symbol` | Exports | `high` | Yes | Removed exported functions, classes, constants, types, or default exports |
| `exports/deleted-public-module` | Exports | `high` | Yes | Deleted non-test source files under `src/` |
| `exports/package-contract` | Exports | `critical` / `high` | Yes | Removed `package.json` entrypoints/subpath exports or bumped `engines.node` major |
| `migrations/destructive-op` | Migrations | `critical` | Yes | `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, `ALTER COLUMN ... TYPE`, Laravel `dropColumn` / `Schema::drop` / `renameColumn` |
| `migrations/not-null-without-default` | Migrations | `high` | No | `ADD COLUMN ... NOT NULL` without `DEFAULT` |
| `env/removed-key` | Env Contract | `high` | Yes | Keys removed from `.env.example` / `.env.template` / `.env.sample` / `.env.dist` |
| `env/added-required-key` | Env Contract | `medium` | No | New empty keys added to env contract files |
| `openapi/removed-endpoint` | OpenAPI | `critical` | Yes | Removed OpenAPI/Swagger path or HTTP method |
| `openapi/new-required-field` | OpenAPI | `high` | Yes | Newly added `required` schema fields |
| `deps/major-upgrade` | Dependencies | `high` | No | Major SemVer upgrades in `package.json` dependencies |
| `deps/removed-dependency` | Dependencies | `medium` | No | Removed dependencies in `package.json` |
| `deps/lockfile-drift` | Dependencies | `medium` | No | `package.json` dependency edits without a matching lockfile diff |
| `security/ci-workflow-change` | Security | `high` | No | Changes inside `.github/workflows/*.yml` |
| `security/auth-or-infra-change` | Security | `medium` | No | Changes to auth, RBAC, middleware, Dockerfiles, or configured `highRiskPaths` |
| `blast-radius/large-diff` | Blast Radius | `medium` | No | Diff exceeds `largeDiffThreshold` lines (default `500`) or `>= 20` files |

---

## GitHub Actions CI

### Option 1: Composite Action

```yaml
name: ChangeRadar

on:
  pull_request:
    branches: [main]

jobs:
  impact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: mohmad-dev/changeradar@v1.0.0
        with:
          base: origin/${{ github.base_ref }}
          head: HEAD
          format: github
          fail-on: breaking
```

### Option 2: PR Markdown Summary

```bash
npx @mohmad-dev/changeradar summary --base origin/main --head HEAD --format markdown
```

---

## Programmatic TypeScript / Node.js API

```ts
import { analyzeDiff, analyzeRepo, formatReport } from '@mohmad-dev/changeradar';

const report = analyzeRepo({
  cwd: process.cwd(),
  base: 'origin/main',
  head: 'HEAD',
});

console.log(report.riskScore, report.riskLevel, report.recommendedBump);
console.log(formatReport(report, 'markdown'));
```

---

## Configuration (`changeradar.config.json`)

```json
{
  "ignore": ["**/node_modules/**", "**/dist/**", "**/*.snap"],
  "failOn": "breaking",
  "largeDiffThreshold": 500,
  "highRiskPaths": ["src/auth/**", "src/billing/**", "database/migrations/**"],
  "rules": {
    "blast-radius/large-diff": "medium"
  }
}
```

---

## Verification

- TypeScript strict check (`npm run typecheck`): passing
- Automated test suite (`npm test`): **7 test files, 18 tests passing**
- Dual ESM + CJS + `.d.ts` bundle (`npm run build`): passing

## License

MIT — © [mohmad-dev](https://github.com/mohmad-dev)
