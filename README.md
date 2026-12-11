[English](./README.md) | [Français](./README.fr.md)

# filon-mcp

[![CI](https://github.com/Alta-36/filon-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Alta-36/filon-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)

Open-source, local-first **multichannel B2B outbound MCP server** for Claude Desktop, Claude Code, and Cursor (MIT).

Import leads from CSV/JSON, audit copy with a built-in **anti-slop engine**, generate coordinated **Email + 20s Call Script + LinkedIn DM** outreach across 4 rotated approaches, send over your own SMTP with hard daily caps and two-key human approval, and auto-suppress `STOP` replies from IMAP.

Everything runs locally on your machine over `stdio`, backed by a single JSON state file (`.filon/state.json`). Zero external database, zero telemetry, zero vendor lock-in.

## Try It in 2 Seconds (Zero-Config Demo)

No SMTP or IMAP credentials required. Run the full end-to-end pipeline in your terminal:

```bash
npx filon-mcp --demo
```

Or from a local clone:

```bash
git clone https://github.com/Alta-36/filon-mcp.git
cd filon-mcp
npm ci && npm run build
node dist/index.js --demo
```

The `--demo` runner executes all 6 stages inside an isolated temporary state folder and cleans up after itself:
1. Imports 5 sample rows and deduplicates by email and corporate domain (3 unique leads kept).
2. Audits a generic AI email (blocked: AI slop phrases, em-dash, forbidden E1 link, missing STOP) vs a crisp dated-fact email (Grade A, 100/100).
3. Builds a multichannel outreach plan (Email E1 + 20s Cold Call Script + LinkedIn DM) rotating across distinct approaches.
4. Simulates a `dry_run: true` batch and demonstrates the live-send refusal when `confirm: true` is missing.
5. Triages sample replies and automatically suppresses a `STOP` contact while blocking its queued follow-ups.
6. Prints the final local pipeline status.

## The 6 MCP Tools

| Tool | Purpose | Safety / Mode |
| --- | --- | --- |
| `filon_import_leads` | Import `.csv` / `.json` or inline JSON leads; deduplicate by email and corporate domain (webmail kept separate); enforce local suppression list. | Local write |
| `filon_audit_copy` | Score outbound copy (0-100, Grade A-F) against anti-slop rules: catches links in `E1`, generic AI phrases (EN/FR), em-dashes, word limits, missing `STOP` line, unresolved `{{vars}}`, missing dated facts, and duplicate batch openers. | Read-only |
| `filon_prepare_outreach` | Build audited `E1`/`R1`/`R2` email sequences plus a **20-second cold call script** and **LinkedIn DM** per lead, rotating across 4 approaches (`dated_signal`, `peer_benchmark`, `operational_friction`, `direct_question`). | Local write |
| `filon_send_batch` | Deliver ready emails via your own SMTP (`FILON_SMTP_HOST`). Defaults to `dry_run: true`, enforces `FILON_MAX_PER_DAY` (default `30`), skips suppressed leads, and requires explicit `dry_run: false` + `confirm: true` for live sends. | Two-key gate |
| `filon_triage_replies` | Classify replies into `STOP`, `out_of_office`, `bounce`, `interested`, or `question` from pasted text or IMAP; automatically suppresses `STOP` contacts and cancels queued emails. | Local / IMAP |
| `filon_pipeline_status` | Return live pipeline metrics: leads by stage, ready/sent/blocked emails, multichannel touches by approach, replies by category, suppressions, and remaining daily quota. | Read-only |

## Built-in Anti-Slop & Safety Guardrails

Outbound automation without code-enforced guardrails burns domains and brand trust. Six safeguards are enforced directly inside `filon-mcp`:

- **Anti-Slop Copy Gate**: `filon_audit_copy` and `filon_prepare_outreach` block generic AI phrasing (`"I hope this email finds you well"`, `"synergies"`, `"quick 15-minute chat"`, etc.), em-dashes/en-dashes, fake `Re:` prefixes in `E1`, URLs in `E1`, unresolved `{{variables}}`, and missing opt-out notices.
- **Multichannel + 4-Approach Rotation**: every batch rotates across `dated_signal`, `peer_benchmark`, `operational_friction`, and `direct_question`, checks opener uniqueness across the batch, and pairs each email with a 20-second call script and a short LinkedIn DM.
- **Dry-run by default**: `filon_send_batch` runs in `dry_run: true` unless explicitly overridden.
- **Two-key human confirmation**: live SMTP delivery is refused unless both `dry_run: false` and `confirm: true` are passed.
- **Hard 30/day send cap**: persisted per calendar day in `.filon/state.json` via `FILON_MAX_PER_DAY` (default `30`).
- **Automatic STOP suppression**: any `STOP` / opt-out reply is immediately written to the local blocklist, cancels pending emails for that lead, and blocks future re-imports (with optional domain-wide suppression).

## Quickstart (3 Steps)

Prerequisites: Node.js 20 or higher.

### 1. Clone and build

```bash
git clone https://github.com/Alta-36/filon-mcp.git
cd filon-mcp
npm ci
npm run build
```

### 2. Configure SMTP and IMAP (optional for dry runs & demo)

Copy `.env.example` to `.env` (gitignored) when you are ready for live sends or IMAP reply triage:

```bash
cp .env.example .env
```

Main environment variables:

- `FILON_STATE_PATH`: path to the local JSON state file (defaults to `.filon/state.json`).
- `FILON_SMTP_HOST`, `FILON_SMTP_PORT`, `FILON_SMTP_USER`, `FILON_SMTP_PASS`, `FILON_FROM_EMAIL`: standard SMTP credentials for live sends.
- `FILON_MAX_PER_DAY`: hard daily send cap (defaults to `30`).
- `FILON_IMAP_HOST`, `FILON_IMAP_PORT`, `FILON_IMAP_USER`, `FILON_IMAP_PASS`: optional IMAP settings used by `filon_triage_replies` when `fetch_imap: true`.

### 3. Connect to Claude Desktop, Claude Code, or Cursor

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "filon": {
      "command": "node",
      "args": ["/absolute/path/to/filon-mcp/dist/index.js"],
      "env": {
        "FILON_STATE_PATH": "/absolute/path/to/filon-mcp/.filon/state.json",
        "FILON_SMTP_HOST": "smtp.yourdomain.com",
        "FILON_SMTP_PORT": "587",
        "FILON_SMTP_USER": "you@yourdomain.com",
        "FILON_SMTP_PASS": "your-app-password",
        "FILON_FROM_NAME": "Your Name",
        "FILON_FROM_EMAIL": "you@yourdomain.com",
        "FILON_MAX_PER_DAY": "30"
      }
    }
  }
}
```

**Claude Code** (`.mcp.json` at the root of your workspace):

```json
{
  "mcpServers": {
    "filon": {
      "command": "node",
      "args": ["/absolute/path/to/filon-mcp/dist/index.js"],
      "env": {
        "FILON_STATE_PATH": ".filon/state.json",
        "FILON_MAX_PER_DAY": "30"
      }
    }
  }
}
```

**Cursor** (`.cursor/mcp.json` or Cursor Settings > MCP):

```json
{
  "mcpServers": {
    "filon": {
      "command": "node",
      "args": ["/absolute/path/to/filon-mcp/dist/index.js"],
      "env": {
        "FILON_STATE_PATH": ".filon/state.json",
        "FILON_MAX_PER_DAY": "30"
      }
    }
  }
}
```

## Example Prompt Workflow in Claude

Once connected, drive your entire local multichannel loop in plain English:

> Import `./leads.csv` with `filon_import_leads`.
> Audit my E1 draft with `filon_audit_copy` first so it scores 90+ with zero AI slop and zero links.
> Then call `filon_prepare_outreach` for the first 10 leads so I get the audited emails, 20-second call scripts, and LinkedIn DMs across all 4 approaches.
> Once I approve the preview, run `filon_send_batch` with `dry_run: true`, then wait for my explicit go-ahead before passing `dry_run: false` and `confirm: true`.

When replies arrive:

> Check my IMAP inbox from the last 7 days using `filon_triage_replies`, auto-suppress any `STOP` replies, and show `filon_pipeline_status`.

## Real-World B2B Proof (Powered by the Filon / Alta36 Engine)

This open-source server shares the core outbound discipline running in production on the [Filon / Alta36](https://filon.alta36.com) engine:

- **B2B Call Center (insurance brokers)**: **60+ meetings in 2 months**
- **Healthcare & MedTech B2B (doctors & care centers)**: **10 meetings/week**
- **Alta36 internal engine**: **70+ opportunities/month**
- **B2B Advisory & Services**: **4 opportunities/week**

## Open Source DIY vs Filon Cloud

| Capability | Open Source DIY (MIT, $0) | Filon Cloud ([filon.alta36.com](https://filon.alta36.com)) |
| --- | --- | --- |
| Pricing | $0 forever (MIT license) | 7-day free trial ($0 / 0 €) · Solo $99 / 99 € · Pro $390 / 390 € · Ultra $590 / 590 € · Team $990 / 990 € |
| Setup & Hosting | Local Node.js install + your own SMTP/IMAP | Hosted MCP ready in minutes, zero infrastructure to maintain |
| Deliverability & Mailboxes | Your own domains, warmup, and inbox monitoring | Dedicated warmed mailboxes with continuous deliverability tracking |
| Signals & Enrichment | Bring your own CSV or JSON lead lists | Multi-source buying signals, enrichment, and call intelligence |
| Multichannel Execution | Local Email + 20s Call Script + LinkedIn DM blueprints | Continuous automated orchestration, follow-ups, and reply tracking |
| Ownership & Control | 100% local, auditable TypeScript source code | Managed turnkey engine backed by the Filon team |

## Development & Verification

```bash
npm run typecheck
npm run build
npm test
node dist/index.js --demo
```

The automated test suite (`node:test`) verifies CSV/JSON import and domain deduplication, anti-slop copy scoring (AI phrases, em-dashes, E1 links, hook variety), multichannel generation across 4 approaches, `dry_run` / `confirm` / daily cap enforcement, 5-category reply triage with auto-STOP suppression, `--demo` execution, and live JSON-RPC `stdio` protocol handshakes (`initialize`, `tools/list`, `tools/call`).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup, safety invariants, and the PR checklist.

## License

MIT. Copyright (c) 2026 ALTA SAS / Filon. See [LICENSE](./LICENSE).
