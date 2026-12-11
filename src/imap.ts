import { ImapFlow } from "imapflow";
import {
  addSuppression,
  generateId,
  loadState,
  normalizeEmail,
  saveState,
  type RecordedReply,
  type ReplyCategory
} from "./store.js";

export interface ReplyInput {
  email: string;
  subject?: string;
  body: string;
  received_at?: string;
}

export interface ImapConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  mailbox: string;
}

export interface ReplyClassification {
  category: ReplyCategory;
  reason: string;
  suppress: boolean;
}

export interface TriageRepliesResult {
  state_path: string;
  total_processed: number;
  newly_recorded: number;
  auto_suppressed: string[];
  breakdown: Record<ReplyCategory, number>;
  details: RecordedReply[];
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const BOUNCE_SENDER_REGEX = /^(?:mailer-daemon|postmaster|mail-daemon|bounce|noreply-dmarc)@/i;
const BOUNCE_BODY_REGEX =
  /\b(delivery status notification|undelivered mail|undeliverable|address not found|user unknown|mailbox unavailable|recipient address rejected|550\s+5\.1\.1|550\s+user|echec de remise|boite introuvable|message non remis|adresse introuvable|mail delivery failed)\b/i;

const STOP_REGEX =
  /\b(stop|unsubscribe|opt[- ]?out|remove me|take me off|do not contact|don't contact|dont contact|not interested|no thanks|no thank you|please remove|delete my data|gdpr|rgpd|cnil|desinscri\w*|desabonn\w*|ne plus me contacter|ne plus recevoir|retirer de votre liste|retirez[- ]moi|supprimez mes donnees|pas interesse\w*|non merci|merci de ne plus|arretez de m[' ]ecrire|ne m[' ]ecrivez plus|merci de me retirer)\b/i;

const OOO_REGEX =
  /\b(out of office|ooo|automatic reply|auto[- ]?reply|autoreply|on vacation|on leave|away from the office|returning on|reponse automatique|en conges?|en vacances|absent(?:e)? du|de retour le|indisponible jusqu|en deplacement|conge annuel|bureau ferme)\b/i;

const INTERESTED_REGEX =
  /\b(interested|sounds good|sounds great|let's talk|lets talk|let's chat|lets chat|book a call|happy to chat|tell me more|send me details|open to|available|schedule|demo|pricing quote|quote|yes please|interesse\w*|volontiers|avec plaisir|partant\w*|parlons[- ]en|appelez[- ]moi|on s[' ]appelle|disponible|creneau\w*|devis|en savoir plus|envoyez[- ]moi|bonne idee|ca m[' ]interesse|oui pour|on peut echanger|prenez contact)\b/i;

const QUESTION_REGEX =
  /(\?|\b(?:how much|pricing|cost|how does|what is|can you|who are you|more info|details|combien|tarif\w*|prix|comment|pourquoi|qui etes[- ]vous|pouvez[- ]vous|precisions?|fonctionnement)\b)/i;

export function classifyReply(input: ReplyInput): ReplyClassification {
  const emailNorm = normalizeEmail(input.email);
  const subjectNorm = normalizeText(input.subject ?? "");
  const bodyNorm = normalizeText(input.body ?? "");
  const combined = `${subjectNorm}\n${bodyNorm}`;

  if (BOUNCE_SENDER_REGEX.test(emailNorm) || BOUNCE_BODY_REGEX.test(combined)) {
    return {
      category: "bounce",
      reason: "Delivery failure notification or mailer-daemon sender detected.",
      suppress: false
    };
  }

  if (STOP_REGEX.test(combined)) {
    return {
      category: "STOP",
      reason: "Explicit opt-out, STOP, or decline detected.",
      suppress: true
    };
  }

  if (OOO_REGEX.test(combined)) {
    return {
      category: "out_of_office",
      reason: "Out-of-office or automatic reply detected.",
      suppress: false
    };
  }

  if (INTERESTED_REGEX.test(combined)) {
    return {
      category: "interested",
      reason: "Positive buying signal or call/info request detected.",
      suppress: false
    };
  }

  if (QUESTION_REGEX.test(combined)) {
    return {
      category: "question",
      reason: "Question or clarification request detected.",
      suppress: false
    };
  }

  return {
    category: "question",
    reason: "Human reply requiring review (defaulted to question).",
    suppress: false
  };
}

export function readImapConfig(env: NodeJS.ProcessEnv = process.env): ImapConfig {
  const host = env.FILON_IMAP_HOST?.trim() ?? "";
  const port = Number.parseInt(env.FILON_IMAP_PORT ?? "993", 10);
  const secure = env.FILON_IMAP_SECURE?.trim().toLowerCase() !== "false";
  const user = env.FILON_IMAP_USER?.trim() ?? "";
  const pass = env.FILON_IMAP_PASS?.trim() ?? "";
  const mailbox = env.FILON_IMAP_MAILBOX?.trim() || "INBOX";

  const missing: string[] = [];
  if (!host) missing.push("FILON_IMAP_HOST");
  if (!user) missing.push("FILON_IMAP_USER");
  if (!pass) missing.push("FILON_IMAP_PASS");

  if (missing.length > 0) {
    throw new Error(
      `Incomplete IMAP configuration. Set these environment variables in .env: ${missing.join(", ")}.`
    );
  }

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 993,
    secure,
    user,
    pass,
    mailbox
  };
}

function extractPlainBodyFromSource(source: Buffer | undefined): string {
  if (!source || source.length === 0) {
    return "";
  }
  const raw = source.toString("utf8");
  const idx = raw.indexOf("\r\n\r\n");
  const body = idx >= 0 ? raw.slice(idx + 4) : raw;
  return body
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

export async function fetchRepliesFromImap(options?: {
  since_days?: number;
  limit?: number;
}): Promise<ReplyInput[]> {
  const config = readImapConfig();
  const sinceDays = options?.since_days ?? 7;
  const limit = options?.limit ?? 50;

  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass
    },
    logger: false
  });

  await client.connect();
  const results: ReplyInput[] = [];

  try {
    const lock = await client.getMailboxLock(config.mailbox);
    try {
      const sinceDate = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
      const uids = await client.search({ since: sinceDate }, { uid: true });
      const selected = Array.isArray(uids) ? uids.slice(-limit) : [];

      if (selected.length > 0) {
        for await (const msg of client.fetch(
          selected,
          { envelope: true, source: true, internalDate: true },
          { uid: true }
        )) {
          const sender = msg.envelope?.from?.[0]?.address;
          if (!sender) continue;
          const receivedAt =
            msg.internalDate instanceof Date
              ? msg.internalDate.toISOString()
              : new Date().toISOString();
          results.push({
            email: sender,
            subject: msg.envelope?.subject ?? "",
            body: extractPlainBodyFromSource(msg.source),
            received_at: receivedAt
          });
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }

  return results;
}

export async function triageReplies(options: {
  replies?: ReplyInput[];
  fetch_imap?: boolean;
  since_days?: number;
  limit?: number;
  suppress_domain_on_stop?: boolean;
  state_path?: string;
}): Promise<TriageRepliesResult> {
  const entries: Array<{ input: ReplyInput; source: "manual" | "imap" }> = [];

  if (Array.isArray(options.replies)) {
    for (const reply of options.replies) {
      entries.push({ input: reply, source: "manual" });
    }
  }

  if (options.fetch_imap) {
    const imapReplies = await fetchRepliesFromImap({
      since_days: options.since_days,
      limit: options.limit
    });
    for (const reply of imapReplies) {
      entries.push({ input: reply, source: "imap" });
    }
  }

  if (entries.length === 0) {
    throw new Error(
      "No replies provided. Pass a 'replies' array or set 'fetch_imap: true' with valid IMAP credentials."
    );
  }

  const state = loadState(options.state_path);
  const breakdown: Record<ReplyCategory, number> = {
    STOP: 0,
    out_of_office: 0,
    bounce: 0,
    interested: 0,
    question: 0
  };
  const autoSuppressed: string[] = [];
  const details: RecordedReply[] = [];
  let newlyRecorded = 0;

  for (const { input, source } of entries) {
    const emailNorm = normalizeEmail(input.email);
    const subject = (input.subject ?? "").trim();
    const snippet = input.body.trim().slice(0, 400);
    const classification = classifyReply(input);

    const lead = state.leads.find((item) => normalizeEmail(item.email) === emailNorm);
    const id = generateId("rep", `${emailNorm}|${subject}|${snippet}`);

    const record: RecordedReply = {
      id,
      email: emailNorm,
      lead_id: lead?.id,
      subject,
      snippet,
      category: classification.category,
      reason: classification.reason,
      received_at: input.received_at ?? new Date().toISOString(),
      source
    };

    const alreadyRecorded = state.replies.some((item) => item.id === id);
    if (!alreadyRecorded) {
      state.replies.push(record);
      newlyRecorded += 1;
    }

    breakdown[classification.category] += 1;
    details.push(record);

    if (classification.suppress) {
      addSuppression(
        state,
        emailNorm,
        `STOP reply (${subject || "no subject"})`,
        options.suppress_domain_on_stop ?? false
      );
      if (!autoSuppressed.includes(emailNorm)) {
        autoSuppressed.push(emailNorm);
      }
    } else if (lead && lead.status !== "suppressed") {
      lead.status = "replied";
    }
  }

  const savedPath = saveState(state, options.state_path);

  return {
    state_path: savedPath,
    total_processed: details.length,
    newly_recorded: newlyRecorded,
    auto_suppressed: autoSuppressed,
    breakdown,
    details
  };
}
