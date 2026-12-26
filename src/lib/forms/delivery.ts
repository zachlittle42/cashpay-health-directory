import nodemailer from 'nodemailer';
import type { ReportedChoice } from './sharing';

export interface ContactRequest {
  type: 'email_capture' | 'inquiry' | 'quote_request';
  leadId: string; email: string; source: string;
  name?: string; category?: string; condition?: string; message?: string;
  phone?: string; service?: string; location?: string; timeframe?: string;
  clinicId?: string; clinicName?: string; shareWithClinics?: boolean; choice?: ReportedChoice;
  attribution: Record<string, string | number | boolean>;
}
export interface DeliveryMessage { from: string; to: string; replyTo: string; subject: string; text: string; messageId: string }
/** The Google Workspace mailbox that sends, its app password, and the inbox that receives. */
export interface DeliveryConfig { user?: string; appPassword?: string; recipient?: string }

const ADDRESS = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;
const trimmed = (value?: string) => value?.trim() || undefined;

function configFromEnv(): DeliveryConfig {
  return {
    user: trimmed(process.env.GOOGLE_SMTP_USER),
    // Google shows an app password in four groups. The spaces are not part of it.
    appPassword: process.env.GOOGLE_APP_PASSWORD?.replace(/\s+/g, '') || undefined,
    recipient: trimmed(process.env.LEAD_NOTIFICATION_EMAIL),
  };
}

export function contactDeliveryConfigured(config: DeliveryConfig = configFromEnv()): boolean {
  return Boolean(config.appPassword && config.user && ADDRESS.test(config.user) && config.recipient && ADDRESS.test(config.recipient));
}

export type DeliveryOutcome = 'accepted' | 'not_sent' | 'unconfirmed';

const sharingLabels: Record<ReportedChoice, string> = {
  internal: 'Scout only.',
  named: 'Listed clinic only.',
  comparison: 'Comparison help requested. Confirm the clinics and details with the visitor first.',
  hold: 'Hold for review.',
};

function sharingNotice(contact: ContactRequest): string[] {
  if (contact.type === 'email_capture') return [];
  const choice = contact.type === 'inquiry' ? 'internal' : contact.choice ?? 'hold';
  return [
    'Clinic sharing: ' + sharingLabels[choice],
    'This describes the visitor’s choice. Do not forward without separate confirmation.',
  ];
}

// This is plain text. Prefix continuation lines so visitor text cannot look
// like a second sharing instruction or an independent notification field.
const detail = (value: string) => value.replace(/\r\n|[\r\n\v\f\u0085\u2028\u2029]/g, '\n> ');

/** Contacts belong to the operational inbox, never to analytics. */
export async function deliverContact(contact: ContactRequest, config: DeliveryConfig = configFromEnv()): Promise<DeliveryOutcome> {
  const { user, appPassword, recipient } = config;
  if (!contactDeliveryConfigured(config) || !user || !appPassword || !recipient) return 'not_sent';
  const quote = contact.type === 'quote_request';
  const message: DeliveryMessage = {
    // Gmail sends as the signed-in mailbox, or as an address that mailbox is set up to send as.
    from: trimmed(process.env.LEAD_FROM_EMAIL) || 'VitalityScout <' + user + '>',
    to: recipient,
    // Replying answers the person who wrote in, not the mailbox that sent the notice.
    replyTo: contact.email,
    // A quote request names what and where, so the inbox can be worked at a glance.
    subject: 'VitalityScout ' + (quote ? 'quote request: ' + contact.service + (contact.location ? ' in ' + contact.location : '') : contact.type) + ' — ' + contact.leadId,
    text: [
      'Contact ID: ' + contact.leadId, 'Type: ' + contact.type,
      ...sharingNotice(contact),
      // A name can itself end in an ID-like string. Report only the separate, validated field here.
      ...(quote ? ['Reported listing ID (unverified): ' + (contact.clinicId ?? 'unavailable')] : []),
      'Email: ' + contact.email,
      ...(contact.name ? ['Name: ' + detail(contact.name)] : []),
      ...(contact.category ? ['Category: ' + contact.category] : []),
      ...(contact.condition ? ['Condition: ' + detail(contact.condition)] : []),
      ...(contact.phone ? ['Phone: ' + contact.phone] : []),
      ...(contact.service ? ['Quote for: ' + contact.service] : []),
      ...(contact.location ? ['Where: ' + contact.location] : []),
      ...(contact.timeframe ? ['When: ' + contact.timeframe] : []),
      ...(contact.clinicName ? ['Asked from the listing of: ' + contact.clinicName + (contact.clinicId ? ' (' + contact.clinicId + ')' : '')] : []),
      ...(contact.message ? ['Message: ' + detail(contact.message)] : []),
      'Source: ' + contact.source,
      'Consented attribution: ' + JSON.stringify(contact.attribution),
      '', 'This is a contact request, not an accepted provider referral or booking.',
    ].join('\n'),
    // An unchanged request sent again keeps its ID, so the repeat carries the same Message-ID.
    messageId: '<contact.' + contact.leadId + '@' + user.split('@')[1] + '>',
  };
  let sending = false;
  try {
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user, pass: appPassword },
      // A socket timeout after submission is ambiguous, unlike a setup failure.
      connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 8_000,
    });
    sending = true;
    const result = await transport.sendMail(message);
    if (result.accepted.length === 1 && result.accepted[0].toLowerCase() === recipient.toLowerCase()
        && !result.rejected.length) return 'accepted';
    if (result.accepted.length === 0 && result.rejected.some(address => address.toLowerCase() === recipient.toLowerCase())) {
      console.error('Contact delivery failed', { code: 'NOT_ACCEPTED' });
      return 'not_sent';
    }
    // Missing or contradictory recipient evidence is never a confirmation.
    console.error('Contact delivery unconfirmed', { code: 'UNEXPECTED_RESULT' });
    return 'unconfirmed';
  } catch (error) {
    // Never log the error text, address, response or body. A command of CONN
    // alone is insufficient. Nodemailer uses it for mid-message socket loss too.
    const { code, responseCode, command, timeoutType } = (error ?? {}) as {
      code?: string; responseCode?: number; command?: string; timeoutType?: string;
    };
    const setup = code === 'EAUTH' || code === 'EDNS' || code === 'EENVELOPE'
      || (code === 'ETIMEDOUT' && ['CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT'].includes(timeoutType ?? ''));
    const rejected = responseCode !== undefined && responseCode >= 400 && responseCode < 600;
    const failed = !sending || setup || rejected;
    console.error(failed ? 'Contact delivery failed' : 'Contact delivery unconfirmed', { code, responseCode, command });
    return failed ? 'not_sent' : 'unconfirmed';
  }
}
