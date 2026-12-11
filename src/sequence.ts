import {
  generateId,
  isSuppressed,
  loadState,
  normalizeEmail,
  saveState,
  type CallScript20s,
  type Lead,
  type LinkedInDmDraft,
  type MultichannelTouch,
  type OutreachApproach,
  type PreparedEmail,
  type SequenceStep
} from "./store.js";

export const OUTREACH_APPROACHES: readonly OutreachApproach[] = [
  "dated_signal",
  "peer_benchmark",
  "operational_friction",
  "direct_question"
] as const;

export interface StepTemplate {
  step: SequenceStep;
  subject: string;
  body: string;
}

export interface CopyAuditResult {
  step: SequenceStep;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  verdict: "pass" | "needs_rewrite" | "blocked";
  word_count: number;
  subject_length: number;
  links_detected: string[];
  em_dashes_detected: number;
  ai_slop_hits: string[];
  has_opt_out: boolean;
  has_concrete_fact: boolean;
  opener_fingerprint: string;
  duplicate_opener_detected: boolean;
  errors: string[];
  warnings: string[];
  rewrite_hints: string[];
}

export interface OutreachEmailPreview {
  id: string;
  lead_id: string;
  recipient: string;
  company?: string;
  step: SequenceStep;
  approach: OutreachApproach;
  subject: string;
  body: string;
  word_count: number;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  status: "ready" | "blocked";
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface LeadOutreachPlan {
  lead_id: string;
  recipient: string;
  company?: string;
  role?: string;
  approach: OutreachApproach;
  emails: OutreachEmailPreview[];
  call_script_20s?: CallScript20s;
  linkedin_dm?: LinkedInDmDraft;
}

export interface PrepareOutreachResult {
  state_path: string;
  total_leads: number;
  total_emails: number;
  ready_emails: number;
  blocked_emails: number;
  multichannel_generated: number;
  approach_distribution: Record<OutreachApproach, number>;
  hook_variety: {
    unique_openers: number;
    total_e1_emails: number;
    variety_ratio: number;
    duplicate_openers: string[];
  };
  human_approval_required: string;
  outreach_plans: LeadOutreachPlan[];
}

const WORD_LIMITS: Record<SequenceStep, { min: number; recommended: number; max: number }> = {
  E1: { min: 15, recommended: 120, max: 160 },
  R1: { min: 10, recommended: 95, max: 130 },
  R2: { min: 10, recommended: 80, max: 110 }
};

const OPT_OUT_REGEX =
  /\b(stop|opt[- ]?out|unsubscribe|no longer wish|remove me|reply stop|not relevant|let me know if (?:this )?(?:isn't|is not) relevant|tell me if not relevant|desinscri\w*|desabonn\w*|ne plus (?:me )?contact\w*|ne plus recevoir|retirer de (?:ma|notre|la) liste|plus de messages?|repondez stop)\b/i;

const LINK_PROTOCOL_REGEX = /\b(?:https?:\/\/|www\.)[^\s<>()]+/gi;
const LINK_MARKDOWN_REGEX = /\[[^\]]+\]\([^)]+\)/g;
const BARE_DOMAIN_REGEX =
  /(?<![@\w.-])\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|fr|io|co|net|org|eu|ai|app|dev|be|ch|ca|uk|de)(?:\/[^\s<>()]*)?/gi;

const DASH_TYPOGRAPHY_REGEX = /[\u2014\u2013]/g;

const CONCRETE_FACT_REGEX =
  /(?:\b(?:202[4-9]|q[1-4]|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|last month|this quarter|last week|hiring|raised|launched|opened|expanded|acquired)\b|\b\d+(?:[.,]\d+)?\s*(?:%|k|m|x|weeks?|months?|days?|hrs?|hours?|meetings?|leads?|reps?|clinics?|brokers?|offices?|semaines?|mois|jours|rdv)\b)/i;

const AI_SLOP_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "I hope this email finds you well", regex: /\bhope this (?:email|message|note) finds you well\b/i },
  { label: "Hope you're doing well", regex: /\bhope you(?:'re| are) doing well\b/i },
  { label: "I came across your profile", regex: /\bcame across your (?:profile|company|website|linkedin)\b/i },
  { label: "Noticed your impressive", regex: /\bnoticed your impressive\b/i },
  { label: "Just reaching out / touching base", regex: /\b(?:just reaching out|touching base|just circling back|bumping this to the top)\b/i },
  { label: "Quick 15-minute chat", regex: /\b(?:quick\s+)?15[- ]?min(?:ute)?\s+(?:chat|call|intro)\b/i },
  { label: "Pick your brain", regex: /\bpick your brain\b/i },
  { label: "Synergies", regex: /\bsynerg(?:y|ies)\b/i },
  { label: "Game-changer / revolutionize", regex: /\b(?:game[- ]changer|revolutioniz(?:e|ing)|revolutionner)\b/i },
  { label: "Unlock / supercharge / elevate growth", regex: /\b(?:unlock growth|supercharge your|elevate your|booster votre croissance)\b/i },
  { label: "In today's fast-paced world", regex: /\bin today'?s fast[- ]paced\b/i },
  { label: "Delve into / leverage AI", regex: /\b(?:delve into|leverage ai|seamless integration|best[- ]in[- ]class|cutting[- ]edge|thought leader)\b/i },
  { label: "Would love to connect / hop on a call", regex: /\b(?:would love to connect|hop on a quick call)\b/i },
  { label: "Je me permets de vous contacter", regex: /\bje me permets de vous contacter\b/i },
  { label: "J'espere que vous allez bien", regex: /\bj[' ]espere que vous allez bien\b/i },
  { label: "Solutions innovantes / ere de l'IA", regex: /\b(?:solutions? innovantes?|a l[' ]ere de l[' ]ia)\b/i }
];

function stripAccents(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function detectLinks(text: string): string[] {
  const found = new Set<string>();

  for (const match of text.match(LINK_MARKDOWN_REGEX) ?? []) {
    found.add(match);
  }
  for (const match of text.match(LINK_PROTOCOL_REGEX) ?? []) {
    found.add(match);
  }

  // Strip markdown links, protocol URLs, and email addresses before checking bare domain links
  const withoutKnown = text
    .replace(LINK_MARKDOWN_REGEX, " ")
    .replace(LINK_PROTOCOL_REGEX, " ")
    .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, " ");
  for (const match of withoutKnown.match(BARE_DOMAIN_REGEX) ?? []) {
    found.add(match);
  }

  return Array.from(found);
}

export function extractOpenerFingerprint(body: string): string {
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let candidate = lines[0] ?? "";
  // Skip standalone greeting line like "Hi Sarah," or "Bonjour Marc,"
  if (
    lines.length > 1 &&
    /^(?:hi|hello|hey|dear|bonjour|salut|bonsoir)\b/i.test(stripAccents(candidate)) &&
    countWords(candidate) <= 4
  ) {
    candidate = lines[1];
  }

  const normalized = stripAccents(candidate)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized.split(" ").slice(0, 6).join(" ");
}

export function renderTemplate(text: string, lead: Lead): string {
  const variables: Record<string, string> = {
    email: lead.email,
    domain: lead.domain,
    domaine: lead.domain,
    first_name: lead.first_name ?? "",
    prenom: lead.first_name ?? "",
    last_name: lead.last_name ?? "",
    nom: lead.last_name ?? "",
    company: lead.company ?? "",
    entreprise: lead.company ?? "",
    role: lead.role ?? "",
    poste: lead.role ?? "",
    signal: lead.signal ?? lead.notes ?? "",
    notes: lead.notes ?? lead.signal ?? ""
  };

  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const normalizedKey = key.toLowerCase();
    if (normalizedKey in variables && variables[normalizedKey].length > 0) {
      return variables[normalizedKey];
    }
    return match;
  });
}

export function auditCopy(params: {
  step?: SequenceStep;
  subject: string;
  body: string;
  other_bodies?: string[];
}): CopyAuditResult {
  const step: SequenceStep = params.step ?? "E1";
  const subject = params.subject.trim();
  const body = params.body.trim();
  const normalizedCombined = stripAccents(`${subject}\n${body}`);
  const wordCount = countWords(body);
  const limits = WORD_LIMITS[step];

  const errors: string[] = [];
  const warnings: string[] = [];
  const rewriteHints: string[] = [];
  let score = 100;

  // Subject checks
  if (!subject) {
    errors.push("Subject line is empty.");
    score -= 25;
  } else {
    if (subject.length > 100) {
      errors.push(`Subject is too long (${subject.length} chars, max 100).`);
      score -= 15;
    } else if (subject.length > 65) {
      warnings.push(`Subject is slightly long (${subject.length} chars, aim for <= 65).`);
      rewriteHints.push("Trim the subject line under 55 characters so it does not truncate on mobile.");
      score -= 5;
    }

    if (subject.length >= 6 && subject === subject.toUpperCase() && /[A-Z]/.test(subject)) {
      errors.push("All-caps subject line triggers spam filters.");
      score -= 20;
    }

    if (/!{2,}|\?{2,}/.test(subject)) {
      warnings.push("Excessive punctuation in subject line.");
      score -= 5;
    }

    if (step === "E1" && /^re:\s*/i.test(subject)) {
      errors.push("Fake 'Re:' prefix in E1 subject hurts trust and deliverability.");
      rewriteHints.push("Remove the fake 'Re:' prefix and use a plain, specific 3-6 word subject.");
      score -= 20;
    }
  }

  // Body length checks
  if (!body) {
    errors.push("Email body is empty.");
    score -= 40;
  } else {
    if (wordCount < limits.min) {
      errors.push(`Body too short for ${step} (${wordCount} words, min ${limits.min}).`);
      score -= 15;
    }
    if (wordCount > limits.max) {
      errors.push(`Body too long for ${step} (${wordCount} words, max ${limits.max}).`);
      rewriteHints.push(`Cut filler and keep ${step} under ${limits.recommended} words.`);
      score -= 20;
    } else if (wordCount > limits.recommended) {
      warnings.push(`Body slightly long for ${step} (${wordCount} words, ideal <= ${limits.recommended}).`);
      rewriteHints.push(`Tighten the middle paragraph to stay under ${limits.recommended} words.`);
      score -= 6;
    }
  }

  // Unresolved template variables
  const unresolved = Array.from(
    new Set([
      ...(subject.match(/\{\{[^}]+\}\}/g) ?? []),
      ...(body.match(/\{\{[^}]+\}\}/g) ?? [])
    ])
  );
  if (unresolved.length > 0) {
    errors.push(`Unresolved template variable(s): ${unresolved.join(", ")}.`);
    rewriteHints.push("Populate missing lead fields or remove unresolved {{...}} placeholders.");
    score -= 25;
  }

  // Links check (hard block in E1)
  const linksDetected = detectLinks(`${subject}\n${body}`);
  if (step === "E1" && linksDetected.length > 0) {
    errors.push(`Link forbidden in E1 (${linksDetected.join(", ")}). Remove all URLs from the first touch.`);
    rewriteHints.push("Strip all links and calendar URLs from E1 to protect primary inbox placement.");
    score -= 25;
  } else if (step !== "E1" && linksDetected.length > 1) {
    warnings.push(`Multiple links detected in ${step} (${linksDetected.length}). Keep at most one link.`);
    score -= 8;
  }

  // Em-dash / en-dash check (AI typography tell)
  const dashMatches = `${subject}\n${body}`.match(DASH_TYPOGRAPHY_REGEX) ?? [];
  const emDashesDetected = dashMatches.length;
  if (emDashesDetected > 0) {
    errors.push(`AI typography tell detected: ${emDashesDetected} em-dash/en-dash character(s). Replace with commas, colons, or periods.`);
    rewriteHints.push("Replace em-dashes/en-dashes with plain periods or commas.");
    score -= Math.min(20, emDashesDetected * 10);
  }

  // AI slop phrasing check
  const aiSlopHits: string[] = [];
  for (const pattern of AI_SLOP_PATTERNS) {
    if (pattern.regex.test(normalizedCombined)) {
      aiSlopHits.push(pattern.label);
    }
  }
  if (aiSlopHits.length > 0) {
    errors.push(`Generic AI slop phrasing detected: ${aiSlopHits.join("; ")}.`);
    rewriteHints.push("Delete generic AI openers and buzzwords; lead directly with one specific, verifiable fact.");
    score -= Math.min(35, aiSlopHits.length * 15);
  }

  // Mandatory STOP / opt-out line
  const hasOptOut = body.length > 0 && OPT_OUT_REGEX.test(stripAccents(body));
  if (body.length > 0 && !hasOptOut) {
    errors.push("Missing opt-out / STOP line (e.g. 'Reply STOP if you prefer not to hear from me.').");
    rewriteHints.push("Add a single plain-text opt-out line at the bottom (e.g. 'Reply STOP to opt out.').");
    score -= 20;
  }

  // Concrete / dated fact check
  const hasConcreteFact = CONCRETE_FACT_REGEX.test(normalizedCombined);
  if (step === "E1" && body.length > 0 && !hasConcreteFact) {
    warnings.push("No dated fact, metric, or concrete trigger detected in E1.");
    rewriteHints.push("Anchor your first line on a dated company fact, hiring trigger, or concrete peer number.");
    score -= 10;
  }

  // Hook variety check against other emails in a batch
  const openerFingerprint = extractOpenerFingerprint(body);
  let duplicateOpenerDetected = false;
  if (openerFingerprint.length > 0 && Array.isArray(params.other_bodies) && params.other_bodies.length > 0) {
    const otherFingerprints = new Set(params.other_bodies.map(extractOpenerFingerprint).filter(Boolean));
    if (otherFingerprints.has(openerFingerprint)) {
      duplicateOpenerDetected = true;
      warnings.push(`Repeated opening hook detected across batch ('${openerFingerprint}...').`);
      rewriteHints.push("Rotate opening angles across leads so your batch does not look copy-pasted.");
      score -= 10;
    }
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade: CopyAuditResult["grade"] =
    finalScore >= 90 ? "A" : finalScore >= 80 ? "B" : finalScore >= 65 ? "C" : finalScore >= 50 ? "D" : "F";
  const verdict: CopyAuditResult["verdict"] =
    errors.length > 0 ? "blocked" : warnings.length > 0 || finalScore < 80 ? "needs_rewrite" : "pass";

  return {
    step,
    score: finalScore,
    grade,
    verdict,
    word_count: wordCount,
    subject_length: subject.length,
    links_detected: linksDetected,
    em_dashes_detected: emDashesDetected,
    ai_slop_hits: aiSlopHits,
    has_opt_out: hasOptOut,
    has_concrete_fact: hasConcreteFact,
    opener_fingerprint: openerFingerprint,
    duplicate_opener_detected: duplicateOpenerDetected,
    errors,
    warnings,
    rewrite_hints: Array.from(new Set(rewriteHints))
  };
}

function possessive(name: string): string {
  return name.endsWith("s") || name.endsWith("S") ? `${name}'` : `${name}'s`;
}

function formatSignalClause(company: string, rawFact: string): string {
  const fact = rawFact.trim().replace(/[.]+$/, "");
  if (/^(?:opened|hired|launched|raised|expanded|acquired|signed|added|grew|closed)\b/i.test(fact)) {
    return `${company} ${fact}`;
  }
  return fact;
}

function truncateAtWordBoundary(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > 12 ? sliced.slice(0, lastSpace) : sliced).replace(/[,;:.!?-]+$/, "");
}

function buildAutoE1Draft(params: {
  lead: Lead;
  approach: OutreachApproach;
  offerSummary: string;
  senderName: string;
}): { subject: string; body: string } {
  const firstName = params.lead.first_name || "there";
  const company = params.lead.company || params.lead.domain || "your team";
  const role = params.lead.role || "operations";
  const rawFact = params.lead.signal || params.lead.notes || `your Q4 expansion at ${company}`;
  const factClause = formatSignalClause(company, rawFact);
  const offer = params.offerSummary.trim();
  const sender = params.senderName.trim();

  if (params.approach === "dated_signal") {
    return {
      subject: truncateAtWordBoundary(`${company}: ${rawFact}`, 52),
      body: [
        `Hi ${firstName},`,
        "",
        `Saw that ${factClause}. When teams hit that stage, ${offer.charAt(0).toLowerCase()}${offer.slice(1)} usually becomes a bottleneck within 30 days.`,
        "",
        `Worth a quick 2-line exchange to see if this is on your radar at ${company} this quarter?`,
        "",
        `${sender}`,
        "Reply STOP to opt out."
      ].join("\n")
    };
  }

  if (params.approach === "peer_benchmark") {
    return {
      subject: `Outbound benchmark for ${company}`,
      body: [
        `Hi ${firstName},`,
        "",
        `Two peer B2B teams in your space recently moved from generic blasts to signal-based outreach and booked 10+ qualified meetings/month without burning domains.`,
        "",
        `Given that ${factClause}, we help teams like ${company} with ${offer.charAt(0).toLowerCase()}${offer.slice(1)}.`,
        "",
        `Open to seeing the exact 3-step teardown?`,
        "",
        `${sender}`,
        "Reply STOP if not relevant."
      ].join("\n")
    };
  }

  if (params.approach === "operational_friction") {
    return {
      subject: `Quick question on ${company} pipeline`,
      body: [
        `Hi ${firstName},`,
        "",
        `Most ${role} leaders I speak with lose 6+ hours/week sorting low-intent leads and policing generic templates right after ${factClause}.`,
        "",
        `We focus strictly on ${offer.charAt(0).toLowerCase()}${offer.slice(1)} with hard daily caps and human review.`,
        "",
        `Is pipeline consistency a Q4 priority at ${company}, or already solved internally?`,
        "",
        `${sender}`,
        "Reply STOP to opt out."
      ].join("\n")
    };
  }

  return {
    subject: `${company}: quick Q4 question`,
    body: [
      `Hi ${firstName},`,
      "",
      `Noticed that ${factClause}. Quick direct question: who owns ${offer.charAt(0).toLowerCase()}${offer.slice(1)} at ${company} right now?`,
      "",
      `If it is you, happy to share 2 concrete examples from comparable teams this month.`,
      "",
      `${sender}`,
      "Reply STOP to opt out."
    ].join("\n")
  };
}

export function buildCallScript20s(params: {
  lead: Lead;
  approach: OutreachApproach;
  offerSummary: string;
  senderName: string;
}): CallScript20s {
  const firstName = params.lead.first_name || "there";
  const company = params.lead.company || params.lead.domain || "your team";
  const rawFact = params.lead.signal || params.lead.notes || `your recent growth at ${company}`;
  const factClause = formatSignalClause(company, rawFact);
  const offer = params.offerSummary.trim();
  const sender = params.senderName.trim();

  const contextByApproach: Record<OutreachApproach, string> = {
    dated_signal: `I saw that ${factClause} and noticed teams at this point usually tighten ${offer.toLowerCase()}.`,
    peer_benchmark: `We just helped two comparable B2B teams book 10+ meetings/month by fixing ${offer.toLowerCase()}.`,
    operational_friction: `Leaders in your role tell us they lose half a day a week on manual prospecting right after ${factClause}.`,
    direct_question: `Calling directly because ${factClause}: I wanted to check who handles ${offer.toLowerCase()} at ${company}.`
  };

  return {
    opener: `Hi ${firstName}, it is ${sender}. Caught you out of the blue; do you have 20 seconds so I can tell you why I called?`,
    context: contextByApproach[params.approach],
    question: `How are you handling that at ${company} this quarter, or is it already locked down?`,
    objection_pivot: `Totally fair. Want me to send a 4-line summary with zero attachments so you can reply yes or no when you have a minute?`,
    estimated_seconds: 20
  };
}

export function buildLinkedInDm(params: {
  lead: Lead;
  approach: OutreachApproach;
  offerSummary: string;
}): LinkedInDmDraft {
  const firstName = params.lead.first_name || "there";
  const company = params.lead.company || params.lead.domain || "your team";
  const rawFact = params.lead.signal || params.lead.notes || `your recent expansion at ${company}`;
  const factClause = formatSignalClause(company, rawFact);

  const rawByApproach: Record<OutreachApproach, string> = {
    dated_signal: `Hi ${firstName}, saw that ${factClause}. Sent a short note by email on how teams at ${possessive(company)} stage keep outbound sharp without spam. Worth comparing notes?`,
    peer_benchmark: `Hi ${firstName}, we have been sharing a 3-step outbound teardown with peer B2B teams around ${possessive(company)} size. Happy to send the short version here if useful.`,
    operational_friction: `Hi ${firstName}, quick question after seeing ${factClause}: is pipeline generation at ${company} mostly inbound right now or are you running outbound too?`,
    direct_question: `Hi ${firstName}, quick note after seeing ${factClause}. Are you the right person for ${params.offerSummary.toLowerCase()}, or should I reach out to someone else on the team?`
  };

  const note = rawByApproach[params.approach].replace(DASH_TYPOGRAPHY_REGEX, ",").slice(0, 260).trim();
  return {
    note,
    char_count: note.length
  };
}

export function prepareOutreach(options: {
  steps?: StepTemplate[];
  offer_summary?: string;
  sender_name?: string;
  approaches?: OutreachApproach[];
  include_multichannel?: boolean;
  lead_emails?: string[];
  limit?: number;
  state_path?: string;
}): PrepareOutreachResult {
  const hasSteps = Array.isArray(options.steps) && options.steps.length > 0;
  const offerSummary =
    options.offer_summary?.trim() || "signal-based B2B outbound with strict deliverability guardrails";
  const senderName = options.sender_name?.trim() || process.env.FILON_FROM_NAME?.trim() || "Alex";
  const includeMultichannel = options.include_multichannel ?? true;
  const approachPool: OutreachApproach[] =
    options.approaches && options.approaches.length > 0
      ? options.approaches
      : [...OUTREACH_APPROACHES];

  const state = loadState(options.state_path);
  let targets = state.leads;

  if (options.lead_emails && options.lead_emails.length > 0) {
    const filter = new Set(options.lead_emails.map(normalizeEmail));
    targets = targets.filter((lead) => filter.has(normalizeEmail(lead.email)));
  } else {
    targets = targets.filter((lead) => lead.status !== "suppressed");
  }

  if (typeof options.limit === "number" && options.limit > 0) {
    targets = targets.slice(0, options.limit);
  }

  if (targets.length === 0) {
    throw new Error("No eligible leads found. Import leads first with filon_import_leads.");
  }

  const approachDistribution: Record<OutreachApproach, number> = {
    dated_signal: 0,
    peer_benchmark: 0,
    operational_friction: 0,
    direct_question: 0
  };

  const outreachPlans: LeadOutreachPlan[] = [];
  const e1OpenersSeen = new Map<string, number>();
  let totalEmails = 0;
  let readyEmails = 0;
  let blockedEmails = 0;
  let multichannelGenerated = 0;

  for (let idx = 0; idx < targets.length; idx += 1) {
    const lead = targets[idx];
    const approach = approachPool[idx % approachPool.length];
    approachDistribution[approach] += 1;

    const suppressed = lead.status === "suppressed" || isSuppressed(state, lead.email, lead.domain);
    const stepsForLead: StepTemplate[] = hasSteps
      ? options.steps!
      : [
          {
            step: "E1",
            ...buildAutoE1Draft({
              lead,
              approach,
              offerSummary,
              senderName
            })
          }
        ];

    const emailPreviews: OutreachEmailPreview[] = [];

    for (const template of stepsForLead) {
      const renderedSubject = renderTemplate(template.subject, lead).trim();
      const renderedBody = renderTemplate(template.body, lead).trim();
      const audit = auditCopy({
        step: template.step,
        subject: renderedSubject,
        body: renderedBody
      });

      const errors = [...audit.errors];
      const warnings = [...audit.warnings];

      if (template.step === "E1" && audit.opener_fingerprint) {
        const prevCount = e1OpenersSeen.get(audit.opener_fingerprint) ?? 0;
        if (prevCount >= 1) {
          warnings.push(
            `Repeated E1 opener across batch ('${audit.opener_fingerprint}...'). Vary your first line.`
          );
        }
        e1OpenersSeen.set(audit.opener_fingerprint, prevCount + 1);
      }

      if (suppressed) {
        errors.unshift("Lead is on the local suppression list.");
      }

      if (template.step === "R1" || template.step === "R2") {
        const previousStep: SequenceStep = template.step === "R1" ? "E1" : "R1";
        const previousSent = state.emails.some(
          (mail) =>
            mail.lead_id === lead.id && mail.step === previousStep && mail.status === "sent"
        );
        if (!previousSent) {
          warnings.push(
            `Previous step ${previousStep} has not been sent to this lead yet (check ordering before sending).`
          );
        }
      }

      const id = generateId("eml", `${lead.id}:${template.step}`);
      const existingIndex = state.emails.findIndex((mail) => mail.id === id);
      const alreadySent = existingIndex >= 0 && state.emails[existingIndex].status === "sent";

      totalEmails += 1;

      if (alreadySent) {
        warnings.push(`Step ${template.step} was already sent to this lead.`);
        emailPreviews.push({
          id,
          lead_id: lead.id,
          recipient: lead.email,
          company: lead.company,
          step: template.step,
          approach,
          subject: renderedSubject,
          body: renderedBody,
          word_count: audit.word_count,
          score: audit.score,
          grade: audit.grade,
          status: "blocked",
          valid: false,
          errors: ["This sequence step was already sent to this lead."],
          warnings
        });
        blockedEmails += 1;
        continue;
      }

      const valid = errors.length === 0;
      const status: "ready" | "blocked" = valid ? "ready" : "blocked";

      const record: PreparedEmail = {
        id,
        lead_id: lead.id,
        email: lead.email,
        step: template.step,
        approach,
        subject: renderedSubject,
        body: renderedBody,
        score: audit.score,
        status,
        errors,
        warnings,
        prepared_at: new Date().toISOString()
      };

      if (existingIndex >= 0) {
        state.emails[existingIndex] = record;
      } else {
        state.emails.push(record);
      }

      if (valid) {
        readyEmails += 1;
        if (lead.status === "imported") {
          lead.status = "ready";
        }
      } else {
        blockedEmails += 1;
      }

      emailPreviews.push({
        id,
        lead_id: lead.id,
        recipient: lead.email,
        company: lead.company,
        step: template.step,
        approach,
        subject: renderedSubject,
        body: renderedBody,
        word_count: audit.word_count,
        score: audit.score,
        grade: audit.grade,
        status,
        valid,
        errors,
        warnings
      });
    }

    let callScript: CallScript20s | undefined;
    let linkedinDm: LinkedInDmDraft | undefined;

    if (includeMultichannel && !suppressed) {
      callScript = buildCallScript20s({ lead, approach, offerSummary, senderName });
      linkedinDm = buildLinkedInDm({ lead, approach, offerSummary });
      const touch: MultichannelTouch = {
        lead_id: lead.id,
        email: lead.email,
        company: lead.company,
        approach,
        call_script_20s: callScript,
        linkedin_dm: linkedinDm,
        prepared_at: new Date().toISOString()
      };
      const touchIdx = state.touches.findIndex((t) => t.lead_id === lead.id);
      if (touchIdx >= 0) {
        state.touches[touchIdx] = touch;
      } else {
        state.touches.push(touch);
      }
      multichannelGenerated += 1;
    }

    outreachPlans.push({
      lead_id: lead.id,
      recipient: lead.email,
      company: lead.company,
      role: lead.role,
      approach,
      emails: emailPreviews,
      call_script_20s: callScript,
      linkedin_dm: linkedinDm
    });
  }

  const totalE1 = Array.from(e1OpenersSeen.values()).reduce((sum, count) => sum + count, 0);
  const uniqueOpeners = e1OpenersSeen.size;
  const duplicateOpeners = Array.from(e1OpenersSeen.entries())
    .filter(([, count]) => count > 1)
    .map(([opener]) => opener);

  const savedPath = saveState(state, options.state_path);

  return {
    state_path: savedPath,
    total_leads: targets.length,
    total_emails: totalEmails,
    ready_emails: readyEmails,
    blocked_emails: blockedEmails,
    multichannel_generated: multichannelGenerated,
    approach_distribution: approachDistribution,
    hook_variety: {
      unique_openers: uniqueOpeners,
      total_e1_emails: totalE1,
      variety_ratio: totalE1 > 0 ? Number((uniqueOpeners / totalE1).toFixed(2)) : 1,
      duplicate_openers: duplicateOpeners
    },
    human_approval_required:
      "Review every rendered email, call script, and LinkedIn DM above before calling filon_send_batch (dry_run: true by default, then dry_run: false with confirm: true).",
    outreach_plans: outreachPlans
  };
}
