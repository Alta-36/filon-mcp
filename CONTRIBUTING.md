# Contributing to `filon-mcp`

Contributions are welcome. `filon-mcp` is built to stay small, auditable, local-first, and safe by default.

## Local Development Setup

Prerequisites: Node.js 20 or higher.

```bash
git clone https://github.com/Alta-36/filon-mcp.git
cd filon-mcp
npm ci
npm run typecheck
npm run build
npm test
node dist/index.js --demo
```

## Non-Negotiable Safety Rules

Any PR that weakens core safety guardrails will be rejected:

1. `filon_send_batch` must remain `dry_run: true` by default.
2. Live SMTP delivery must always require explicit `dry_run: false` and `confirm: true`.
3. Hard daily send caps (`FILON_MAX_PER_DAY`) and automatic `STOP` suppression must always be enforced in code before sending.
4. No external telemetry, hidden network calls, or credentials committed to git.

## Code Standards

- TypeScript strict mode (`npm run typecheck` must pass with zero errors).
- Idiomatic English for tool names, parameter schemas, identifiers, and error messages.
- Keep dependencies minimal and prefer Node.js built-ins (`node:fs`, `node:crypto`, `node:test`).
- Add unit or integration tests in `test/filon-mcp.test.ts` for any new rule, tool, or bug fix.

## Pull Request Checklist

- [ ] `npm run typecheck` passes
- [ ] `npm run build` passes
- [ ] `npm test` passes
- [ ] `node dist/index.js --demo` runs cleanly with exit code 0
- [ ] README updated if tool schemas or environment variables changed

## Security & Responsible Disclosure

Never open a public issue with live SMTP/IMAP credentials or private customer data. For security reports, contact the maintainers privately through GitHub Security Advisories.
