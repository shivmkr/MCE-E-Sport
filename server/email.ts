import nodemailer from 'nodemailer';

interface SendEmailParams {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

export interface EmailSendResult {
  sent: boolean;
  provider: 'resend' | 'smtp' | 'none';
  error?: string;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendTransactionalEmail(params: SendEmailParams): Promise<EmailSendResult> {
  const to = params.to.trim();
  if (!to) return { sent: false, provider: 'none', error: 'Recipient missing' };

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const fromAddress = (
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    'College Esports Championship <shivamkumarsv616@gmail.com>'
  ).trim();

  // Option 1: Resend HTTPS API
  if (resendApiKey) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [to],
          reply_to: params.replyTo || undefined,
          subject: params.subject,
          text: params.text,
          html: params.html,
        }),
      });
      if (!response.ok) {
        const errBody = await response.text();
        console.warn('Resend email delivery failed:', response.status, errBody);
        return { sent: false, provider: 'resend', error: 'Email service returned an error' };
      }
      return { sent: true, provider: 'resend' };
    } catch (err: any) {
      console.warn('Resend request failed:', err?.message);
      return { sent: false, provider: 'resend', error: 'Email delivery unavailable' };
    }
  }

  // Option 2: Nodemailer SMTP
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from: fromAddress,
        to,
        replyTo: params.replyTo || undefined,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
      return { sent: true, provider: 'smtp' };
    } catch (err: any) {
      console.warn('SMTP email delivery failed:', err?.message);
      return { sent: false, provider: 'smtp', error: 'SMTP delivery unavailable' };
    }
  }

  return { sent: false, provider: 'none' };
}

function resolveGameTitle(game: string, gameTitle?: string): string {
  if (gameTitle && gameTitle.trim()) return gameTitle.trim();
  if (game === 'freefire') return 'Free Fire';
  if (game === 'bgmi') return 'BGMI';
  return game.toUpperCase();
}

export async function sendRegistrationConfirmationEmail(opts: {
  to: string;
  registrationId: string;
  teamName: string;
  game: string;
  gameTitle?: string;
  teamSize?: number;
  captainName: string;
  entryFee: number;
  paymentStatus: string;
}) {
  const gameTitle = resolveGameTitle(opts.game, opts.gameTitle);
  const squadCount = opts.teamSize || 4;
  const safeName = escapeHtml(opts.captainName);
  const safeTeam = escapeHtml(opts.teamName);
  const safeId = escapeHtml(opts.registrationId);

  const text = [
    `Hello ${opts.captainName},`,
    '',
    `Your squad "${opts.teamName}" has been registered for ${gameTitle} in the College Esports Championship.`,
    `Registration ID: ${opts.registrationId}`,
    `Entry Fee: ₹${opts.entryFee} per ${squadCount}-player team`,
    `Payment Status: ${opts.paymentStatus}`,
    '',
    `Your team will be confirmed once an administrator verifies your ₹${opts.entryFee} squad payment.`,
    'Support Contact: shivamkumarsv616@gmail.com | +91 8578828580',
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;background:#080B14;color:#FFFFFF;padding:24px;border-radius:12px;">
      <h2 style="color:#A78BFA;margin:0 0 12px;">College Esports Championship</h2>
      <p>Hello ${safeName},</p>
      <p>Your squad <strong>${safeTeam}</strong> has been registered for <strong>${escapeHtml(gameTitle)}</strong>.</p>
      <p><strong>Registration ID:</strong> <code>${safeId}</code><br/>
      <strong>Entry Fee:</strong> ₹${opts.entryFee} per ${squadCount}-player squad<br/>
      <strong>Payment Status:</strong> ${escapeHtml(opts.paymentStatus)}</p>
      <p style="color:#9CA3AF;font-size:13px;">Support: shivamkumarsv616@gmail.com · 8578828580</p>
    </div>
  `;

  return sendTransactionalEmail({
    to: opts.to,
    subject: `[${opts.registrationId}] Squad Registration Received — ${gameTitle}`,
    text,
    html,
  });
}

export async function sendNewRegistrationAdminEmail(opts: {
  adminEmail: string;
  registrationId: string;
  teamName: string;
  game: string;
  gameTitle?: string;
  captainName: string;
  captainEmail: string;
  captainPhone: string;
  college: string;
  transactionId?: string;
  paymentStatus: string;
}) {
  const gameTitle = resolveGameTitle(opts.game, opts.gameTitle);
  const safeTeam = escapeHtml(opts.teamName);
  const safeId = escapeHtml(opts.registrationId);
  const safeCaptain = escapeHtml(opts.captainName);
  const safeEmail = escapeHtml(opts.captainEmail);
  const safePhone = escapeHtml(opts.captainPhone);
  const safeCollege = escapeHtml(opts.college);
  const safeTx = escapeHtml(opts.transactionId || 'Not submitted yet');

  const text = [
    `New Squad Registration — ${gameTitle}`,
    '',
    `Registration ID: ${opts.registrationId}`,
    `Team Name: ${opts.teamName}`,
    `Captain: ${opts.captainName} (${opts.captainPhone})`,
    `Leader Email: ${opts.captainEmail}`,
    `College: ${opts.college}`,
    `Payment UTR: ${opts.transactionId || 'Not submitted yet'}`,
    `Payment Status: ${opts.paymentStatus}`,
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;background:#080B14;color:#FFFFFF;padding:24px;border-radius:12px;">
      <h2 style="color:#A78BFA;margin:0 0 12px;">New ${escapeHtml(gameTitle)} Registration (${safeId})</h2>
      <p><strong>Team:</strong> ${safeTeam}<br/>
      <strong>Captain:</strong> ${safeCaptain} (${safePhone})<br/>
      <strong>Email:</strong> ${safeEmail}<br/>
      <strong>College:</strong> ${safeCollege}<br/>
      <strong>Transaction / UTR:</strong> <code>${safeTx}</code><br/>
      <strong>Status:</strong> ${escapeHtml(opts.paymentStatus)}</p>
    </div>
  `;

  return sendTransactionalEmail({
    to: opts.adminEmail,
    replyTo: opts.captainEmail,
    subject: `[New Team] ${opts.registrationId} — ${opts.teamName} (${gameTitle})`,
    text,
    html,
  });
}

export async function sendApprovalConfirmationEmail(opts: {
  to: string;
  registrationId: string;
  teamName: string;
  game: string;
  gameTitle?: string;
  entryFee?: number;
}) {
  const gameTitle = resolveGameTitle(opts.game, opts.gameTitle);
  const fee = opts.entryFee ?? 99;
  const text = [
    `Congratulations! Team "${opts.teamName}" (${opts.registrationId}) is now APPROVED for ${gameTitle}.`,
    `Your ₹${fee} squad payment has been verified by the organizing committee.`,
    'Visit the Check Status or Match Schedule pages to view your group and match times.',
  ].join('\n');

  return sendTransactionalEmail({
    to: opts.to,
    subject: `[${opts.registrationId}] Team Approved & Payment Verified — ${gameTitle}`,
    text,
  });
}

export async function sendAdminPasswordResetEmail(opts: {
  to: string;
  resetCode: string;
  expiresMinutes: number;
}) {
  const text = [
    'College Esports Championship — Super Admin Password Reset',
    '',
    `Use this one-time verification code within ${opts.expiresMinutes} minutes to reset your password:`,
    opts.resetCode,
    '',
    'If you did not request a password reset, ignore this email.',
  ].join('\n');

  return sendTransactionalEmail({
    to: opts.to,
    subject: 'Admin Password Reset Verification Code — College Esports Championship',
    text,
  });
}

export async function sendSupportNotificationEmail(opts: {
  adminEmail: string;
  senderName: string;
  senderEmail: string;
  registrationId?: string;
  subject: string;
  message: string;
}) {
  const safeSender = escapeHtml(opts.senderName);
  const safeSenderEmail = escapeHtml(opts.senderEmail);
  const safeReg = escapeHtml(opts.registrationId || 'Not provided');
  const safeSubject = escapeHtml(opts.subject);
  const safeMsg = escapeHtml(opts.message).replace(/\n/g, '<br/>');

  const text = [
    'New Support Inquiry — College Esports Championship',
    '',
    `From: ${opts.senderName} <${opts.senderEmail}>`,
    `Registration ID: ${opts.registrationId || 'Not provided'}`,
    `Subject: ${opts.subject}`,
    '',
    'Message:',
    opts.message,
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;background:#080B14;color:#FFFFFF;padding:24px;border-radius:12px;">
      <h2 style="color:#A78BFA;margin:0 0 12px;">New Support Inquiry</h2>
      <p><strong>From:</strong> ${safeSender} (${safeSenderEmail})<br/>
      <strong>Registration ID:</strong> ${safeReg}<br/>
      <strong>Subject:</strong> ${safeSubject}</p>
      <div style="background:#111827;padding:14px;border-radius:8px;border:1px solid #374151;color:#E5E7EB;">
        ${safeMsg}
      </div>
    </div>
  `;

  return sendTransactionalEmail({
    to: opts.adminEmail,
    replyTo: opts.senderEmail,
    subject: `[Support] ${opts.subject}${opts.registrationId ? ` (${opts.registrationId})` : ''}`,
    text,
    html,
  });
}
