import nodemailer from 'nodemailer';
import type Database from 'better-sqlite3';
import { logAudit } from './security.ts';

export type NotificationDeliveryStatus =
  | 'NOT CONFIGURED'
  | 'FAILED'
  | 'ACCEPTED BY PROVIDER'
  | 'DELIVERED';

export interface OrderNotificationPayload {
  orderCode: string;
  productId: number;
  productTitle: string;
  amountInr: number;
  customerName: string;
  customerEmail: string;
  utrNumber: string;
  screenshotFilename: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  adminNote?: string;
  createdAt?: string;
}

export interface NotificationChannelResult {
  logId?: number;
  channel: 'EMAIL' | 'WHATSAPP';
  recipient: string;
  status: NotificationDeliveryStatus;
  provider: string;
  providerMessageId: string;
  httpStatus: number;
  attemptCount: number;
  details: string;
  providerResponse: string;
  whatsappDirectUrl?: string;
}

export interface NotificationTransportStatus {
  email: {
    enabled: boolean;
    recipient: string;
    configured: boolean;
    status: NotificationDeliveryStatus;
    provider: 'smtp' | 'resend' | 'brevo' | 'sendgrid' | 'unconfigured';
    missingEnvVars: string[];
    configuredEnvVars: string[];
    lastDeliveryStatus: NotificationDeliveryStatus | null;
    lastError: string | null;
  };
  whatsapp: {
    enabled: boolean;
    recipient: string;
    normalizedRecipient: string;
    configured: boolean;
    status: NotificationDeliveryStatus;
    provider: 'meta_cloud_api' | 'twilio' | 'webhook' | 'unconfigured';
    missingEnvVars: string[];
    configuredEnvVars: string[];
    lastDeliveryStatus: NotificationDeliveryStatus | null;
    lastError: string | null;
  };
  customerEmailOnVerify: boolean;
}

export const DEFAULT_ADMIN_NOTIFICATION_EMAIL = 'mr7359839@gmail.com';
export const DEFAULT_ADMIN_WHATSAPP_NUMBER = '9886660850';

export function isValidEmailAddress(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidWhatsAppNumber(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Normalizes a 10-digit Indian mobile number (e.g. 9886660850) to E.164 digits (919886660850)
 * for Meta WhatsApp Business Cloud API, Twilio, and wa.me links.
 */
export function normalizeWhatsAppNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

const PLACEHOLDER_ENV_VALUES = new Set([
  'problem',
  'test',
  'none',
  'null',
  'undefined',
  'todo',
  'changeme',
  'your_api_key',
  'my_gemini_api_key',
]);

function isPlaceholderSecretValue(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  if (!lower) return true;
  if (PLACEHOLDER_ENV_VALUES.has(lower)) return true;
  if (lower.startsWith('your_') || lower.startsWith('my_') || lower.startsWith('<')) return true;
  return false;
}

function firstNonEmptyEnv(...keys: string[]): { value: string; matchedKey: string | null } {
  for (const key of keys) {
    const val = (process.env[key] || '').trim();
    if (val && !isPlaceholderSecretValue(val)) {
      return { value: val, matchedKey: key };
    }
  }
  return { value: '', matchedKey: null };
}

const DEFAULT_RESEND_FROM = 'REHAN DIGITAL <onboarding@resend.dev>';

function formatValidSenderAddress(rawFrom: string, fallback: string): string {
  const trimmed = rawFrom.trim();
  if (!trimmed || isPlaceholderSecretValue(trimmed)) return fallback;
  // Matches either `email@domain.tld` or `Display Name <email@domain.tld>`
  const plainEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  const namedEmail = /^[^<>]+<\s*([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)\s*>$/;
  let extractedEmail = '';
  if (plainEmail.test(trimmed)) {
    extractedEmail = trimmed.toLowerCase();
  } else {
    const m = trimmed.match(namedEmail);
    if (m && m[1]) {
      extractedEmail = m[1].toLowerCase();
    }
  }
  if (!extractedEmail) return fallback;
  // Free consumer webmail domains cannot be verified via DNS for Resend/Brevo/SendGrid APIs
  if (
    fallback === DEFAULT_RESEND_FROM &&
    /@(gmail\.com|googlemail\.com|yahoo\.com|outlook\.com|hotmail\.com|icloud\.com)$/i.test(
      extractedEmail
    )
  ) {
    return fallback;
  }
  return trimmed;
}

interface ResolvedEmailConfig {
  provider: 'smtp' | 'resend' | 'brevo' | 'sendgrid' | 'unconfigured';
  configured: boolean;
  configuredEnvVars: string[];
  missingEnvVars: string[];
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
  };
  resend: {
    apiKey: string;
    from: string;
  };
  brevo: {
    apiKey: string;
    fromEmail: string;
    fromName: string;
  };
  sendgrid: {
    apiKey: string;
    fromEmail: string;
  };
}

function resolveEmailProviderConfig(defaultFromEmail: string): ResolvedEmailConfig {
  const configuredEnvVars: string[] = [];

  const resendKey = firstNonEmptyEnv('RESEND_API_KEY');
  const resendFrom = firstNonEmptyEnv('RESEND_FROM_EMAIL', 'EMAIL_FROM', 'SMTP_FROM');
  if (resendKey.matchedKey) configuredEnvVars.push(resendKey.matchedKey);
  if (resendFrom.matchedKey) configuredEnvVars.push(resendFrom.matchedKey);

  const brevoKey = firstNonEmptyEnv('BREVO_API_KEY', 'SENDINBLUE_API_KEY');
  const brevoFrom = firstNonEmptyEnv('BREVO_FROM_EMAIL', 'EMAIL_FROM', 'SMTP_FROM');
  if (brevoKey.matchedKey) configuredEnvVars.push(brevoKey.matchedKey);

  const sendgridKey = firstNonEmptyEnv('SENDGRID_API_KEY');
  const sendgridFrom = firstNonEmptyEnv('SENDGRID_FROM_EMAIL', 'EMAIL_FROM', 'SMTP_FROM');
  if (sendgridKey.matchedKey) configuredEnvVars.push(sendgridKey.matchedKey);

  const smtpHost = firstNonEmptyEnv('SMTP_HOST', 'EMAIL_HOST', 'MAIL_HOST');
  const smtpPortRaw = firstNonEmptyEnv('SMTP_PORT', 'EMAIL_PORT', 'MAIL_PORT');
  const smtpUser = firstNonEmptyEnv('SMTP_USER', 'SMTP_USERNAME', 'EMAIL_USER', 'MAIL_USER');
  const smtpPass = firstNonEmptyEnv(
    'SMTP_PASS',
    'SMTP_PASSWORD',
    'EMAIL_PASS',
    'EMAIL_PASSWORD',
    'MAIL_PASS'
  );
  const smtpFrom = firstNonEmptyEnv('SMTP_FROM', 'EMAIL_FROM', 'MAIL_FROM');

  if (smtpHost.matchedKey) configuredEnvVars.push(smtpHost.matchedKey);
  if (smtpPortRaw.matchedKey) configuredEnvVars.push(smtpPortRaw.matchedKey);
  if (smtpUser.matchedKey) configuredEnvVars.push(smtpUser.matchedKey);
  if (smtpPass.matchedKey) configuredEnvVars.push(smtpPass.matchedKey);
  if (smtpFrom.matchedKey) configuredEnvVars.push(smtpFrom.matchedKey);

  const smtpPort = Number(smtpPortRaw.value || 587);
  const smtpSecure =
    process.env.SMTP_SECURE === 'true' ||
    process.env.SMTP_SECURE === '1' ||
    smtpPort === 465;

  const hasResend = Boolean(resendKey.value);
  const hasBrevo = Boolean(brevoKey.value);
  const hasSendgrid = Boolean(sendgridKey.value);
  const hasSmtp = Boolean(
    smtpHost.value && smtpHost.value.includes('.') && smtpUser.value && smtpPass.value
  );

  // Prefer HTTPS email APIs first when configured (avoids outbound TCP port blocks on Cloud Run), then SMTP
  let provider: ResolvedEmailConfig['provider'] = 'unconfigured';
  if (hasResend) provider = 'resend';
  else if (hasBrevo) provider = 'brevo';
  else if (hasSendgrid) provider = 'sendgrid';
  else if (hasSmtp) provider = 'smtp';

  const configured = provider !== 'unconfigured';
  const missingEnvVars: string[] = [];
  if (!configured) {
    missingEnvVars.push('RESEND_API_KEY');
  }

  return {
    provider,
    configured,
    configuredEnvVars: Array.from(new Set(configuredEnvVars)),
    missingEnvVars,
    smtp: {
      host: smtpHost.value,
      port: smtpPort,
      secure: smtpSecure,
      user: smtpUser.value,
      pass: smtpPass.value,
      from: formatValidSenderAddress(smtpFrom.value, smtpUser.value || defaultFromEmail),
    },
    resend: {
      apiKey: resendKey.value,
      from: formatValidSenderAddress(resendFrom.value, DEFAULT_RESEND_FROM),
    },
    brevo: {
      apiKey: brevoKey.value,
      fromEmail: formatValidSenderAddress(brevoFrom.value, defaultFromEmail),
      fromName: 'REHAN DIGITAL',
    },
    sendgrid: {
      apiKey: sendgridKey.value,
      fromEmail: formatValidSenderAddress(sendgridFrom.value, defaultFromEmail),
    },
  };
}

interface ResolvedWhatsAppConfig {
  provider: 'meta_cloud_api' | 'twilio' | 'webhook' | 'unconfigured';
  configured: boolean;
  configuredEnvVars: string[];
  missingEnvVars: string[];
  meta: {
    apiToken: string;
    phoneNumberId: string;
    templateName: string;
    templateLang: string;
  };
  twilio: {
    accountSid: string;
    authToken: string;
    fromNumber: string;
  };
  webhook: {
    url: string;
    secret: string;
  };
}

function resolveWhatsAppProviderConfig(): ResolvedWhatsAppConfig {
  const configuredEnvVars: string[] = [];

  const waToken = firstNonEmptyEnv(
    'WHATSAPP_API_TOKEN',
    'WHATSAPP_ACCESS_TOKEN',
    'META_WHATSAPP_TOKEN'
  );
  const waPhoneId = firstNonEmptyEnv(
    'WHATSAPP_PHONE_NUMBER_ID',
    'META_WHATSAPP_PHONE_NUMBER_ID'
  );
  const waTemplateName = firstNonEmptyEnv('WHATSAPP_TEMPLATE_NAME');
  const waTemplateLang = firstNonEmptyEnv('WHATSAPP_TEMPLATE_LANG');

  if (waToken.matchedKey) configuredEnvVars.push(waToken.matchedKey);
  if (waPhoneId.matchedKey) configuredEnvVars.push(waPhoneId.matchedKey);
  if (waTemplateName.matchedKey) configuredEnvVars.push(waTemplateName.matchedKey);

  const twilioSid = firstNonEmptyEnv('TWILIO_ACCOUNT_SID');
  const twilioToken = firstNonEmptyEnv('TWILIO_AUTH_TOKEN');
  const twilioFrom = firstNonEmptyEnv('TWILIO_WHATSAPP_FROM');
  if (twilioSid.matchedKey) configuredEnvVars.push(twilioSid.matchedKey);
  if (twilioToken.matchedKey) configuredEnvVars.push(twilioToken.matchedKey);
  if (twilioFrom.matchedKey) configuredEnvVars.push(twilioFrom.matchedKey);

  const webhookUrl = firstNonEmptyEnv('WHATSAPP_WEBHOOK_URL');
  const webhookSecret = firstNonEmptyEnv('WHATSAPP_WEBHOOK_SECRET');
  if (webhookUrl.matchedKey) configuredEnvVars.push(webhookUrl.matchedKey);
  if (webhookSecret.matchedKey) configuredEnvVars.push(webhookSecret.matchedKey);

  const hasMeta = Boolean(waToken.value && waPhoneId.value);
  const hasTwilio = Boolean(twilioSid.value && twilioToken.value && twilioFrom.value);
  const hasWebhook = Boolean(webhookUrl.value);

  let provider: ResolvedWhatsAppConfig['provider'] = 'unconfigured';
  if (hasMeta) provider = 'meta_cloud_api';
  else if (hasTwilio) provider = 'twilio';
  else if (hasWebhook) provider = 'webhook';

  const configured = provider !== 'unconfigured';
  const missingEnvVars: string[] = [];
  if (!configured) {
    if (!waToken.value) missingEnvVars.push('WHATSAPP_API_TOKEN');
    if (!waPhoneId.value) missingEnvVars.push('WHATSAPP_PHONE_NUMBER_ID');
  }

  return {
    provider,
    configured,
    configuredEnvVars: Array.from(new Set(configuredEnvVars)),
    missingEnvVars,
    meta: {
      apiToken: waToken.value,
      phoneNumberId: waPhoneId.value,
      templateName: waTemplateName.value,
      templateLang: waTemplateLang.value || 'en_US',
    },
    twilio: {
      accountSid: twilioSid.value,
      authToken: twilioToken.value,
      fromNumber: twilioFrom.value,
    },
    webhook: {
      url: webhookUrl.value,
      secret: webhookSecret.value,
    },
  };
}

export function getNotificationSettingsMap(db: Database.Database): Record<string, string> {
  const rows = db
    .prepare(
      `SELECT key, value FROM settings
       WHERE key IN (
         'site_name',
         'notify_email_enabled',
         'notify_admin_email',
         'notify_whatsapp_enabled',
         'notify_admin_whatsapp',
         'notify_customer_email_on_verify'
       )`
    )
    .all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export function getNotificationTransportStatus(
  db: Database.Database
): NotificationTransportStatus {
  const map = getNotificationSettingsMap(db);

  const emailEnabled = map.notify_email_enabled !== '0';
  const adminEmail = (
    map.notify_admin_email ||
    process.env.ADMIN_NOTIFICATION_EMAIL ||
    DEFAULT_ADMIN_NOTIFICATION_EMAIL
  ).trim();

  const emailCfg = resolveEmailProviderConfig(adminEmail);

  const whatsappEnabled = map.notify_whatsapp_enabled !== '0';
  const adminWhatsapp = (
    map.notify_admin_whatsapp ||
    process.env.ADMIN_WHATSAPP_NUMBER ||
    DEFAULT_ADMIN_WHATSAPP_NUMBER
  ).trim();
  const normalizedWhatsapp = normalizeWhatsAppNumber(adminWhatsapp);

  const waCfg = resolveWhatsAppProviderConfig();

  const lastEmailLog = db
    .prepare(
      "SELECT status, details FROM notification_logs WHERE channel = 'EMAIL' ORDER BY id DESC LIMIT 1"
    )
    .get() as { status: NotificationDeliveryStatus; details: string } | undefined;

  const lastWaLog = db
    .prepare(
      "SELECT status, details FROM notification_logs WHERE channel = 'WHATSAPP' ORDER BY id DESC LIMIT 1"
    )
    .get() as { status: NotificationDeliveryStatus; details: string } | undefined;

  const emailStatus: NotificationDeliveryStatus = !emailCfg.configured
    ? 'NOT CONFIGURED'
    : lastEmailLog?.status || 'NOT CONFIGURED';

  const whatsappStatus: NotificationDeliveryStatus = !waCfg.configured
    ? 'NOT CONFIGURED'
    : lastWaLog?.status || 'NOT CONFIGURED';

  return {
    email: {
      enabled: emailEnabled,
      recipient: adminEmail,
      configured: emailCfg.configured,
      status: emailCfg.configured
        ? lastEmailLog && lastEmailLog.status !== 'NOT CONFIGURED'
          ? lastEmailLog.status
          : 'ACCEPTED BY PROVIDER'
        : 'NOT CONFIGURED',
      provider: emailCfg.provider,
      missingEnvVars: emailCfg.missingEnvVars,
      configuredEnvVars: emailCfg.configuredEnvVars,
      lastDeliveryStatus: lastEmailLog?.status || null,
      lastError: emailStatus === 'FAILED' ? lastEmailLog?.details || null : null,
    },
    whatsapp: {
      enabled: whatsappEnabled,
      recipient: adminWhatsapp,
      normalizedRecipient: normalizedWhatsapp,
      configured: waCfg.configured,
      status: waCfg.configured
        ? lastWaLog && lastWaLog.status !== 'NOT CONFIGURED'
          ? lastWaLog.status
          : 'ACCEPTED BY PROVIDER'
        : 'NOT CONFIGURED',
      provider: waCfg.provider,
      missingEnvVars: waCfg.missingEnvVars,
      configuredEnvVars: waCfg.configuredEnvVars,
      lastDeliveryStatus: lastWaLog?.status || null,
      lastError: whatsappStatus === 'FAILED' ? lastWaLog?.details || null : null,
    },
    customerEmailOnVerify: map.notify_customer_email_on_verify !== '0',
  };
}

export function buildOrderWhatsAppMessage(order: OrderNotificationPayload, baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const adminUrl = cleanBase ? `${cleanBase}/admin` : '/admin';
  return [
    `*REHAN DIGITAL — New Order Alert*`,
    `Order Code: ${order.orderCode}`,
    `Product: ${order.productTitle}`,
    `Amount: ₹${order.amountInr}`,
    `Customer: ${order.customerName} (${order.customerEmail})`,
    `UTR / UPI Ref: ${order.utrNumber}`,
    `Status: ${order.status} (Awaiting Manual Bank/UPI Verification)`,
    `Verify in Admin Console: ${adminUrl}`,
  ].join('\n');
}

export function buildWhatsAppDirectUrl(recipientPhone: string, messageText: string): string {
  const normalized = normalizeWhatsAppNumber(recipientPhone || DEFAULT_ADMIN_WHATSAPP_NUMBER);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(messageText)}`;
}

function recordNotificationLog(
  db: Database.Database,
  params: {
    orderCode: string;
    eventType: 'NEW_ORDER' | 'ORDER_VERIFIED' | 'TEST_NOTIFICATION';
    channel: 'EMAIL' | 'WHATSAPP';
    recipient: string;
    status: NotificationDeliveryStatus;
    provider: string;
    providerMessageId: string;
    httpStatus: number;
    attemptCount: number;
    details: string;
    providerResponse: string;
    payload?: OrderNotificationPayload;
    whatsappDirectUrl?: string;
  }
): number {
  try {
    const ins = db
      .prepare(
        `INSERT INTO notification_logs (
           order_code, event_type, channel, recipient, status, provider,
           provider_message_id, http_status, attempt_count, details,
           provider_response, payload_json, whatsapp_direct_url, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .run(
        params.orderCode,
        params.eventType,
        params.channel,
        params.recipient,
        params.status,
        params.provider,
        params.providerMessageId,
        params.httpStatus,
        params.attemptCount,
        params.details,
        params.providerResponse.slice(0, 4000),
        params.payload ? JSON.stringify(params.payload) : '{}',
        params.whatsappDirectUrl || ''
      );
    return Number(ins.lastInsertRowid);
  } catch (err) {
    console.error('[Notifications] Failed to record notification log:', err);
    return 0;
  }
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = 7000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface TransportCallOutcome {
  status: NotificationDeliveryStatus;
  provider: string;
  providerMessageId: string;
  httpStatus: number;
  attemptCount: number;
  details: string;
  providerResponse: string;
}

async function sendEmailViaTransport(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<TransportCallOutcome> {
  const cfg = resolveEmailProviderConfig(params.to);

  if (!cfg.configured) {
    const missingReport = {
      error: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      message:
        'No server-side Email provider credentials found in environment variables.',
      checkedEnvVars: {
        SMTP_HOST: Boolean(process.env.SMTP_HOST),
        SMTP_PORT: Boolean(process.env.SMTP_PORT),
        SMTP_USER: Boolean(process.env.SMTP_USER),
        SMTP_PASS: Boolean(process.env.SMTP_PASS),
        RESEND_API_KEY: Boolean(process.env.RESEND_API_KEY),
        BREVO_API_KEY: Boolean(process.env.BREVO_API_KEY),
        SENDGRID_API_KEY: Boolean(process.env.SENDGRID_API_KEY),
      },
      requiredSetup:
        'Configure either RESEND_API_KEY (recommended for Cloud Run HTTPS delivery) OR SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS in server Secrets.',
    };
    return {
      status: 'NOT CONFIGURED',
      provider: 'unconfigured',
      providerMessageId: '',
      httpStatus: 0,
      attemptCount: 1,
      details:
        'NOT CONFIGURED: Missing server Email credentials (set RESEND_API_KEY or SMTP_HOST, SMTP_USER, SMTP_PASS in server environment secrets).',
      providerResponse: JSON.stringify(missingReport),
    };
  }

  const maxAttempts = 2;
  let lastErrorDetails = '';
  let lastHttpStatus = 0;
  let lastRawResponse = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (cfg.provider === 'resend') {
        const res = await fetchWithTimeout('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.resend.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: cfg.resend.from,
            to: [params.to],
            subject: params.subject,
            text: params.text,
            html: params.html,
          }),
        });
        const rawText = await res.text().catch(() => '');
        lastHttpStatus = res.status;
        lastRawResponse = rawText;

        let parsed: { id?: string; message?: string; name?: string } = {};
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = {};
        }

        if (!res.ok) {
          const errMsg = parsed.message || `Resend API HTTP ${res.status}`;
          lastErrorDetails = `Resend API error (HTTP ${res.status}): ${errMsg}`;
          if (
            (res.status === 403 || res.status === 422) &&
            cfg.resend.from !== DEFAULT_RESEND_FROM &&
            attempt < maxAttempts
          ) {
            cfg.resend.from = DEFAULT_RESEND_FROM;
            continue;
          }
          if (res.status >= 500 && attempt < maxAttempts) continue;
          return {
            status: 'FAILED',
            provider: 'resend',
            providerMessageId: '',
            httpStatus: res.status,
            attemptCount: attempt,
            details: lastErrorDetails,
            providerResponse: rawText || lastErrorDetails,
          };
        }

        const msgId = parsed.id || '';
        return {
          status: 'ACCEPTED BY PROVIDER',
          provider: 'resend',
          providerMessageId: msgId,
          httpStatus: res.status,
          attemptCount: attempt,
          details: `Accepted by Resend API (HTTP ${res.status}) · Message ID: ${msgId || 'n/a'}`,
          providerResponse: rawText,
        };
      }

      if (cfg.provider === 'brevo') {
        const res = await fetchWithTimeout('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': cfg.brevo.apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender: { name: cfg.brevo.fromName, email: cfg.brevo.fromEmail },
            to: [{ email: params.to }],
            subject: params.subject,
            textContent: params.text,
            htmlContent: params.html,
          }),
        });
        const rawText = await res.text().catch(() => '');
        lastHttpStatus = res.status;
        lastRawResponse = rawText;

        let parsed: { messageId?: string; message?: string } = {};
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = {};
        }

        if (!res.ok) {
          const errMsg = parsed.message || `Brevo API HTTP ${res.status}`;
          lastErrorDetails = `Brevo API error (HTTP ${res.status}): ${errMsg}`;
          if (res.status >= 500 && attempt < maxAttempts) continue;
          return {
            status: 'FAILED',
            provider: 'brevo',
            providerMessageId: '',
            httpStatus: res.status,
            attemptCount: attempt,
            details: lastErrorDetails,
            providerResponse: rawText || lastErrorDetails,
          };
        }

        return {
          status: 'ACCEPTED BY PROVIDER',
          provider: 'brevo',
          providerMessageId: parsed.messageId || '',
          httpStatus: res.status,
          attemptCount: attempt,
          details: `Accepted by Brevo API (HTTP ${res.status}) · Message ID: ${parsed.messageId || 'n/a'}`,
          providerResponse: rawText,
        };
      }

      if (cfg.provider === 'sendgrid') {
        const res = await fetchWithTimeout('https://api.sendgrid.com/v3/mail/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.sendgrid.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            personalizations: [{ to: [{ email: params.to }] }],
            from: { email: cfg.sendgrid.fromEmail, name: 'REHAN DIGITAL' },
            subject: params.subject,
            content: [
              { type: 'text/plain', value: params.text },
              { type: 'text/html', value: params.html },
            ],
          }),
        });
        const rawText = await res.text().catch(() => '');
        lastHttpStatus = res.status;
        lastRawResponse = rawText;

        if (!res.ok) {
          lastErrorDetails = `SendGrid API error (HTTP ${res.status}): ${rawText.slice(0, 240)}`;
          if (res.status >= 500 && attempt < maxAttempts) continue;
          return {
            status: 'FAILED',
            provider: 'sendgrid',
            providerMessageId: '',
            httpStatus: res.status,
            attemptCount: attempt,
            details: lastErrorDetails,
            providerResponse: rawText || lastErrorDetails,
          };
        }

        const sgMsgId = res.headers.get('x-message-id') || '';
        return {
          status: 'ACCEPTED BY PROVIDER',
          provider: 'sendgrid',
          providerMessageId: sgMsgId,
          httpStatus: res.status,
          attemptCount: attempt,
          details: `Accepted by SendGrid API (HTTP ${res.status}) · Message ID: ${sgMsgId || 'n/a'}`,
          providerResponse: rawText || JSON.stringify({ status: res.status, messageId: sgMsgId }),
        };
      }

      // Standard SMTP transport with explicit connection/socket timeouts
      const transporter = nodemailer.createTransport({
        host: cfg.smtp.host,
        port: cfg.smtp.port,
        secure: cfg.smtp.secure,
        auth: {
          user: cfg.smtp.user,
          pass: cfg.smtp.pass,
        },
        connectionTimeout: 6000,
        greetingTimeout: 6000,
        socketTimeout: 7000,
      });

      const info = await transporter.sendMail({
        from: `"REHAN DIGITAL" <${cfg.smtp.from}>`,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });

      const smtpResponse = JSON.stringify({
        messageId: info.messageId,
        response: info.response,
        accepted: info.accepted,
        rejected: info.rejected,
      });

      return {
        status: 'ACCEPTED BY PROVIDER',
        provider: 'smtp',
        providerMessageId: info.messageId || '',
        httpStatus: 250,
        attemptCount: attempt,
        details: `Accepted by SMTP server (${cfg.smtp.host}:${cfg.smtp.port}) · Response: ${info.response || info.messageId || '250 OK'}`,
        providerResponse: smtpResponse,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown email transport failure';
      lastErrorDetails = `SMTP/Email transport error: ${errMsg}`;
      lastRawResponse = JSON.stringify({
        error: errMsg,
        provider: cfg.provider,
        attempt,
      });
      if (attempt < maxAttempts) continue;
    }
  }

  return {
    status: 'FAILED',
    provider: cfg.provider,
    providerMessageId: '',
    httpStatus: lastHttpStatus,
    attemptCount: maxAttempts,
    details: lastErrorDetails || 'Email delivery failed after retry.',
    providerResponse: lastRawResponse || lastErrorDetails,
  };
}

async function sendWhatsAppViaTransport(params: {
  recipientPhone: string;
  messageText: string;
  order: OrderNotificationPayload;
}): Promise<TransportCallOutcome> {
  const normalizedPhone = normalizeWhatsAppNumber(params.recipientPhone);
  const cfg = resolveWhatsAppProviderConfig();

  if (!cfg.configured) {
    const missingReport = {
      error: 'WHATSAPP_PROVIDER_NOT_CONFIGURED',
      message:
        'No server-side WhatsApp Business API credentials found in environment variables.',
      checkedEnvVars: {
        WHATSAPP_API_TOKEN: Boolean(
          process.env.WHATSAPP_API_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN
        ),
        WHATSAPP_PHONE_NUMBER_ID: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID),
        WHATSAPP_TEMPLATE_NAME: Boolean(process.env.WHATSAPP_TEMPLATE_NAME),
        TWILIO_ACCOUNT_SID: Boolean(process.env.TWILIO_ACCOUNT_SID),
        TWILIO_AUTH_TOKEN: Boolean(process.env.TWILIO_AUTH_TOKEN),
        TWILIO_WHATSAPP_FROM: Boolean(process.env.TWILIO_WHATSAPP_FROM),
        WHATSAPP_WEBHOOK_URL: Boolean(process.env.WHATSAPP_WEBHOOK_URL),
      },
      requiredSetup:
        'Configure WHATSAPP_API_TOKEN + WHATSAPP_PHONE_NUMBER_ID (Meta WhatsApp Cloud API), TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_WHATSAPP_FROM, or WHATSAPP_WEBHOOK_URL in server Secrets.',
    };
    return {
      status: 'NOT CONFIGURED',
      provider: 'unconfigured',
      providerMessageId: '',
      httpStatus: 0,
      attemptCount: 1,
      details:
        'NOT CONFIGURED: Missing WhatsApp Business API credentials (set WHATSAPP_API_TOKEN + WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_WEBHOOK_URL in server environment secrets).',
      providerResponse: JSON.stringify(missingReport),
    };
  }

  const maxAttempts = 2;
  let lastErrorDetails = '';
  let lastHttpStatus = 0;
  let lastRawResponse = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (cfg.provider === 'meta_cloud_api') {
        const endpoint = `https://graph.facebook.com/v20.0/${encodeURIComponent(cfg.meta.phoneNumberId)}/messages`;
        const bodyPayload = cfg.meta.templateName
          ? {
              messaging_product: 'whatsapp',
              to: normalizedPhone,
              type: 'template',
              template: {
                name: cfg.meta.templateName,
                language: { code: cfg.meta.templateLang },
              },
            }
          : {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: normalizedPhone,
              type: 'text',
              text: {
                preview_url: false,
                body: params.messageText,
              },
            };

        const res = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.meta.apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(bodyPayload),
        });

        const rawText = await res.text().catch(() => '');
        lastHttpStatus = res.status;
        lastRawResponse = rawText;

        let data: {
          messages?: Array<{ id?: string; message_status?: string }>;
          error?: { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string };
        } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }

        if (!res.ok) {
          const errCode = data?.error?.code || 0;
          // If free-form text was rejected due to Meta's 24-hour customer service window rule (#131047 or #131026),
          // automatically fall back to Meta's pre-approved 'hello_world' template so the alert still reaches the admin phone.
          if (!cfg.meta.templateName && (errCode === 131047 || errCode === 131026)) {
            const tplRes = await fetchWithTimeout(endpoint, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${cfg.meta.apiToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: normalizedPhone,
                type: 'template',
                template: {
                  name: 'hello_world',
                  language: { code: 'en_US' },
                },
              }),
            });
            const tplRaw = await tplRes.text().catch(() => '');
            let tplData: { messages?: Array<{ id?: string }> } = {};
            try {
              tplData = JSON.parse(tplRaw);
            } catch {
              tplData = {};
            }
            if (tplRes.ok) {
              const tplMsgId = tplData?.messages?.[0]?.id || '';
              return {
                status: 'ACCEPTED BY PROVIDER',
                provider: 'meta_cloud_api',
                providerMessageId: tplMsgId,
                httpStatus: tplRes.status,
                attemptCount: attempt,
                details: `Accepted by Meta WhatsApp Cloud API via template fallback for +${normalizedPhone} (HTTP ${tplRes.status}) · Message ID: ${tplMsgId || 'n/a'}`,
                providerResponse: tplRaw,
              };
            }
          }

          const metaCode = data?.error?.code ? ` (#${data.error.code})` : '';
          const metaMsg = data?.error?.message || `Meta WhatsApp Cloud API HTTP ${res.status}`;
          lastErrorDetails = `Meta Cloud API error HTTP ${res.status}${metaCode}: ${metaMsg}`;
          if (res.status >= 500 && attempt < maxAttempts) continue;
          return {
            status: 'FAILED',
            provider: 'meta_cloud_api',
            providerMessageId: '',
            httpStatus: res.status,
            attemptCount: attempt,
            details: lastErrorDetails,
            providerResponse: rawText || lastErrorDetails,
          };
        }

        const msgId = data?.messages?.[0]?.id || '';
        const msgStatus = (data?.messages?.[0]?.message_status || '').toLowerCase();
        const deliveryStatus: NotificationDeliveryStatus =
          msgStatus === 'delivered' ? 'DELIVERED' : 'ACCEPTED BY PROVIDER';

        return {
          status: deliveryStatus,
          provider: 'meta_cloud_api',
          providerMessageId: msgId,
          httpStatus: res.status,
          attemptCount: attempt,
          details: `Accepted by Meta WhatsApp Cloud API for +${normalizedPhone} (HTTP ${res.status}) · Message ID: ${msgId || 'n/a'}`,
          providerResponse: rawText,
        };
      }

      if (cfg.provider === 'twilio') {
        const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.twilio.accountSid)}/Messages.json`;
        const fromFormatted = cfg.twilio.fromNumber.startsWith('whatsapp:')
          ? cfg.twilio.fromNumber
          : `whatsapp:${cfg.twilio.fromNumber.startsWith('+') ? cfg.twilio.fromNumber : `+${cfg.twilio.fromNumber}`}`;
        const toFormatted = `whatsapp:+${normalizedPhone}`;

        const form = new URLSearchParams();
        form.set('From', fromFormatted);
        form.set('To', toFormatted);
        form.set('Body', params.messageText);

        const basicAuth = Buffer.from(
          `${cfg.twilio.accountSid}:${cfg.twilio.authToken}`
        ).toString('base64');

        const res = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        });

        const rawText = await res.text().catch(() => '');
        lastHttpStatus = res.status;
        lastRawResponse = rawText;

        let parsed: { sid?: string; status?: string; message?: string; code?: number } = {};
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = {};
        }

        if (!res.ok) {
          lastErrorDetails = `Twilio WhatsApp API HTTP ${res.status}: ${parsed.message || rawText.slice(0, 200)}`;
          if (res.status >= 500 && attempt < maxAttempts) continue;
          return {
            status: 'FAILED',
            provider: 'twilio',
            providerMessageId: '',
            httpStatus: res.status,
            attemptCount: attempt,
            details: lastErrorDetails,
            providerResponse: rawText || lastErrorDetails,
          };
        }

        const isDelivered = (parsed.status || '').toLowerCase() === 'delivered';
        return {
          status: isDelivered ? 'DELIVERED' : 'ACCEPTED BY PROVIDER',
          provider: 'twilio',
          providerMessageId: parsed.sid || '',
          httpStatus: res.status,
          attemptCount: attempt,
          details: `Accepted by Twilio WhatsApp API for +${normalizedPhone} (HTTP ${res.status}) · SID: ${parsed.sid || 'n/a'}`,
          providerResponse: rawText,
        };
      }

      if (cfg.provider === 'webhook') {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (cfg.webhook.secret) {
          headers['X-Webhook-Secret'] = cfg.webhook.secret;
          headers['Authorization'] = `Bearer ${cfg.webhook.secret}`;
        }

        const res = await fetchWithTimeout(cfg.webhook.url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            to: normalizedPhone,
            phone: params.recipientPhone,
            message: params.messageText,
            order: params.order,
          }),
        });

        const rawText = await res.text().catch(() => '');
        lastHttpStatus = res.status;
        lastRawResponse = rawText;

        if (!res.ok) {
          lastErrorDetails = `WhatsApp Webhook HTTP ${res.status}: ${rawText.slice(0, 200)}`;
          if (res.status >= 500 && attempt < maxAttempts) continue;
          return {
            status: 'FAILED',
            provider: 'webhook',
            providerMessageId: '',
            httpStatus: res.status,
            attemptCount: attempt,
            details: lastErrorDetails,
            providerResponse: rawText || lastErrorDetails,
          };
        }

        let parsed: { id?: string; messageId?: string; delivered?: boolean; status?: string } = {};
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = {};
        }

        const confirmedDelivered =
          parsed.delivered === true || (parsed.status || '').toLowerCase() === 'delivered';
        const msgId = parsed.messageId || parsed.id || '';

        return {
          status: confirmedDelivered ? 'DELIVERED' : 'ACCEPTED BY PROVIDER',
          provider: 'webhook',
          providerMessageId: msgId,
          httpStatus: res.status,
          attemptCount: attempt,
          details: `${confirmedDelivered ? 'Delivered' : 'Accepted'} via WhatsApp Webhook for +${normalizedPhone} (HTTP ${res.status})`,
          providerResponse: rawText || JSON.stringify({ status: res.status }),
        };
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown WhatsApp transport error';
      lastErrorDetails = `WhatsApp API request error: ${errMsg}`;
      lastRawResponse = JSON.stringify({
        error: errMsg,
        provider: cfg.provider,
        attempt,
      });
      if (attempt < maxAttempts) continue;
    }
  }

  return {
    status: 'FAILED',
    provider: cfg.provider,
    providerMessageId: '',
    httpStatus: lastHttpStatus,
    attemptCount: maxAttempts,
    details: lastErrorDetails || 'WhatsApp notification failed after retry.',
    providerResponse: lastRawResponse || lastErrorDetails,
  };
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOrderEmailContent(
  order: OrderNotificationPayload,
  eventType: 'NEW_ORDER' | 'TEST_NOTIFICATION',
  baseUrl: string
): { subject: string; text: string; html: string } {
  const adminUrl = baseUrl ? `${baseUrl}/admin` : '/admin';
  const subject =
    eventType === 'TEST_NOTIFICATION'
      ? `[TEST] New Order Alert: ${order.orderCode} — ₹${order.amountInr} | REHAN DIGITAL`
      : `New Order Submitted: ${order.orderCode} — ₹${order.amountInr} (Pending UPI Verification) | REHAN DIGITAL`;

  const text = [
    `REHAN DIGITAL — New Order Notification`,
    `======================================`,
    `Order Code: ${order.orderCode}`,
    `Product: ${order.productTitle}`,
    `Amount Paid: ₹${order.amountInr}`,
    `Customer Name: ${order.customerName}`,
    `Customer Email: ${order.customerEmail}`,
    `UTR / UPI Reference: ${order.utrNumber}`,
    `Screenshot Proof: ${order.screenshotFilename}`,
    `Order Status: ${order.status} (Awaiting Manual Admin Verification)`,
    ``,
    `Action Required:`,
    `Verify the UTR against your actual bank/UPI statement before approving in the Admin Console:`,
    `${adminUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#07090F; color:#F8FAFC; padding:24px; border-radius:12px; max-width:600px;">
      <div style="border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:14px; margin-bottom:18px;">
        <span style="color:#3B82F6; font-size:12px; font-weight:700; letter-spacing:0.06em; text-transform:uppercase;">REHAN DIGITAL · Admin Order Alert</span>
        <h2 style="margin:6px 0 0; font-size:20px; color:#FFFFFF;">New Order Submitted (${escapeHtml(order.orderCode)})</h2>
      </div>
      <table style="width:100%; border-collapse:collapse; font-size:14px; color:#E2E8F0;">
        <tr><td style="padding:8px 0; color:#94A3B8;">Order Code</td><td style="padding:8px 0; font-family:monospace; font-weight:700; color:#FFFFFF;">${escapeHtml(order.orderCode)}</td></tr>
        <tr><td style="padding:8px 0; color:#94A3B8;">Product</td><td style="padding:8px 0; font-weight:600; color:#FFFFFF;">${escapeHtml(order.productTitle)}</td></tr>
        <tr><td style="padding:8px 0; color:#94A3B8;">Amount</td><td style="padding:8px 0; font-family:monospace; font-weight:700; color:#60A5FA;">₹${Number(order.amountInr)}</td></tr>
        <tr><td style="padding:8px 0; color:#94A3B8;">Customer</td><td style="padding:8px 0; color:#FFFFFF;">${escapeHtml(order.customerName)} (${escapeHtml(order.customerEmail)})</td></tr>
        <tr><td style="padding:8px 0; color:#94A3B8;">UTR / UPI Ref</td><td style="padding:8px 0; font-family:monospace; font-weight:700; color:#FBBF24;">${escapeHtml(order.utrNumber)}</td></tr>
        <tr><td style="padding:8px 0; color:#94A3B8;">Status</td><td style="padding:8px 0; color:#FBBF24; font-weight:600;">${escapeHtml(order.status)} — Manual Verification Required</td></tr>
      </table>
      <p style="margin-top:18px; font-size:13px; color:#94A3B8; line-height:1.5;">
        Digital downloads remain strictly locked until you verify this UTR against your bank/UPI statement and approve the order in the REHAN DIGITAL Admin Console.
      </p>
      ${
        baseUrl
          ? `<div style="margin-top:20px;">
               <a href="${escapeHtml(adminUrl)}" style="display:inline-block; background:#2563EB; color:#FFFFFF; text-decoration:none; padding:10px 18px; border-radius:8px; font-size:13px; font-weight:600;">Open Admin Verification Queue</a>
             </div>`
          : ''
      }
    </div>
  `;

  return { subject, text, html };
}

export async function dispatchSingleChannelNotification(
  db: Database.Database,
  channel: 'EMAIL' | 'WHATSAPP',
  order: OrderNotificationPayload,
  eventType: 'NEW_ORDER' | 'TEST_NOTIFICATION' = 'NEW_ORDER'
): Promise<NotificationChannelResult> {
  const status = getNotificationTransportStatus(db);
  const baseUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const waText = buildOrderWhatsAppMessage(order, baseUrl);
  const waDirectUrl = buildWhatsAppDirectUrl(status.whatsapp.recipient, waText);

  if (channel === 'EMAIL') {
    if (!status.email.enabled && eventType !== 'TEST_NOTIFICATION') {
      const res: NotificationChannelResult = {
        channel: 'EMAIL',
        recipient: status.email.recipient,
        status: 'NOT CONFIGURED',
        provider: status.email.provider,
        providerMessageId: '',
        httpStatus: 0,
        attemptCount: 1,
        details: 'NOT CONFIGURED: Email order notifications are disabled in Admin Settings.',
        providerResponse: JSON.stringify({ error: 'EMAIL_NOTIFICATIONS_DISABLED_IN_SETTINGS' }),
      };
      res.logId = recordNotificationLog(db, {
        orderCode: order.orderCode,
        eventType,
        payload: order,
        ...res,
      });
      return res;
    }

    if (!isValidEmailAddress(status.email.recipient)) {
      const res: NotificationChannelResult = {
        channel: 'EMAIL',
        recipient: status.email.recipient,
        status: 'FAILED',
        provider: status.email.provider,
        providerMessageId: '',
        httpStatus: 400,
        attemptCount: 1,
        details: `FAILED: Configured Admin Notification Email (${status.email.recipient}) is invalid.`,
        providerResponse: JSON.stringify({
          error: 'INVALID_ADMIN_EMAIL',
          recipient: status.email.recipient,
        }),
      };
      res.logId = recordNotificationLog(db, {
        orderCode: order.orderCode,
        eventType,
        payload: order,
        ...res,
      });
      return res;
    }

    const { subject, text, html } = buildOrderEmailContent(order, eventType, baseUrl);
    const outcome = await sendEmailViaTransport({
      to: status.email.recipient,
      subject,
      text,
      html,
    });

    const res: NotificationChannelResult = {
      channel: 'EMAIL',
      recipient: status.email.recipient,
      status: outcome.status,
      provider: outcome.provider,
      providerMessageId: outcome.providerMessageId,
      httpStatus: outcome.httpStatus,
      attemptCount: outcome.attemptCount,
      details: outcome.details,
      providerResponse: outcome.providerResponse,
    };
    res.logId = recordNotificationLog(db, {
      orderCode: order.orderCode,
      eventType,
      payload: order,
      ...res,
    });
    return res;
  }

  // WHATSAPP channel
  if (!status.whatsapp.enabled && eventType !== 'TEST_NOTIFICATION') {
    const res: NotificationChannelResult = {
      channel: 'WHATSAPP',
      recipient: `+${status.whatsapp.normalizedRecipient}`,
      status: 'NOT CONFIGURED',
      provider: status.whatsapp.provider,
      providerMessageId: '',
      httpStatus: 0,
      attemptCount: 1,
      details: 'NOT CONFIGURED: WhatsApp order notifications are disabled in Admin Settings.',
      providerResponse: JSON.stringify({ error: 'WHATSAPP_NOTIFICATIONS_DISABLED_IN_SETTINGS' }),
      whatsappDirectUrl: waDirectUrl,
    };
    res.logId = recordNotificationLog(db, {
      orderCode: order.orderCode,
      eventType,
      payload: order,
      ...res,
    });
    return res;
  }

  if (!isValidWhatsAppNumber(status.whatsapp.recipient)) {
    const res: NotificationChannelResult = {
      channel: 'WHATSAPP',
      recipient: status.whatsapp.recipient,
      status: 'FAILED',
      provider: status.whatsapp.provider,
      providerMessageId: '',
      httpStatus: 400,
      attemptCount: 1,
      details: `FAILED: Configured Admin WhatsApp number (${status.whatsapp.recipient}) is invalid.`,
      providerResponse: JSON.stringify({
        error: 'INVALID_ADMIN_WHATSAPP_NUMBER',
        recipient: status.whatsapp.recipient,
      }),
      whatsappDirectUrl: waDirectUrl,
    };
    res.logId = recordNotificationLog(db, {
      orderCode: order.orderCode,
      eventType,
      payload: order,
      ...res,
    });
    return res;
  }

  const outcome = await sendWhatsAppViaTransport({
    recipientPhone: status.whatsapp.recipient,
    messageText: waText,
    order,
  });

  const res: NotificationChannelResult = {
    channel: 'WHATSAPP',
    recipient: `+${status.whatsapp.normalizedRecipient}`,
    status: outcome.status,
    provider: outcome.provider,
    providerMessageId: outcome.providerMessageId,
    httpStatus: outcome.httpStatus,
    attemptCount: outcome.attemptCount,
    details: outcome.details,
    providerResponse: outcome.providerResponse,
    whatsappDirectUrl: waDirectUrl,
  };
  res.logId = recordNotificationLog(db, {
    orderCode: order.orderCode,
    eventType,
    payload: order,
    ...res,
  });
  return res;
}

export async function dispatchNewOrderNotifications(
  db: Database.Database,
  order: OrderNotificationPayload,
  eventType: 'NEW_ORDER' | 'TEST_NOTIFICATION' = 'NEW_ORDER',
  channels: Array<'EMAIL' | 'WHATSAPP'> = ['EMAIL', 'WHATSAPP']
): Promise<NotificationChannelResult[]> {
  const results: NotificationChannelResult[] = [];

  for (const channel of channels) {
    const res = await dispatchSingleChannelNotification(db, channel, order, eventType);
    results.push(res);
  }

  const summary = results
    .map((r) => `${r.channel}(${r.recipient})=${r.status}`)
    .join(' · ');

  logAudit(db, {
    action:
      eventType === 'TEST_NOTIFICATION'
        ? 'ORDER_NOTIFICATION_TEST'
        : 'ORDER_NOTIFICATION_DISPATCHED',
    targetType: 'order',
    targetId: order.orderCode,
    details: summary,
  });

  return results;
}

/**
 * Retries a previously logged notification row (Email or WhatsApp) and increments its attempt_count.
 */
export async function retryNotificationLogById(
  db: Database.Database,
  logId: number
): Promise<NotificationChannelResult | null> {
  const row = db
    .prepare('SELECT * FROM notification_logs WHERE id = ?')
    .get(logId) as
    | {
        id: number;
        order_code: string;
        event_type: 'NEW_ORDER' | 'ORDER_VERIFIED' | 'TEST_NOTIFICATION';
        channel: 'EMAIL' | 'WHATSAPP';
        recipient: string;
        attempt_count: number;
        payload_json: string;
        whatsapp_direct_url: string;
      }
    | undefined;

  if (!row) return null;

  let orderPayload: OrderNotificationPayload | null = null;
  try {
    const parsed = JSON.parse(row.payload_json || '{}');
    if (parsed && parsed.orderCode) {
      orderPayload = parsed as OrderNotificationPayload;
    }
  } catch {
    orderPayload = null;
  }

  if (!orderPayload) {
    const dbOrder = db
      .prepare('SELECT * FROM orders WHERE order_code = ?')
      .get(row.order_code) as
      | {
          order_code: string;
          product_id: number;
          product_title_snapshot: string;
          amount_inr: number;
          customer_name: string;
          customer_email: string;
          utr_number: string;
          screenshot_filename: string;
          status: 'PENDING' | 'APPROVED' | 'REJECTED';
        }
      | undefined;

    orderPayload = dbOrder
      ? {
          orderCode: dbOrder.order_code,
          productId: dbOrder.product_id,
          productTitle: dbOrder.product_title_snapshot,
          amountInr: dbOrder.amount_inr,
          customerName: dbOrder.customer_name,
          customerEmail: dbOrder.customer_email,
          utrNumber: dbOrder.utr_number,
          screenshotFilename: dbOrder.screenshot_filename,
          status: dbOrder.status,
        }
      : {
          orderCode: row.order_code,
          productId: 1,
          productTitle: '5000+ Car Crash Reels Bundle',
          amountInr: 149,
          customerName: 'Customer',
          customerEmail: DEFAULT_ADMIN_NOTIFICATION_EMAIL,
          utrNumber: 'RETRYUTR',
          screenshotFilename: 'payment_proof.jpg',
          status: 'PENDING',
        };
  }

  const status = getNotificationTransportStatus(db);
  const baseUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const waText = buildOrderWhatsAppMessage(orderPayload, baseUrl);
  const waDirectUrl = buildWhatsAppDirectUrl(status.whatsapp.recipient, waText);

  let outcome: TransportCallOutcome;
  let targetRecipient = row.recipient;

  if (row.channel === 'EMAIL') {
    targetRecipient = status.email.recipient;
    const { subject, text, html } = buildOrderEmailContent(
      orderPayload,
      row.event_type === 'TEST_NOTIFICATION' ? 'TEST_NOTIFICATION' : 'NEW_ORDER',
      baseUrl
    );
    outcome = await sendEmailViaTransport({
      to: targetRecipient,
      subject,
      text,
      html,
    });
  } else {
    targetRecipient = `+${status.whatsapp.normalizedRecipient}`;
    outcome = await sendWhatsAppViaTransport({
      recipientPhone: status.whatsapp.recipient,
      messageText: waText,
      order: orderPayload,
    });
  }

  const totalAttempts = (Number(row.attempt_count) || 1) + outcome.attemptCount;

  db.prepare(
    `UPDATE notification_logs
     SET recipient = ?,
         status = ?,
         provider = ?,
         provider_message_id = ?,
         http_status = ?,
         attempt_count = ?,
         details = ?,
         provider_response = ?,
         whatsapp_direct_url = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    targetRecipient,
    outcome.status,
    outcome.provider,
    outcome.providerMessageId,
    outcome.httpStatus,
    totalAttempts,
    outcome.details,
    outcome.providerResponse.slice(0, 4000),
    row.channel === 'WHATSAPP' ? waDirectUrl : row.whatsapp_direct_url,
    row.id
  );

  logAudit(db, {
    action: 'ORDER_NOTIFICATION_RETRIED',
    targetType: 'notification_log',
    targetId: String(row.id),
    details: `${row.order_code} · ${row.channel} -> ${outcome.status} (Attempt #${totalAttempts})`,
  });

  return {
    logId: row.id,
    channel: row.channel,
    recipient: targetRecipient,
    status: outcome.status,
    provider: outcome.provider,
    providerMessageId: outcome.providerMessageId,
    httpStatus: outcome.httpStatus,
    attemptCount: totalAttempts,
    details: outcome.details,
    providerResponse: outcome.providerResponse,
    whatsappDirectUrl: row.channel === 'WHATSAPP' ? waDirectUrl : undefined,
  };
}

/**
 * Marks a notification log row as DELIVERED only when an authentic provider delivery confirmation webhook arrives.
 */
export function markNotificationDeliveredByProviderId(
  db: Database.Database,
  providerMessageId: string,
  rawReceipt: string
): boolean {
  const cleanId = providerMessageId.trim();
  if (!cleanId) return false;
  const info = db
    .prepare(
      `UPDATE notification_logs
       SET status = 'DELIVERED',
           details = details || ' · Delivery confirmed by provider receipt',
           provider_response = ?,
           updated_at = datetime('now')
       WHERE provider_message_id = ?`
    )
    .run(rawReceipt.slice(0, 4000), cleanId);
  return info.changes > 0;
}

export async function dispatchCustomerOrderStatusEmail(
  db: Database.Database,
  order: OrderNotificationPayload
): Promise<void> {
  const status = getNotificationTransportStatus(db);
  if (!status.customerEmailOnVerify || !status.email.configured) {
    return;
  }
  if (!isValidEmailAddress(order.customerEmail)) {
    return;
  }

  const baseUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const viewSlug = order.status === 'APPROVED' ? 'success' : 'rejected';
  const orderUrl = baseUrl
    ? `${baseUrl}/order/${encodeURIComponent(order.orderCode)}/${viewSlug}`
    : `/order/${order.orderCode}/${viewSlug}`;

  const isApproved = order.status === 'APPROVED';
  const subject = isApproved
    ? `Payment Approved — Your Digital Download is Unlocked (${order.orderCode}) | REHAN DIGITAL`
    : `Update on Your Order ${order.orderCode} | REHAN DIGITAL`;

  const text = isApproved
    ? [
        `Hello ${order.customerName},`,
        ``,
        `Your UPI payment for "${order.productTitle}" (₹${order.amountInr}, UTR: ${order.utrNumber}) has been manually verified and approved.`,
        `You can now sign in and download your private digital bundle from your order page:`,
        `${orderUrl}`,
        ``,
        `Thank you for choosing REHAN DIGITAL.`,
      ].join('\n')
    : [
        `Hello ${order.customerName},`,
        ``,
        `Your UPI payment submission for "${order.productTitle}" (Order ${order.orderCode}, UTR: ${order.utrNumber}) could not be verified.`,
        order.adminNote ? `Reason from Administrator: ${order.adminNote}` : '',
        `Please view your order status or contact support if you need assistance:`,
        `${orderUrl}`,
      ]
        .filter(Boolean)
        .join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#07090F; color:#F8FAFC; padding:24px; border-radius:12px; max-width:600px;">
      <span style="color:#3B82F6; font-size:12px; font-weight:700; letter-spacing:0.06em; text-transform:uppercase;">REHAN DIGITAL</span>
      <h2 style="margin:8px 0 12px; font-size:20px; color:#FFFFFF;">
        ${isApproved ? 'Your Digital Product Is Unlocked' : 'Payment Verification Update'}
      </h2>
      <p style="font-size:14px; color:#E2E8F0; line-height:1.6;">
        Hello ${escapeHtml(order.customerName)},
      </p>
      <p style="font-size:14px; color:#E2E8F0; line-height:1.6;">
        ${
          isApproved
            ? `Your UPI payment of <strong>₹${Number(order.amountInr)}</strong> (UTR: <code>${escapeHtml(order.utrNumber)}</code>) for <strong>${escapeHtml(order.productTitle)}</strong> has been verified and approved by our administrator.`
            : `Your UPI payment submission for <strong>${escapeHtml(order.productTitle)}</strong> (Order <code>${escapeHtml(order.orderCode)}</code>) could not be matched to a verified credit.`
        }
      </p>
      ${
        order.adminNote
          ? `<p style="font-size:13px; color:#CBD5E1; background:#0E131F; padding:12px; border-radius:8px;"><strong>Note:</strong> ${escapeHtml(order.adminNote)}</p>`
          : ''
      }
      ${
        baseUrl
          ? `<div style="margin-top:18px;">
               <a href="${escapeHtml(orderUrl)}" style="display:inline-block; background:#2563EB; color:#FFFFFF; text-decoration:none; padding:10px 18px; border-radius:8px; font-size:13px; font-weight:600;">
                 ${isApproved ? 'Access Your Digital Download' : 'View Order Status'}
               </a>
             </div>`
          : ''
      }
    </div>
  `;

  try {
    const outcome = await sendEmailViaTransport({
      to: order.customerEmail,
      subject,
      text,
      html,
    });
    recordNotificationLog(db, {
      orderCode: order.orderCode,
      eventType: 'ORDER_VERIFIED',
      channel: 'EMAIL',
      recipient: order.customerEmail,
      status: outcome.status,
      provider: outcome.provider,
      providerMessageId: outcome.providerMessageId,
      httpStatus: outcome.httpStatus,
      attemptCount: outcome.attemptCount,
      details: `Customer ${order.status} email: ${outcome.details}`,
      providerResponse: outcome.providerResponse,
      payload: order,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Customer email failed';
    recordNotificationLog(db, {
      orderCode: order.orderCode,
      eventType: 'ORDER_VERIFIED',
      channel: 'EMAIL',
      recipient: order.customerEmail,
      status: 'FAILED',
      provider: status.email.provider,
      providerMessageId: '',
      httpStatus: 0,
      attemptCount: 1,
      details: errMsg,
      providerResponse: JSON.stringify({ error: errMsg }),
      payload: order,
    });
  }
}

export async function dispatchAdminPasswordResetCodeEmail(
  toEmail: string,
  resetCode: string
): Promise<{ ok: boolean; status: NotificationDeliveryStatus; details: string }> {
  const subject = 'REHAN DIGITAL — Admin Password Reset Verification Code';
  const text = [
    'REHAN DIGITAL — Administrator Security Verification',
    '',
    `Your one-time 6-digit Admin Password Reset Code is: ${resetCode}`,
    '',
    'This code expires in 10 minutes. Enter it on the /admin Password Reset screen along with your new password.',
    'If you did not request this reset, please ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#07090F; color:#F8FAFC; padding:24px; border-radius:12px; max-width:560px;">
      <span style="color:#3B82F6; font-size:12px; font-weight:700; letter-spacing:0.06em; text-transform:uppercase;">REHAN DIGITAL SECURITY</span>
      <h2 style="margin:8px 0 12px; font-size:20px; color:#FFFFFF;">Admin Password Reset Code</h2>
      <p style="font-size:14px; color:#E2E8F0; line-height:1.6;">
        Use the one-time verification code below to set your new Administrator password:
      </p>
      <div style="margin:16px 0; padding:14px 18px; background:#0E131F; border:1px solid rgba(59,130,246,0.35); border-radius:10px; font-family:monospace; font-size:24px; font-weight:700; letter-spacing:0.25em; color:#60A5FA; text-align:center;">
        ${escapeHtml(resetCode)}
      </div>
      <p style="font-size:12px; color:#94A3B8; line-height:1.5;">
        This code expires in 10 minutes and can only be used once.
      </p>
    </div>
  `;

  try {
    const outcome = await sendEmailViaTransport({
      to: toEmail,
      subject,
      text,
      html,
    });
    return {
      ok: outcome.status === 'ACCEPTED BY PROVIDER' || outcome.status === 'DELIVERED',
      status: outcome.status,
      details: outcome.details,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      details: err instanceof Error ? err.message : 'Failed to send reset code email.',
    };
  }
}

