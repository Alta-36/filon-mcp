#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { runDemo } from "./demo.js";
import { triageReplies } from "./imap.js";
import { sendBatch } from "./mailer.js";
import { auditCopy, prepareOutreach } from "./sequence.js";
import { getPipelineStatus, importLeads } from "./store.js";

export const SERVER_NAME = "filon-mcp";
export const SERVER_VERSION = "0.1.0";

function jsonResponse(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2)
      }
    ]
  };
}

function errorResponse(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: message }, null, 2)
      }
    ]
  };
}

const StepSchema = z.enum(["E1", "R1", "R2"]);
const ApproachSchema = z.enum([
  "dated_signal",
  "peer_benchmark",
  "operational_friction",
  "direct_question"
]);

export function createMcpServer(options?: { statePath?: string }): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION
  });

  server.registerTool(
    "filon_import_leads",
    {
      title: "Import B2B Leads",
      description:
        "Import leads from a local .csv or .json file (or an inline JSON array), deduplicate by email and corporate domain (keeping personal webmail domains separate), enforce local suppression checks, and persist state in .filon/state.json.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: {
        file_path: z
          .string()
          .optional()
          .describe("Path to a local .csv or .json file containing leads."),
        leads: z
          .array(
            z.object({
              email: z.string().describe("Lead email address."),
              first_name: z.string().optional(),
              last_name: z.string().optional(),
              company: z.string().optional(),
              role: z.string().optional(),
              domain: z.string().optional(),
              signal: z
                .string()
                .optional()
                .describe("Concrete dated fact or trigger (e.g. hiring, expansion, launch)."),
              notes: z.string().optional()
            })
          )
          .optional()
          .describe("Inline JSON array of leads to import."),
        deduplicate_by_domain: z
          .boolean()
          .optional()
          .default(true)
          .describe("Prevent importing multiple contacts from the same corporate domain (true by default).")
      }
    },
    async (args) => {
      try {
        const result = importLeads({
          file_path: args.file_path,
          leads: args.leads,
          deduplicate_by_domain: args.deduplicate_by_domain,
          state_path: options?.statePath
        });
        return jsonResponse(result);
      } catch (err) {
        return errorResponse(err);
      }
    }
  );

  server.registerTool(
    "filon_audit_copy",
    {
      title: "Audit Outbound Copy (Anti-Slop)",
      description:
        "Score and audit an outbound email draft against anti-slop and deliverability rules: catches links in E1, generic AI phrasing, em-dashes/en-dashes, excessive length, missing STOP opt-out, unresolved variables, missing dated facts, and repeated batch openers.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: {
        step: StepSchema.optional()
          .default("E1")
          .describe("Sequence step to audit: E1 (first touch), R1, or R2."),
        subject: z.string().describe("Email subject line."),
        body: z.string().describe("Plain-text email body."),
        other_bodies: z
          .array(z.string())
          .optional()
          .describe("Optional array of other email bodies in the same batch to verify hook variety.")
      }
    },
    async (args) => {
      try {
        const result = auditCopy({
          step: args.step,
          subject: args.subject,
          body: args.body,
          other_bodies: args.other_bodies
        });
        return jsonResponse(result);
      } catch (err) {
        return errorResponse(err);
      }
    }
  );

  server.registerTool(
    "filon_prepare_outreach",
    {
      title: "Prepare Multichannel Outreach",
      description:
        "Build and audit a multichannel outreach plan per lead: E1/R1/R2 emails passed through the anti-slop auditor, a 20-second cold call script, and a concise LinkedIn DM, automatically rotating across 4 distinct outreach approaches (dated_signal, peer_benchmark, operational_friction, direct_question).",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: {
        steps: z
          .array(
            z.object({
              step: StepSchema.describe("Sequence step: E1, R1, or R2."),
              subject: z
                .string()
                .describe("Subject template supporting {{first_name}}, {{company}}, {{role}}, {{signal}}."),
              body: z
                .string()
                .describe("Plain-text body template (must include a STOP/opt-out notice; zero links in E1).")
            })
          )
          .min(1)
          .optional()
          .describe(
            "Optional custom email step templates. If omitted, generates approach-varied anti-slop E1 drafts automatically."
          ),
        offer_summary: z
          .string()
          .optional()
          .describe("Concise one-line value proposition used for call scripts, LinkedIn DMs, and auto-generated drafts."),
        sender_name: z
          .string()
          .optional()
          .describe("Sender name used in call script openers and email sign-offs."),
        approaches: z
          .array(ApproachSchema)
          .min(1)
          .optional()
          .describe("Optional subset of outreach approaches to rotate across leads (defaults to all 4)."),
        include_multichannel: z
          .boolean()
          .optional()
          .default(true)
          .describe("Generate a 20-second cold call script and LinkedIn DM alongside each email (true by default)."),
        lead_emails: z
          .array(z.string())
          .optional()
          .describe("Optional filter restricting preparation to specific lead email addresses."),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Optional maximum number of leads to prepare in this call.")
      }
    },
    async (args) => {
      try {
        const result = prepareOutreach({
          steps: args.steps,
          offer_summary: args.offer_summary,
          sender_name: args.sender_name,
          approaches: args.approaches,
          include_multichannel: args.include_multichannel,
          lead_emails: args.lead_emails,
          limit: args.limit,
          state_path: options?.statePath
        });
        return jsonResponse(result);
      } catch (err) {
        return errorResponse(err);
      }
    }
  );

  server.registerTool(
    "filon_send_batch",
    {
      title: "Send Email Batch (Guarded)",
      description:
        "Send ready emails through your configured SMTP server. Runs in dry_run: true by default, enforces the FILON_MAX_PER_DAY hard cap (30/day default), skips suppressed contacts, and requires both dry_run: false and explicit confirm: true for live delivery.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      inputSchema: {
        step: StepSchema.optional().describe("Optional filter by sequence step (E1, R1, or R2)."),
        email_ids: z
          .array(z.string())
          .optional()
          .describe("Optional list of specific prepared email IDs to process."),
        batch_limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum number of emails to process in this call (still bounded by daily cap)."),
        dry_run: z
          .boolean()
          .optional()
          .default(true)
          .describe("Simulate batch without connecting to SMTP (true by default)."),
        confirm: z
          .boolean()
          .optional()
          .default(false)
          .describe("Explicit human confirmation required when dry_run is false.")
      }
    },
    async (args) => {
      try {
        const result = await sendBatch({
          step: args.step,
          email_ids: args.email_ids,
          batch_limit: args.batch_limit,
          dry_run: args.dry_run,
          confirm: args.confirm,
          state_path: options?.statePath
        });
        return jsonResponse(result);
      } catch (err) {
        return errorResponse(err);
      }
    }
  );

  server.registerTool(
    "filon_triage_replies",
    {
      title: "Triage Inbox Replies & Auto-Suppress STOP",
      description:
        "Classify incoming replies into 5 categories (STOP, out_of_office, bounce, interested, question) from pasted messages or your IMAP mailbox, automatically adding STOP senders to the local suppression list and blocking queued follow-ups.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      inputSchema: {
        replies: z
          .array(
            z.object({
              email: z.string().describe("Sender email address."),
              subject: z.string().optional().describe("Reply subject line."),
              body: z.string().describe("Plain-text body of the reply."),
              received_at: z.string().optional().describe("Optional ISO-8601 receipt timestamp.")
            })
          )
          .optional()
          .describe("Inline replies to classify and record."),
        fetch_imap: z
          .boolean()
          .optional()
          .default(false)
          .describe("Also fetch recent messages from your configured IMAP mailbox."),
        since_days: z
          .number()
          .int()
          .positive()
          .optional()
          .default(7)
          .describe("IMAP lookback window in days (7 by default)."),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .default(50)
          .describe("Maximum number of IMAP messages to inspect (50 by default)."),
        suppress_domain_on_stop: z
          .boolean()
          .optional()
          .default(false)
          .describe("When true, suppress the entire corporate domain upon receiving a STOP reply.")
      }
    },
    async (args) => {
      try {
        const result = await triageReplies({
          replies: args.replies,
          fetch_imap: args.fetch_imap,
          since_days: args.since_days,
          limit: args.limit,
          suppress_domain_on_stop: args.suppress_domain_on_stop,
          state_path: options?.statePath
        });
        return jsonResponse(result);
      } catch (err) {
        return errorResponse(err);
      }
    }
  );

  server.registerTool(
    "filon_pipeline_status",
    {
      title: "Local Pipeline Status",
      description:
        "Return a live numeric summary of your local outbound pipeline: leads by stage, prepared/sent/blocked emails, multichannel touches by approach, replies by category, suppressions, and remaining daily send quota.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: {}
    },
    async () => {
      try {
        const status = getPipelineStatus({ state_path: options?.statePath });
        return jsonResponse(status);
      } catch (err) {
        return errorResponse(err);
      }
    }
  );

  return server;
}

function printHelp(): void {
  console.log(
    [
      `${SERVER_NAME} v${SERVER_VERSION} - Open-source B2B outbound MCP server (MIT)`,
      "",
      "Usage:",
      "  filon-mcp              Start the MCP server over stdio (for Claude Desktop, Claude Code, Cursor)",
      "  filon-mcp --demo       Run a zero-config end-to-end terminal demo (no SMTP/IMAP required)",
      "  filon-mcp --version    Print server version",
      "  filon-mcp --help       Show this help message"
    ].join("\n")
  );
}

async function start(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  if (args.includes("--version") || args.includes("-v")) {
    console.log(`${SERVER_NAME} ${SERVER_VERSION}`);
    return;
  }

  if (args.includes("--demo")) {
    await runDemo();
    return;
  }

  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function isDirectEntrypoint(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return fileURLToPath(import.meta.url) === process.argv[1];
  }
}

if (isDirectEntrypoint()) {
  start().catch((err) => {
    console.error("Fatal filon-mcp error:", err);
    process.exit(1);
  });
}
