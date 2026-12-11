# MCP Directories Submission Kit (`filon-mcp`)

Copy-paste blocks and pull request templates to list `filon-mcp` across the 6 main global MCP directories.

> Before submitting, confirm the public GitHub repository URL (`https://github.com/Alta-36/filon-mcp`) is live and tagged (`v0.1.0`), and verify `alta36` in `glama.json` matches your GitHub organization or maintainer handle.

## Core Metadata (Shared Across Directories)

- **Name**: `filon-mcp`
- **Repository**: `https://github.com/Alta-36/filon-mcp`
- **Homepage**: `https://filon.alta36.com`
- **License**: MIT
- **Runtime / Transport**: Node.js 20+, TypeScript, `stdio`
- **Zero-config CLI demo**: `npx filon-mcp --demo`
- **One-liner**: Open-source multichannel B2B outbound MCP server for Claude Desktop, Claude Code, and Cursor. Built-in anti-slop copy auditor, Email + 20s Call Script + LinkedIn DM planner across 4 approaches, local SMTP/IMAP with hard 30/day caps, `dry_run` by default, human confirmation, and automatic STOP suppression.
- **Keywords**: `mcp`, `claude`, `claude-code`, `cursor`, `b2b-outbound`, `multichannel`, `anti-slop`, `sales`, `sdr`, `smtp`, `imap`, `email`
- **Anonymized production proof (Filon / Alta36 engine)**:
  - B2B Call Center (insurance brokers): 60+ meetings in 2 months
  - Healthcare & MedTech B2B (doctors & care centers): 10 meetings/week
  - Alta36 internal engine: 70+ opportunities/month
  - B2B Advisory & Services: 4 opportunities/week

---

## 1. `punkpeye/awesome-mcp-servers`

- **Target repo**: `https://github.com/punkpeye/awesome-mcp-servers`
- **Recommended section**: `Marketing` (or `Communication` if no Marketing/Sales section fits)
- **Line to add** (keep alphabetical order):

```markdown
- [alta36/filon-mcp](https://github.com/Alta-36/filon-mcp) 📇 🏠 - Open-source multichannel B2B outbound MCP server for Claude Desktop, Claude Code, and Cursor. Includes anti-slop copy auditing, Email + 20s Call Script + LinkedIn DM planning across 4 approaches, local SMTP/IMAP with `dry_run: true` by default, human confirmation, 30/day hard caps, automatic STOP suppression, and a zero-config `--demo` mode.
```

- **PR Title**:

```text
Add filon-mcp (open-source multichannel B2B outbound MCP server)
```

- **PR Body**:

```markdown
### Description

Adds [filon-mcp](https://github.com/Alta-36/filon-mcp), an MIT-licensed local MCP server (TypeScript / `stdio`) for multichannel B2B outbound from Claude Desktop, Claude Code, and Cursor.

### Key Capabilities
- 6 focused MCP tools: `filon_import_leads`, `filon_audit_copy`, `filon_prepare_outreach`, `filon_send_batch`, `filon_triage_replies`, and `filon_pipeline_status`.
- Built-in anti-slop copy auditor (catches links in E1, generic AI phrasing, em-dashes, word limits, missing STOP lines, and duplicate batch openers) plus multichannel planning (Email + 20s Call Script + LinkedIn DM across 4 rotated approaches).
- Strict code-enforced guardrails: `dry_run: true` by default, explicit `confirm: true` required for live SMTP sends, hard daily send cap (`FILON_MAX_PER_DAY=30`), and automatic `STOP` suppression.
- Zero external database (`.filon/state.json`) and instant zero-config terminal demo (`npx filon-mcp --demo`).

### Checklist
- [x] Entry placed in alphabetical order in the appropriate section
- [x] Repository is public, documented in English, and MIT-licensed
- [x] Build, typecheck, automated tests, and `--demo` pass (`npm run typecheck && npm run build && npm test && node dist/index.js --demo`)
```

---

## 2. `modelcontextprotocol/servers`

- **Target repo**: `https://github.com/modelcontextprotocol/servers`
- **Target file**: `README.md` (under **Community Servers**, alphabetical order)
- **Line to add**:

```markdown
- **[Filon MCP](https://github.com/Alta-36/filon-mcp)** - Local multichannel B2B outbound MCP server (MIT) with CSV/JSON lead import and domain deduplication, anti-slop copy auditing, Email + 20s Call Script + LinkedIn DM planning, guarded SMTP/IMAP delivery (`dry_run` by default, explicit `confirm: true`, 30/day cap), automatic STOP suppression, and zero-config `--demo` mode.
```

- **PR Title**:

```text
docs: add Filon MCP to Community Servers
```

- **PR Body**:

```markdown
Adds [Filon MCP](https://github.com/Alta-36/filon-mcp) under Community Servers.

- **License**: MIT
- **Transport**: `stdio` (Node.js 20+ / TypeScript)
- **Tools (6)**: `filon_import_leads`, `filon_audit_copy`, `filon_prepare_outreach`, `filon_send_batch`, `filon_triage_replies`, `filon_pipeline_status`
- **Safety**: `dry_run: true` by default, explicit `confirm: true` gate, hard daily cap (`FILON_MAX_PER_DAY`), anti-slop copy gate, and automatic STOP suppression.
```

---

## 3. Smithery (`smithery.ai`)

- **Submission URL**: `https://smithery.ai/new`
- **Manifest included in repo**: `smithery.yaml` (stdio `startCommand`, full JSON Schema `configSchema` with optional SMTP/IMAP fields, `commandFunction`, and `exampleConfig`).
- **Fields to paste**:
  - **Repository URL**: `https://github.com/Alta-36/filon-mcp`
  - **Display Name**: `Filon MCP`
  - **Short Description**: `Local multichannel B2B outbound MCP server for Claude & Cursor with anti-slop copy auditing, 20s call scripts, LinkedIn DMs, SMTP/IMAP, 30/day caps, and human approval.`
  - **Tags**: `b2b`, `outbound`, `multichannel`, `anti-slop`, `sales`, `sdr`, `email`, `smtp`, `imap`

---

## 4. Glama (`glama.ai`)

- **Submission URL**: `https://glama.ai/mcp/servers` (Add Server + Claim Ownership)
- **Manifest included in repo**: `glama.json` (`$schema: "https://glama.ai/mcp/schemas/server.json"`, `maintainers: ["Alta-36"]`).
- **Fields to paste**:
  - **GitHub URL**: `https://github.com/Alta-36/filon-mcp`
  - **Category**: `Marketing & Sales` / `Email`
  - **Summary**: `Open-source multichannel B2B outbound MCP server (MIT) running locally over stdio. Import CSV/JSON leads, audit copy with a built-in anti-slop engine, generate Email + 20s Call Script + LinkedIn DM plans across 4 approaches, enforce dry-run and explicit confirmation before SMTP sends, cap volume at 30/day, and auto-suppress STOP replies via IMAP.`

---

## 5. `mcp.so`

- **Submission URL**: `https://mcp.so/submit`
- **Form fields**:
  - **Title**: `Filon MCP`
  - **GitHub URL**: `https://github.com/Alta-36/filon-mcp`
  - **Homepage**: `https://filon.alta36.com`
  - **Category**: `Marketing` / `Communication`
  - **Tagline**: `Open-source multichannel B2B outbound MCP server with anti-slop auditing, local SMTP/IMAP, hard 30/day caps, and human approval.`
  - **Description**:

```text
Filon MCP is an MIT-licensed, local-first multichannel B2B outbound MCP server for Claude Desktop, Claude Code, and Cursor. Try it immediately without credentials via `npx filon-mcp --demo`, or connect your own SMTP/IMAP mailbox and local CSV/JSON lead lists in 2 minutes.

Includes 6 tools: `filon_import_leads` (email & domain deduplication), `filon_audit_copy` (anti-slop scorer blocking links in E1, generic AI phrases, em-dashes, and missing STOP lines), `filon_prepare_outreach` (Email + 20s Call Script + LinkedIn DM across 4 rotated approaches), `filon_send_batch` (dry_run: true by default, explicit confirm: true, 30/day hard cap), `filon_triage_replies` (5-category triage with automatic STOP suppression via IMAP), and `filon_pipeline_status`.
```

---

## 6. PulseMCP (`pulsemcp.com`)

- **Submission URL**: `https://www.pulsemcp.com/submit`
- **Form fields**:
  - **Server Name**: `Filon MCP`
  - **Repository URL**: `https://github.com/Alta-36/filon-mcp`
  - **Website**: `https://filon.alta36.com`
  - **Short Description**: `Local multichannel B2B outbound MCP server (MIT) for Claude & Cursor with anti-slop auditing, 20s call scripts, LinkedIn DMs, SMTP/IMAP, 30/day caps, and automatic STOP suppression.`
  - **Detailed Description**:

```text
Filon MCP lets B2B founders, SDRs, and agencies run safe local multichannel outbound directly from Claude Desktop, Claude Code, or Cursor using their own SMTP/IMAP credentials and CSV/JSON lead files (or test instantly with `npx filon-mcp --demo`).

All state lives locally in .filon/state.json with strict guardrails enforced in code: anti-slop copy scoring, 4-approach multichannel planning (Email + 20s Call Script + LinkedIn DM), dry_run: true by default, explicit confirm: true required before any live send, hard 30/day volume cap, and automatic STOP suppression from IMAP replies.

Built on the same discipline powering Filon / Alta36 in production (B2B Call Center insurance brokers: 60+ meetings in 2 months; Healthcare & MedTech B2B: 10 meetings/week; Alta36 internal engine: 70+ opportunities/month; B2B Advisory & Services: 4 opportunities/week).

For teams who want a hosted MCP without managing domains or enrichment, Filon Cloud (https://filon.alta36.com) offers a 7-day free trial ($0 / 0 €), then Solo $99 / 99 €, Pro $390 / 390 €, Ultra $590 / 590 €, and Team $990 / 990 €.
```

---

## Pre-Submission Verification Checklist

1. Publish repository publicly at `https://github.com/Alta-36/filon-mcp` (branch `main`).
2. Create release tag `v0.1.0` matching `package.json`.
3. Verify `glama.json` maintainer handle matches the actual GitHub username claiming the listing.
4. Run `npm ci && npm run typecheck && npm run build && npm test && node dist/index.js --demo` on a fresh clone to confirm clean installation.
5. Submit to Smithery and Glama first (automated indexing), then open PRs on `punkpeye/awesome-mcp-servers` and `modelcontextprotocol/servers`, and submit forms on `mcp.so` and `pulsemcp.com`.
