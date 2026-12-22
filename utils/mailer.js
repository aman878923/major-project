const nodemailer = require("nodemailer");

function getGmailCredentials() {
  const user = process.env.GMAIL_USER?.trim();
  const rawPass = process.env.GMAIL_APP_PASSWORD?.trim();
  const pass = rawPass ? rawPass.replace(/\s+/g, "") : "";
  return { user, pass };
}

function getResendApiKey() {
  return process.env.RESEND_API_KEY?.trim() || "";
}

function getBrevoApiKey() {
  return process.env.BREVO_API_KEY?.trim() || "";
}

function getActiveProvider() {
  if (getBrevoApiKey()) return "brevo";
  if (getResendApiKey()) return "resend";
  const { user, pass } = getGmailCredentials();
  if (user && pass) return "gmail";
  return null;
}

function isMailConfigured() {
  return Boolean(getActiveProvider());
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseFromAddress(rawFrom, fallbackEmail) {
  const value = (rawFrom || "").trim();
  if (!value) return { name: "Wanderlust", email: fallbackEmail };
  const match = value.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
  if (match) {
    return {
      name: (match[1] || "Wanderlust").trim(),
      email: match[2].trim(),
    };
  }
  return { name: "Wanderlust", email: value };
}

function buildResetEmailContent({ username, resetUrl, expiresMinutes }) {
  const safeUser = escapeHtml(username || "there");
  const safeUrl = escapeHtml(resetUrl);
  const subject = "Reset your Wanderlust password";

  const text = [
    `Hi ${username || "there"},`,
    "",
    "We received a request to reset your Wanderlust password.",
    `Reset your password using this link (expires in ${expiresMinutes} minutes and can only be used once):`,
    resetUrl,
    "",
    "If you didn't request this, you can safely ignore this email. Your password will not change.",
  ].join("\n");

  const html = `
<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f7f5ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1b2621;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#fffefa;border:1px solid #dcdbd0;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;background:#215746;color:#ffffff;">
          <strong style="font-size:20px;letter-spacing:-0.02em;">Wanderlust</strong>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          <h1 style="margin:0 0 12px;font-size:22px;color:#1b2621;">Reset your password</h1>
          <p style="margin:0 0 16px;line-height:1.6;color:#56635c;">Hi ${safeUser}, we received a request to reset the password for your Wanderlust account.</p>
          <p style="margin:0 0 24px;">
            <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;background:#215746;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;">Reset Password</a>
          </p>
          <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#56635c;">
            This link expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.
          </p>
          <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#7c8981;word-break:break-all;">
            If the button doesn&rsquo;t work, paste this link into your browser:<br />
            <a href="${safeUrl}" style="color:#215746;">${safeUrl}</a>
          </p>
          <hr style="border:none;border-top:1px solid #eae8de;margin:20px 0;" />
          <p style="margin:0;font-size:12px;color:#7c8981;">
            If you didn&rsquo;t ask to reset your password, you can safely ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  return { subject, text, html };
}

async function sendViaBrevo({ to, subject, text, html }) {
  const apiKey = getBrevoApiKey();
  const { user } = getGmailCredentials();
  const sender = parseFromAddress(process.env.MAIL_FROM, user);
  if (!sender.email) {
    throw new Error("Set MAIL_FROM (or GMAIL_USER) to a verified sender email for Brevo.");
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Brevo API error (${response.status}): ${body || response.statusText}`);
  }
}

async function sendViaResend({ to, subject, text, html }) {
  const apiKey = getResendApiKey();
  const from = process.env.MAIL_FROM?.trim() || "Wanderlust <onboarding@resend.dev>";

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, html, text }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Resend API error (${response.status}): ${body || response.statusText}`);
  }
}

async function sendViaGmailSmtp({ to, subject, text, html }) {
  const { user, pass } = getGmailCredentials();
  const from = process.env.MAIL_FROM?.trim() || `"Wanderlust" <${user}>`;
  const port = Number(process.env.SMTP_PORT) || 465;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user, pass },
    family: 4, // avoid IPv6 hang on some hosts
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  await transporter.sendMail({ from, to, subject, text, html });
}

async function sendPasswordResetEmail({ to, username, resetUrl, expiresMinutes = 60 }) {
  const provider = getActiveProvider();
  if (!provider) {
    throw new Error("Email delivery is not configured (set BREVO_API_KEY, RESEND_API_KEY, or GMAIL_USER + GMAIL_APP_PASSWORD).");
  }

  const content = buildResetEmailContent({ username, resetUrl, expiresMinutes });

  if (provider === "brevo") return sendViaBrevo({ to, ...content });
  if (provider === "resend") return sendViaResend({ to, ...content });
  return sendViaGmailSmtp({ to, ...content });
}

async function sendBookingNotificationEmail({ to, subject, heading, bodyText, actionUrl, actionLabel = "View booking" }) {
  const provider = getActiveProvider();
  if (!provider || !to) return false;

  const safeHeading = escapeHtml(heading || subject);
  const safeBody = escapeHtml(bodyText || "").replace(/\n/g, "<br />");
  const safeUrl = actionUrl ? escapeHtml(actionUrl) : "";
  const safeLabel = escapeHtml(actionLabel);

  const text = [heading, "", bodyText, actionUrl ? `\n${actionLabel}: ${actionUrl}` : ""].filter(Boolean).join("\n");
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1b1b18; line-height: 1.6; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 12px; color: #215746;">${safeHeading}</h2>
      <p style="margin: 0 0 18px;">${safeBody}</p>
      ${safeUrl ? `<p style="margin: 24px 0;"><a href="${safeUrl}" style="display: inline-block; background: #215746; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 999px; font-weight: 600;">${safeLabel}</a></p>` : ""}
      <p style="margin-top: 24px; font-size: 12px; color: #75756e;">Wanderlust Stays</p>
    </div>
  `;

  if (provider === "brevo") return sendViaBrevo({ to, subject, text, html });
  if (provider === "resend") return sendViaResend({ to, subject, text, html });
  return sendViaGmailSmtp({ to, subject, text, html });
}

async function sendSecurityAlertEmail({ to, username, eventTitle, eventDetails, actionUrl }) {
  const provider = getActiveProvider();
  if (!provider || !to) return false;

  const subject = `Wanderlust security alert: ${eventTitle}`;
  const heading = eventTitle;
  const bodyText = `Hi ${username || "there"},\n\n${eventDetails}\n\nIf you did not make this change, reset your password and sign out other devices from Account Settings immediately.`;

  return sendBookingNotificationEmail({
    to,
    subject,
    heading,
    bodyText,
    actionUrl,
    actionLabel: "Review Account Settings",
  });
}

module.exports = {
  isMailConfigured,
  getActiveProvider,
  sendPasswordResetEmail,
  sendBookingNotificationEmail,
  sendSecurityAlertEmail,
};
