import nodemailer from 'nodemailer';

export interface ContactRequest {
  type: 'email_capture' | 'inquiry' | 'quote_request';
  leadId: string; email: string; source: string;
  name?: string; category?: string; condition?: string; message?: string;
  phone?: string; service?: string; location?: string; timeframe?: string;
  clinicId?: string; clinicName?: string; shareWithClinics?: boolean;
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

/** Contacts belong to the operational inbox, never to analytics. */
export async function deliverContact(contact: ContactRequest, config: DeliveryConfig = configFromEnv()): Promise<boolean> {
  const { user, appPassword, recipient } = config;
  if (!contactDeliveryConfigured(config) || !user || !appPassword || !recipient) return false;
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
      'Email: ' + contact.email,
      ...(contact.name ? ['Name: ' + contact.name] : []),
      ...(contact.category ? ['Category: ' + contact.category] : []),
      ...(contact.condition ? ['Condition: ' + contact.condition] : []),
      ...(contact.phone ? ['Phone: ' + contact.phone] : []),
      ...(contact.service ? ['Quote for: ' + contact.service] : []),
      ...(contact.location ? ['Where: ' + contact.location] : []),
      ...(contact.timeframe ? ['When: ' + contact.timeframe] : []),
      ...(contact.clinicName ? ['Asked from the listing of: ' + contact.clinicName + (contact.clinicId ? ' (' + contact.clinicId + ')' : '')] : []),
      ...(quote ? ['May share with clinics: ' + (contact.shareWithClinics ? 'yes' : 'NO. Answer it yourself; do not forward these details.')] : []),
      ...(contact.message ? ['Message: ' + contact.message] : []),
      'Source: ' + contact.source,
      'Consented attribution: ' + JSON.stringify(contact.attribution),
      '', 'This is a contact request, not an accepted provider referral or booking.',
    ].join('\n'),
    // An unchanged request sent again keeps its ID, so the repeat carries the same Message-ID.
    messageId: '<contact.' + contact.leadId + '@' + user.split('@')[1] + '>',
  };
  try {
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user, pass: appPassword },
      // Give up while the visitor is still waiting, so they are told it was not sent.
      connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 8_000,
    });
    const result = await transport.sendMail(message);
    if (result.accepted.length > 0) return true;
    console.error('Contact delivery failed', { code: 'NOT_ACCEPTED' });
    return false;
  } catch (error) {
    // Say why, never what: the text of a mail error can contain an address.
    const { code, responseCode, command } = (error ?? {}) as { code?: string; responseCode?: number; command?: string };
    console.error('Contact delivery failed', { code, responseCode, command });
    return false;
  }
}
