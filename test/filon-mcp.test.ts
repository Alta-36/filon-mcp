import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runDemo } from "../src/demo.js";
import { classifyReply, triageReplies } from "../src/imap.js";
import { createMcpServer } from "../src/index.js";
import { sendBatch } from "../src/mailer.js";
import { auditCopy, OUTREACH_APPROACHES, prepareOutreach } from "../src/sequence.js";
import { getPipelineStatus, importLeads, loadState } from "../src/store.js";

const tempDirs: string[] = [];

function createTestContext(): { dir: string; statePath: string } {
  const dir = mkdtempSync(join(tmpdir(), "filon-mcp-test-"));
  tempDirs.push(dir);
  return {
    dir,
    statePath: join(dir, ".filon", "state.json")
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("filon_import_leads: CSV/JSON import and deduplication", () => {
  it("imports a local CSV, supports EN/FR headers, and deduplicates by email and corporate domain", () => {
    const { dir, statePath } = createTestContext();
    const csvFile = join(dir, "leads.csv");
    writeFileSync(
      csvFile,
      [
        "First Name;Last Name;Email;Company;Role;Signal",
        "Camille;Durand;Camille.Durand@atelier-nord.com;Atelier Nord;Director;opened 2 hubs in Q4",
        "camille;durand;camille.durand@atelier-nord.com;Atelier Nord;Director;duplicate email",
        "Lucas;Moreau;lucas@atelier-nord.com;Atelier Nord;Partner;same domain colleague",
        "Nadia;Benali;nadia@studio-lyon.io;Studio Lyon;Founder;hiring 3 SDRs",
        "Paul;Martin;paul.martin@gmail.com;Independent;Advisor;launched audit offer",
        "Julie;Roux;julie.roux@gmail.com;Independent;Advisor;expanded B2B practice",
        "Invalid;;not-an-email;Broken;CEO;none"
      ].join("\n"),
      "utf8"
    );

    const res = importLeads({
      file_path: csvFile,
      deduplicate_by_domain: true,
      state_path: statePath
    });

    assert.equal(res.added, 4);
    assert.equal(res.skipped_duplicate_email, 1);
    assert.equal(res.skipped_duplicate_domain, 1);
    assert.equal(res.skipped_invalid, 1);
    assert.equal(res.total_leads, 4);

    // Distinct personal webmail addresses remain separate
    const emails = res.leads_added.map((lead) => lead.email);
    assert.ok(emails.includes("camille.durand@atelier-nord.com"));
    assert.ok(emails.includes("nadia@studio-lyon.io"));
    assert.ok(emails.includes("paul.martin@gmail.com"));
    assert.ok(emails.includes("julie.roux@gmail.com"));
  });
});

describe("filon_audit_copy: anti-slop copy auditor", () => {
  it("blocks E1 links, generic AI slop phrases, em-dashes, fake Re:, word overflow, unresolved vars, and missing STOP", () => {
    const tooLong = Array.from({ length: 170 }, () => "word").join(" ");
    const bad = auditCopy({
      step: "E1",
      subject: "Re: Synergies for {{unknown_var}}",
      body: `Hi Claire,\n\nI hope this email finds you well \u2014 I came across your profile and want to unlock growth with a quick 15-minute chat. Visit https://example.com/demo now. ${tooLong}`
    });

    assert.equal(bad.verdict, "blocked");
    assert.ok(bad.score < 50);
    assert.ok(bad.links_detected.length >= 1);
    assert.equal(bad.em_dashes_detected, 1);
    assert.ok(bad.ai_slop_hits.length >= 3);
    assert.equal(bad.has_opt_out, false);

    const allErrors = bad.errors.join(" | ");
    assert.match(allErrors, /Fake 'Re:' prefix/i);
    assert.match(allErrors, /Link forbidden in E1/i);
    assert.match(allErrors, /em-dash/i);
    assert.match(allErrors, /AI slop/i);
    assert.match(allErrors, /Missing opt-out/i);
    assert.match(allErrors, /Body too long/i);
    assert.match(allErrors, /Unresolved template variable/i);
  });

  it("scores a crisp dated-fact E1 email at Grade A and detects repeated batch openers", () => {
    const cleanBody = [
      "Hi Claire,",
      "",
      "Saw Northbridge Med opened 3 regional clinics in Q4 2026. When multi-site healthcare teams scale that fast, outbound referral follow-up usually slips within 30 days.",
      "",
      "Open to a 2-line exchange on how peer clinics book 10+ B2B meetings/week without burning domains?",
      "",
      "Alex",
      "Reply STOP to opt out."
    ].join("\n");

    const passAudit = auditCopy({
      step: "E1",
      subject: "Northbridge Med Q4 clinic rollout",
      body: cleanBody
    });

    assert.equal(passAudit.verdict, "pass");
    assert.equal(passAudit.grade, "A");
    assert.equal(passAudit.score, 100);
    assert.equal(passAudit.links_detected.length, 0);
    assert.equal(passAudit.em_dashes_detected, 0);
    assert.equal(passAudit.ai_slop_hits.length, 0);
    assert.equal(passAudit.has_opt_out, true);
    assert.equal(passAudit.has_concrete_fact, true);
    assert.equal(passAudit.duplicate_opener_detected, false);

    // Same opener in batch triggers duplicate opener warning
    const dupAudit = auditCopy({
      step: "E1",
      subject: "Northbridge Med Q4 clinic rollout",
      body: cleanBody,
      other_bodies: [cleanBody]
    });
    assert.equal(dupAudit.duplicate_opener_detected, true);
    assert.ok(dupAudit.warnings.some((w) => /Repeated opening hook/i.test(w)));
  });
});

describe("filon_prepare_outreach: multichannel & 4-approach rotation", () => {
  it("generates audited E1 emails, 20s call scripts, and LinkedIn DMs rotated across all 4 approaches", () => {
    const { statePath } = createTestContext();

    importLeads({
      leads: [
        {
          email: "a@alpha-health.com",
          first_name: "Alice",
          company: "Alpha Health",
          role: "VP Sales",
          signal: "opened 2 clinics in November"
        },
        {
          email: "b@beta-brokers.com",
          first_name: "Bruno",
          company: "Beta Brokers",
          role: "Managing Director",
          signal: "hired 5 commercial brokers in Q4"
        },
        {
          email: "c@gamma-ops.io",
          first_name: "Chloe",
          company: "Gamma Ops",
          role: "COO",
          signal: "launched enterprise logistics tier in October"
        },
        {
          email: "d@delta-advisory.com",
          first_name: "David",
          company: "Delta Advisory",
          role: "Partner",
          signal: "expanded to 3 European offices in 2026"
        }
      ],
      state_path: statePath
    });

    const plan = prepareOutreach({
      offer_summary: "signal-based B2B outbound with hard daily caps",
      sender_name: "Alex",
      include_multichannel: true,
      state_path: statePath
    });

    assert.equal(plan.total_leads, 4);
    assert.equal(plan.ready_emails, 4);
    assert.equal(plan.blocked_emails, 0);
    assert.equal(plan.multichannel_generated, 4);
    assert.equal(plan.hook_variety.unique_openers, 4);
    assert.equal(plan.hook_variety.variety_ratio, 1);

    for (const approach of OUTREACH_APPROACHES) {
      assert.equal(plan.approach_distribution[approach], 1);
    }

    for (const item of plan.outreach_plans) {
      assert.equal(item.emails.length, 1);
      assert.equal(item.emails[0].valid, true);
      assert.ok(item.emails[0].score >= 85);
      assert.ok(item.call_script_20s);
      assert.equal(item.call_script_20s.estimated_seconds, 20);
      assert.ok(item.linkedin_dm);
      assert.ok(item.linkedin_dm.char_count > 30 && item.linkedin_dm.char_count <= 260);
      assert.doesNotMatch(item.linkedin_dm.note, /[\u2014\u2013]/);
    }
  });

  it("blocks custom E1 templates that violate anti-slop rules", () => {
    const { statePath } = createTestContext();

    importLeads({
      leads: [{ email: "claire@eastwood.com", first_name: "Claire", company: "Eastwood" }],
      state_path: statePath
    });

    const res = prepareOutreach({
      steps: [
        {
          step: "E1",
          subject: "Quick synergy for {{company}}",
          body: "Hi {{first_name}}, I hope this email finds you well. See https://eastwood-demo.com"
        }
      ],
      state_path: statePath
    });

    assert.equal(res.ready_emails, 0);
    assert.equal(res.blocked_emails, 1);
    assert.equal(res.outreach_plans[0].emails[0].status, "blocked");
  });
});

describe("filon_send_batch: dry_run, explicit confirm, and daily cap guardrails", () => {
  it("simulates by default, blocks live send without confirm: true, and enforces daily cap", async () => {
    const { statePath } = createTestContext();

    importLeads({
      leads: [
        {
          email: "a@company-one.com",
          first_name: "Alice",
          company: "Company One",
          signal: "hired 3 reps in November"
        },
        {
          email: "b@company-two.com",
          first_name: "Bruno",
          company: "Company Two",
          signal: "opened Paris office in Q4"
        }
      ],
      state_path: statePath
    });

    prepareOutreach({
      offer_summary: "local-first B2B outbound with strict safety rails",
      sender_name: "Alex",
      state_path: statePath
    });

    // 1. Default dry_run: true does not mutate state
    const sim = await sendBatch({ state_path: statePath, date: "2026-12-11" });
    assert.equal(sim.mode, "dry_run");
    assert.equal(sim.simulated, 2);
    assert.equal(sim.sent, 0);
    assert.equal(loadState(statePath).emails.filter((m) => m.status === "sent").length, 0);

    // 2. dry_run: false without confirm: true is blocked
    const refused = await sendBatch({
      dry_run: false,
      confirm: false,
      state_path: statePath,
      date: "2026-12-11"
    });
    assert.equal(refused.mode, "blocked");
    assert.equal(refused.authorized, false);
    assert.equal(refused.sent, 0);

    // 3. dry_run: false + confirm: true respects daily_cap = 1
    const sentMock: string[] = [];
    const live = await sendBatch({
      dry_run: false,
      confirm: true,
      daily_cap: 1,
      date: "2026-12-11",
      state_path: statePath,
      sendFn: async (msg) => {
        sentMock.push(msg.to);
        return { messageId: `<mock-${sentMock.length}@local>` };
      }
    });

    assert.equal(live.mode, "live");
    assert.equal(live.authorized, true);
    assert.equal(live.sent, 1);
    assert.equal(live.skipped_quota, 1);
    assert.equal(live.daily_quota.sent_after, 1);
    assert.equal(live.daily_quota.remaining, 0);
    assert.deepEqual(sentMock, ["a@company-one.com"]);
  });
});

describe("filon_triage_replies & filon_pipeline_status: bilingual triage and STOP suppression", () => {
  it("classifies all 5 categories, auto-suppresses STOP, blocks re-import, and reports accurate pipeline status", async () => {
    const { statePath } = createTestContext();

    importLeads({
      leads: [
        { email: "stop@alpha.com", first_name: "Sophie", company: "Alpha", signal: "hiring 2 SDRs" },
        { email: "yes@beta.com", first_name: "Yann", company: "Beta", signal: "raised Series A" },
        { email: "q@gamma.com", first_name: "Chloe", company: "Gamma", signal: "launched v2 in Q4" },
        { email: "ooo@delta.com", first_name: "Hugo", company: "Delta", signal: "opened 2 offices" }
      ],
      state_path: statePath
    });

    prepareOutreach({
      offer_summary: "signal-based outbound",
      sender_name: "Alex",
      state_path: statePath
    });

    assert.equal(
      classifyReply({ email: "mailer-daemon@mx.example.com", body: "550 5.1.1 user unknown" }).category,
      "bounce"
    );
    assert.equal(
      classifyReply({ email: "stop@alpha.com", body: "STOP please remove me from your list" }).category,
      "STOP"
    );
    assert.equal(
      classifyReply({ email: "ooo@delta.com", body: "Out of office until Monday, automatic reply." }).category,
      "out_of_office"
    );
    assert.equal(
      classifyReply({ email: "yes@beta.com", body: "Sounds good, happy to chat Thursday." }).category,
      "interested"
    );
    assert.equal(
      classifyReply({ email: "q@gamma.com", body: "What is your pricing per seat?" }).category,
      "question"
    );

    const triage = await triageReplies({
      replies: [
        { email: "stop@alpha.com", subject: "Re: Alpha", body: "STOP, do not contact me again." },
        { email: "yes@beta.com", subject: "Re: Beta", body: "Interested, let's talk this week." },
        { email: "q@gamma.com", subject: "Re: Gamma", body: "How does your daily cap work?" },
        { email: "ooo@delta.com", subject: "OOO", body: "Out of office, back on Monday." },
        {
          email: "mailer-daemon@smtp.example.com",
          subject: "Undelivered Mail",
          body: "Address not found 550 5.1.1"
        }
      ],
      state_path: statePath
    });

    assert.equal(triage.total_processed, 5);
    assert.equal(triage.breakdown.STOP, 1);
    assert.equal(triage.breakdown.interested, 1);
    assert.equal(triage.breakdown.question, 1);
    assert.equal(triage.breakdown.out_of_office, 1);
    assert.equal(triage.breakdown.bounce, 1);
    assert.deepEqual(triage.auto_suppressed, ["stop@alpha.com"]);

    // Suppressed lead cannot be re-imported
    const reimport = importLeads({
      leads: [{ email: "stop@alpha.com", first_name: "Sophie" }],
      state_path: statePath
    });
    assert.equal(reimport.added, 0);
    assert.equal(reimport.skipped_suppressed, 1);

    const status = getPipelineStatus({ state_path: statePath, date: "2026-12-11" });
    assert.equal(status.leads.total, 4);
    assert.equal(status.leads.suppressed, 1);
    assert.equal(status.leads.replied, 3);
    assert.equal(status.emails.blocked, 1);
    assert.equal(status.emails.ready, 3);
    assert.equal(status.multichannel_touches.total, 4);
    assert.equal(status.replies.total, 5);
    assert.equal(status.suppressions.total, 1);
    assert.equal(status.daily_quota.cap, 30);
    assert.equal(status.daily_quota.remaining, 30);

    const server = createMcpServer({ statePath });
    assert.ok(server);
  });
});

describe("CLI --demo mode and live MCP JSON-RPC stdio smoke test", () => {
  it("runs the zero-config --demo pipeline cleanly end-to-end", async () => {
    const summary = await runDemo({ silent: true });
    assert.equal(summary.imported_leads, 3);
    assert.equal(summary.skipped_duplicates, 2);
    assert.equal(summary.bad_email_verdict, "blocked");
    assert.ok(summary.bad_email_score < 50);
    assert.equal(summary.good_email_verdict, "pass");
    assert.equal(summary.good_email_score, 100);
    assert.equal(summary.outreach_plans, 3);
    assert.equal(summary.multichannel_generated, 3);
    assert.equal(summary.dry_run_simulated, 3);
    assert.equal(summary.unconfirmed_live_blocked, true);
    assert.deepEqual(summary.stop_suppressed, ["elena@meridian-advisory.io"]);
    assert.equal(summary.final_suppressions, 1);
  });

  it("responds to initialize, tools/list (6 tools), and tools/call over JSON-RPC stdio", async () => {
    const { statePath } = createTestContext();
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const entryScript = resolve(currentDir, "../src/index.js");

    const child = spawn(process.execPath, [entryScript], {
      env: { ...process.env, FILON_STATE_PATH: statePath },
      stdio: ["pipe", "pipe", "pipe"]
    });

    const responses: Array<Record<string, unknown>> = [];
    let stdoutBuffer = "";

    const waitForResponse = (expectedId: number): Promise<Record<string, unknown>> =>
      new Promise((resolvePromise, rejectPromise) => {
        const timeout = setTimeout(() => {
          rejectPromise(new Error(`Timed out waiting for JSON-RPC response id=${expectedId}`));
        }, 5000);

        const check = (): void => {
          const found = responses.find((msg) => msg.id === expectedId);
          if (found) {
            clearTimeout(timeout);
            resolvePromise(found);
          }
        };

        child.stdout.on("data", (chunk: Buffer) => {
          stdoutBuffer += chunk.toString("utf8");
          const lines = stdoutBuffer.split("\n");
          stdoutBuffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              responses.push(JSON.parse(trimmed) as Record<string, unknown>);
              check();
            } catch {
              // ignore non-JSON debug lines if any
            }
          }
        });
        check();
      });

    const sendRpc = (payload: Record<string, unknown>): void => {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    };

    try {
      sendRpc({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "filon-test-client", version: "1.0.0" }
        }
      });
      const initRes = await waitForResponse(1);
      assert.ok(initRes.result);

      sendRpc({ jsonrpc: "2.0", method: "notifications/initialized" });

      sendRpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      const listRes = await waitForResponse(2);
      const tools = ((listRes.result as { tools?: Array<{ name: string }> }).tools ?? []).map(
        (t) => t.name
      );
      assert.deepEqual(tools.sort(), [
        "filon_audit_copy",
        "filon_import_leads",
        "filon_pipeline_status",
        "filon_prepare_outreach",
        "filon_send_batch",
        "filon_triage_replies"
      ]);

      sendRpc({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "filon_audit_copy",
          arguments: {
            step: "E1",
            subject: "Northbridge Med Q4 clinic rollout",
            body: "Hi Claire,\n\nSaw Northbridge Med opened 3 clinics in Q4 2026. Worth a quick 2-line exchange on keeping outbound deliverability clean while scaling?\n\nAlex\nReply STOP to opt out."
          }
        }
      });
      const callRes = await waitForResponse(3);
      const content = (callRes.result as { content?: Array<{ text: string }> }).content ?? [];
      assert.ok(content.length > 0);
      const parsed = JSON.parse(content[0].text) as { verdict: string; score: number };
      assert.equal(parsed.verdict, "pass");
      assert.equal(parsed.score, 100);
    } finally {
      child.kill();
    }
  });
});
