import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { triageReplies } from "./imap.js";
import { sendBatch } from "./mailer.js";
import { auditCopy, prepareOutreach } from "./sequence.js";
import { getPipelineStatus, importLeads } from "./store.js";

export interface DemoSummary {
  imported_leads: number;
  skipped_duplicates: number;
  bad_email_score: number;
  bad_email_verdict: string;
  good_email_score: number;
  good_email_verdict: string;
  outreach_plans: number;
  multichannel_generated: number;
  dry_run_simulated: number;
  unconfirmed_live_blocked: boolean;
  stop_suppressed: string[];
  final_suppressions: number;
}

export async function runDemo(options?: { silent?: boolean }): Promise<DemoSummary> {
  const silent = options?.silent ?? false;
  const log = (line = ""): void => {
    if (!silent) {
      console.log(line);
    }
  };

  const tempDir = mkdtempSync(join(tmpdir(), "filon-mcp-demo-"));
  const statePath = join(tempDir, "state.json");

  try {
    log("================================================================");
    log("  FILON MCP :: Zero-Config Local Outbound Demo (No SMTP/IMAP)");
    log("================================================================");
    log();

    // 1. Import 3 unique B2B leads + 2 duplicates to showcase deduplication
    log("[1/6] Importing leads with email & corporate domain deduplication...");
    const imported = importLeads({
      leads: [
        {
          first_name: "Claire",
          last_name: "Bennett",
          email: "claire@northbridge-med.com",
          company: "Northbridge Med",
          role: "VP Growth",
          signal: "opened 3 regional clinics in Q4 2026"
        },
        {
          first_name: "Claire",
          last_name: "Bennett",
          email: "CLAIRE@northbridge-med.com",
          company: "Northbridge Med",
          role: "VP Growth"
        },
        {
          first_name: "Tom",
          last_name: "Hayes",
          email: "tom@northbridge-med.com",
          company: "Northbridge Med",
          role: "Head of Sales"
        },
        {
          first_name: "David",
          last_name: "Keller",
          email: "david@harborline-brokers.com",
          company: "Harborline Brokers",
          role: "Managing Partner",
          signal: "hired 4 commercial insurance reps in November"
        },
        {
          first_name: "Elena",
          last_name: "Vargas",
          email: "elena@meridian-advisory.io",
          company: "Meridian Advisory",
          role: "Co-Founder",
          signal: "launched a mid-market CFO practice last month"
        }
      ],
      deduplicate_by_domain: true,
      state_path: statePath
    });

    log(
      `      Added: ${imported.added} unique leads | Skipped: ${imported.skipped_duplicate_email} duplicate email, ${imported.skipped_duplicate_domain} same-domain colleague`
    );
    log();

    // 2. Anti-slop audit: bad AI email vs crisp dated-fact email
    log("[2/6] Running Anti-Slop Copy Auditor (Bad AI Email vs Dated-Fact Email)...");
    const badAudit = auditCopy({
      step: "E1",
      subject: "Re: Synergies to revolutionize your pipeline!!",
      body:
        "Hi Claire,\n\nI hope this email finds you well \u2014 I came across your profile and noticed your impressive work. We leverage AI to unlock growth and supercharge your workflow. Let's hop on a quick 15-minute chat: https://example.com/book-demo"
    });

    const goodAudit = auditCopy({
      step: "E1",
      subject: "Northbridge Med Q4 clinic rollout",
      body: [
        "Hi Claire,",
        "",
        "Saw Northbridge Med opened 3 regional clinics in Q4 2026. When multi-site healthcare teams expand that fast, outbound referral coordination usually slips within 30 days.",
        "",
        "Worth a quick 2-line exchange on how peer clinics book 10+ B2B meetings/week without burning domains?",
        "",
        "Alex",
        "Reply STOP to opt out."
      ].join("\n")
    });

    log(
      `      BAD AI EMAIL  -> Score ${badAudit.score}/100 (Grade ${badAudit.grade}, ${badAudit.verdict.toUpperCase()})`
    );
    log(`      Violations    : ${badAudit.errors.join(" | ")}`);
    log(
      `      GOOD E1 EMAIL -> Score ${goodAudit.score}/100 (Grade ${goodAudit.grade}, ${goodAudit.verdict.toUpperCase()})`
    );
    log(
      `      Checks        : ${goodAudit.word_count} words | 0 links | 0 em-dashes | 0 AI slop hits | dated fact: yes | STOP line: yes`
    );
    log();

    // 3. Multichannel outreach plan with rotated approaches
    log("[3/6] Generating Multichannel Outreach Plan (Email + 20s Call Script + LinkedIn DM)...");
    const outreach = prepareOutreach({
      offer_summary: "signal-based B2B outbound with hard daily caps and human approval",
      sender_name: "Alex",
      include_multichannel: true,
      state_path: statePath
    });

    log(
      `      Prepared: ${outreach.ready_emails} ready E1 email(s), ${outreach.multichannel_generated} call scripts + LinkedIn DMs | Hook variety: ${outreach.hook_variety.unique_openers}/${outreach.hook_variety.total_e1_emails} unique openers`
    );
    for (const plan of outreach.outreach_plans) {
      const e1 = plan.emails[0];
      log(`      - ${plan.recipient} (${plan.company}) | Approach: ${plan.approach}`);
      log(`        Email E1  : "${e1.subject}" (${e1.word_count} words, score ${e1.score}/100)`);
      if (plan.call_script_20s) {
        log(`        20s Call  : ${plan.call_script_20s.context}`);
      }
      if (plan.linkedin_dm) {
        log(
          `        LinkedIn  : (${plan.linkedin_dm.char_count} chars) ${plan.linkedin_dm.note}`
        );
      }
    }
    log();

    // 4. Guarded send: dry_run first, then demonstrate two-key live block
    log("[4/6] Testing Guarded Batch Send (dry_run: true + two-key confirmation lock)...");
    const dryRun = await sendBatch({
      dry_run: true,
      state_path: statePath
    });
    const blockedLive = await sendBatch({
      dry_run: false,
      confirm: false,
      state_path: statePath
    });

    log(
      `      dry_run: true               -> ${dryRun.simulated} simulated, 0 sent (quota: ${dryRun.daily_quota.remaining}/${dryRun.daily_quota.cap} remaining)`
    );
    log(
      `      dry_run: false, confirm: no -> ${blockedLive.mode.toUpperCase()} (${blockedLive.message})`
    );
    log();

    // 5. Reply triage with automatic STOP suppression
    log("[5/6] Triaging sample replies (auto-suppressing STOP)...");
    const triage = await triageReplies({
      replies: [
        {
          email: "elena@meridian-advisory.io",
          subject: "Re: Meridian Advisory",
          body: "STOP please remove me from your list."
        },
        {
          email: "claire@northbridge-med.com",
          subject: "Re: Northbridge Med Q4 clinic rollout",
          body: "Sounds good, happy to chat Thursday afternoon."
        },
        {
          email: "david@harborline-brokers.com",
          subject: "Re: Harborline Brokers",
          body: "How does your daily cap work with multiple domains?"
        }
      ],
      state_path: statePath
    });

    log(
      `      Triage result : STOP=${triage.breakdown.STOP}, interested=${triage.breakdown.interested}, question=${triage.breakdown.question}`
    );
    log(
      `      Auto-suppressed: ${triage.auto_suppressed.join(", ")} (queued follow-ups blocked automatically)`
    );
    log();

    // 6. Final pipeline status
    log("[6/6] Final Pipeline Status:");
    const status = getPipelineStatus({ state_path: statePath });
    log(
      `      Leads        : ${status.leads.total} total (${status.leads.replied} replied, ${status.leads.suppressed} suppressed)`
    );
    log(
      `      Emails       : ${status.emails.total} total (${status.emails.ready} ready, ${status.emails.blocked} blocked by STOP)`
    );
    log(
      `      Multichannel : ${status.multichannel_touches.total} touches (call script + LinkedIn DM)`
    );
    log(
      `      Daily Quota  : ${status.daily_quota.sent_today}/${status.daily_quota.cap} sent today (${status.daily_quota.remaining} remaining)`
    );
    log();
    log("Demo finished cleanly (temporary state removed).");
    log("Next step: connect `filon-mcp` to Claude Desktop, Claude Code, or Cursor via stdio.");
    log("Docs & Hosted Cloud (7-day free trial): https://filon.alta36.com");

    return {
      imported_leads: imported.added,
      skipped_duplicates:
        imported.skipped_duplicate_email + imported.skipped_duplicate_domain,
      bad_email_score: badAudit.score,
      bad_email_verdict: badAudit.verdict,
      good_email_score: goodAudit.score,
      good_email_verdict: goodAudit.verdict,
      outreach_plans: outreach.outreach_plans.length,
      multichannel_generated: outreach.multichannel_generated,
      dry_run_simulated: dryRun.simulated,
      unconfirmed_live_blocked: blockedLive.mode === "blocked" && !blockedLive.authorized,
      stop_suppressed: triage.auto_suppressed,
      final_suppressions: status.suppressions.total
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
