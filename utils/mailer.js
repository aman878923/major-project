const nodemailer = require("nodemailer");

function getGmailCredentials() {
  const user = process.env.GMAIL_USER?.trim();
  const rawPass = process.env.GMAIL_APP_PASSWORD?.trim();
  const pass = rawPass ? rawPass.replace(/\s+/g, "") : "";
  return { user, pass };
}

function isMailConfigured() {
  const { user, pass } = getGmailCredentials();
  return Boolean(user && pass);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createTransporter() {
  const { user, pass } = getGmailCredentials();
  if (!user || !pass) {
    throw new Error("Gmail SMTP credentials (GMAIL_USER, GMAIL_APP_PASSWORD) are not configured.");
  }
  return nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });
}

async function sendPasswordResetEmail({ to, username, resetUrl, expiresMinutes = 60 }) {
  const { user } = getGmailCredentials();
  const from = process.env.MAIL_FROM?.trim() || `"Wanderlust" <${user}>`;
  const safeUser = escapeHtml(username || "there");
  const safeUrl = escapeHtml(resetUrl);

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

  const transporter = createTransporter();
  await transporter.sendMail({
    from,
    to,
    subject: "Reset your Wanderlust password",
    text,
    html,
  });
}

module.exports = { isMailConfigured, sendPasswordResetEmail };
