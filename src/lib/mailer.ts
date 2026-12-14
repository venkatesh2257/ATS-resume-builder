import nodemailer from "nodemailer";

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendVerificationEmail(to: string, name: string, verifyUrl: string): Promise<boolean> {
  if (!isSmtpConfigured()) {
    return false;
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject: "Verify your AutoApply Open account",
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;">
        <h2 style="margin-bottom:8px;">Verify your email address</h2>
        <p>Hi ${name || "there"},</p>
        <p>Thanks for creating an account on <strong>AutoApply Open</strong>. Please verify your email address to activate your account:</p>
        <p style="margin:24px 0;">
          <a href="${verifyUrl}" style="background:#10b981;color:#09090b;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">
            Verify Email Address
          </a>
        </p>
        <p style="color:#666;font-size:12px;">Or copy this link: ${verifyUrl}</p>
        <p style="color:#666;font-size:12px;">This link expires in 24 hours.</p>
      </div>
    `,
  });

  return true;
}
