import nodemailer from "nodemailer";
import {
  getDailySendCap,
  getTodayIsoDate,
  isSuppressed,
  loadState,
  resolveStatePath,
  saveState,
  type PreparedEmail,
  type SequenceStep
} from "./store.js";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName?: string;
  fromEmail: string;
  replyTo?: string;
}

export interface SmtpMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
}

export type SmtpSendFn = (message: SmtpMessage) => Promise<{ messageId: string }>;

export interface BatchSendDetail {
  email_id: string;
  recipient: string;
  step: SequenceStep;
  subject: string;
  status: "simulated" | "sent" | "skipped_suppressed" | "skipped_quota" | "error";
  message_id?: string;
  reason?: string;
}

export interface BatchSendResult {
  state_path: string;
  mode: "dry_run" | "live" | "blocked";
  authorized: boolean;
  message: string;
  daily_quota: {
    date: string;
    cap: number;
    sent_before: number;
    sent_after: number;
    remaining: number;
  };
  simulated: number;
  sent: number;
  skipped_suppressed: number;
  skipped_quota: number;
  errors: number;
  details: BatchSendDetail[];
}

export function readSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig {
  const host = env.FILON_SMTP_HOST?.trim() ?? "";
  const port = Number.parseInt(env.FILON_SMTP_PORT ?? "587", 10);
  const secure = env.FILON_SMTP_SECURE?.trim().toLowerCase() === "true" || port === 465;
  const user = env.FILON_SMTP_USER?.trim() ?? "";
  const pass = env.FILON_SMTP_PASS?.trim() ?? "";
  const fromName = env.FILON_FROM_NAME?.trim() || undefined;
  const fromEmail = env.FILON_FROM_EMAIL?.trim() || user;
  const replyTo = env.FILON_REPLY_TO?.trim() || fromEmail || undefined;

  const missing: string[] = [];
  if (!host) missing.push("FILON_SMTP_HOST");
  if (!user) missing.push("FILON_SMTP_USER");
  if (!pass) missing.push("FILON_SMTP_PASS");
  if (!fromEmail) missing.push("FILON_FROM_EMAIL");

  if (missing.length > 0) {
    throw new Error(
      `Incomplete SMTP configuration. Set these environment variables in .env: ${missing.join(", ")}.`
    );
  }

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure,
    user,
    pass,
    fromName,
    fromEmail,
    replyTo
  };
}

function formatSender(config: SmtpConfig): string {
  if (config.fromName) {
    const cleanName = config.fromName.replace(/["\r\n]/g, "");
    return `"${cleanName}" <${config.fromEmail}>`;
  }
  return config.fromEmail;
}

export function createNodemailerSendFn(config: SmtpConfig): SmtpSendFn {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass
    }
  });

  return async (message: SmtpMessage) => {
    const info = await transporter.sendMail({
      from: message.from,
      to: message.to,
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text
    });
    return { messageId: info.messageId };
  };
}

export async function sendBatch(options?: {
  step?: SequenceStep;
  email_ids?: string[];
  batch_limit?: number;
  dry_run?: boolean;
  confirm?: boolean;
  state_path?: string;
  date?: string;
  daily_cap?: number;
  sendFn?: SmtpSendFn;
}): Promise<BatchSendResult> {
  const dryRun = options?.dry_run ?? true;
  const confirm = options?.confirm ?? false;
  const today = options?.date ?? getTodayIsoDate();
  const cap = options?.daily_cap ?? getDailySendCap();

  const resolvedPath = resolveStatePath(options?.state_path);
  const state = loadState(resolvedPath);
  const sentBefore = state.sends_by_day[today] ?? 0;
  const initialRemaining = Math.max(0, cap - sentBefore);

  // Hard safety gate: refuse live sending unless confirm: true is passed explicitly
  if (!dryRun && !confirm) {
    return {
      state_path: resolvedPath,
      mode: "blocked",
      authorized: false,
      message:
        "Live send blocked: confirm: true is required after reviewing the outreach preview and dry_run output.",
      daily_quota: {
        date: today,
        cap,
        sent_before: sentBefore,
        sent_after: sentBefore,
        remaining: initialRemaining
      },
      simulated: 0,
      sent: 0,
      skipped_suppressed: 0,
      skipped_quota: 0,
      errors: 0,
      details: []
    };
  }

  let candidates: PreparedEmail[] = state.emails.filter((mail) => mail.status === "ready");
  if (options?.step) {
    candidates = candidates.filter((mail) => mail.step === options.step);
  }
  if (options?.email_ids && options.email_ids.length > 0) {
    const filter = new Set(options.email_ids);
    candidates = candidates.filter((mail) => filter.has(mail.id));
  }
  if (typeof options?.batch_limit === "number" && options.batch_limit > 0) {
    candidates = candidates.slice(0, options.batch_limit);
  }

  if (candidates.length === 0) {
    return {
      state_path: resolvedPath,
      mode: dryRun ? "dry_run" : "live",
      authorized: true,
      message: "No 'ready' emails match the selected filters.",
      daily_quota: {
        date: today,
        cap,
        sent_before: sentBefore,
        sent_after: sentBefore,
        remaining: initialRemaining
      },
      simulated: 0,
      sent: 0,
      skipped_suppressed: 0,
      skipped_quota: 0,
      errors: 0,
      details: []
    };
  }

  let sendFn: SmtpSendFn | undefined = options?.sendFn;
  let sender = "dry-run@local";
  let replyTo: string | undefined;

  if (!dryRun) {
    if (sendFn) {
      sender = process.env.FILON_FROM_EMAIL?.trim() || "sender@example.com";
      replyTo = process.env.FILON_REPLY_TO?.trim() || sender;
    } else {
      const config = readSmtpConfig();
      sender = formatSender(config);
      replyTo = config.replyTo;
      sendFn = createNodemailerSendFn(config);
    }
  }

  let remainingQuota = initialRemaining;
  let sent = 0;
  let simulated = 0;
  let skippedSuppressed = 0;
  let skippedQuota = 0;
  let errors = 0;
  const details: BatchSendDetail[] = [];

  for (const mail of candidates) {
    if (isSuppressed(state, mail.email)) {
      skippedSuppressed += 1;
      if (!dryRun) {
        mail.status = "blocked";
        if (!mail.errors.includes("Lead suppressed before send.")) {
          mail.errors.push("Lead suppressed before send.");
        }
      }
      details.push({
        email_id: mail.id,
        recipient: mail.email,
        step: mail.step,
        subject: mail.subject,
        status: "skipped_suppressed",
        reason: "Contact is on the local suppression list."
      });
      continue;
    }

    if (remainingQuota <= 0) {
      skippedQuota += 1;
      details.push({
        email_id: mail.id,
        recipient: mail.email,
        step: mail.step,
        subject: mail.subject,
        status: "skipped_quota",
        reason: `Daily send cap reached (${cap}/day).`
      });
      continue;
    }

    if (dryRun) {
      simulated += 1;
      remainingQuota -= 1;
      details.push({
        email_id: mail.id,
        recipient: mail.email,
        step: mail.step,
        subject: mail.subject,
        status: "simulated"
      });
      continue;
    }

    try {
      const smtpResult = await sendFn!({
        from: sender,
        to: mail.email,
        replyTo,
        subject: mail.subject,
        text: mail.body
      });
      mail.status = "sent";
      mail.sent_at = new Date().toISOString();
      mail.message_id = smtpResult.messageId;

      const lead = state.leads.find((item) => item.id === mail.lead_id);
      if (lead && lead.status !== "replied" && lead.status !== "suppressed") {
        lead.status = "sent";
      }

      sent += 1;
      remainingQuota -= 1;
      state.sends_by_day[today] = (state.sends_by_day[today] ?? 0) + 1;

      details.push({
        email_id: mail.id,
        recipient: mail.email,
        step: mail.step,
        subject: mail.subject,
        status: "sent",
        message_id: smtpResult.messageId
      });
    } catch (err) {
      errors += 1;
      const reason = err instanceof Error ? err.message : String(err);
      details.push({
        email_id: mail.id,
        recipient: mail.email,
        step: mail.step,
        subject: mail.subject,
        status: "error",
        reason
      });
    }
  }

  let finalPath = resolvedPath;
  if (!dryRun) {
    finalPath = saveState(state, resolvedPath);
  }

  const sentAfter = dryRun ? sentBefore : state.sends_by_day[today] ?? sentBefore;

  return {
    state_path: finalPath,
    mode: dryRun ? "dry_run" : "live",
    authorized: true,
    message: dryRun
      ? `Dry run complete: ${simulated} email(s) ready to send. Zero messages left your mailbox. To send live, call again with dry_run: false and confirm: true.`
      : `Live batch complete: ${sent} sent, ${errors} error(s), ${skippedSuppressed} suppressed, ${skippedQuota} capped by daily limit.`,
    daily_quota: {
      date: today,
      cap,
      sent_before: sentBefore,
      sent_after: sentAfter,
      remaining: Math.max(0, cap - sentAfter)
    },
    simulated,
    sent,
    skipped_suppressed: skippedSuppressed,
    skipped_quota: skippedQuota,
    errors,
    details
  };
}
