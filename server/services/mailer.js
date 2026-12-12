// Outbound email service using Nodemailer (Gmail App Password or any SMTP server).
// Required env vars for Gmail SMTP:
//   SMTP_HOST=smtp.gmail.com
//   SMTP_PORT=465
//   SMTP_USER=your.email@gmail.com
//   SMTP_PASS=your-16-char-gmail-app-password
//   SMTP_FROM="Bazm Restaurant <your.email@gmail.com>"
const nodemailer = require('nodemailer');

let cachedTransporter = null;
let cachedKey = '';

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT) || 465;
  const user = process.env.SMTP_USER || '';
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, ''); // Gmail app passwords often copied with spaces
  const key = `${host}:${port}:${user}:${pass.length}`;

  if (cachedTransporter && cachedKey === key) return cachedTransporter;

  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  cachedKey = key;
  return cachedTransporter;
}

function fromAddress() {
  return process.env.SMTP_FROM || `Bazm Restaurant <${process.env.SMTP_USER}>`;
}

async function sendSignupOtpEmail({ to, name, code }) {
  if (!isSmtpConfigured()) return { sent: false };
  const transporter = getTransporter();
  const safeName = String(name || 'Guest').replace(/[<>]/g, '');

  await transporter.sendMail({
    from: fromAddress(),
    to,
    subject: `${code} is your Bazm verification code`,
    text: `Assalam o Alaikum ${safeName},\n\nYour Bazm Restaurant email verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not create an account, you can safely ignore this email.`,
    html: `
      <div style="font-family:Segoe UI,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#faf8f4;border-radius:12px;border:1px solid #e6dfd1;">
        <h2 style="margin:0 0 8px;color:#14532d;font-family:Georgia,serif;">Bazm Restaurant</h2>
        <p style="margin:0 0 16px;color:#374151;font-size:15px;">Assalam o Alaikum ${safeName},</p>
        <p style="margin:0 0 16px;color:#374151;font-size:15px;">Use the 6-digit code below to verify your email address and finish creating your account:</p>
        <div style="text-align:center;margin:20px 0;padding:16px;background:#ffffff;border:1px solid #d1d5db;border-radius:10px;font-size:28px;font-weight:700;letter-spacing:8px;color:#14532d;">
          ${code}
        </div>
        <p style="margin:0;color:#6b7280;font-size:13px;">This code expires in 10 minutes. If you didn't request this, you can safely ignore this email.</p>
      </div>
    `,
  });
  return { sent: true };
}

async function sendPasswordResetEmail({ to, name, code }) {
  if (!isSmtpConfigured()) return { sent: false };
  const transporter = getTransporter();
  const safeName = String(name || 'Guest').replace(/[<>]/g, '');

  await transporter.sendMail({
    from: fromAddress(),
    to,
    subject: `${code} is your Bazm password reset code`,
    text: `Assalam o Alaikum ${safeName},\n\nYour Bazm Restaurant password reset code is: ${code}\n\nThis code expires in 15 minutes. If you did not request a password reset, please ignore this email.`,
    html: `
      <div style="font-family:Segoe UI,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#faf8f4;border-radius:12px;border:1px solid #e6dfd1;">
        <h2 style="margin:0 0 8px;color:#14532d;font-family:Georgia,serif;">Bazm Restaurant</h2>
        <p style="margin:0 0 16px;color:#374151;font-size:15px;">Assalam o Alaikum ${safeName},</p>
        <p style="margin:0 0 16px;color:#374151;font-size:15px;">Enter this 6-digit code to reset your password:</p>
        <div style="text-align:center;margin:20px 0;padding:16px;background:#ffffff;border:1px solid #d1d5db;border-radius:10px;font-size:28px;font-weight:700;letter-spacing:8px;color:#14532d;">
          ${code}
        </div>
        <p style="margin:0;color:#6b7280;font-size:13px;">This code expires in 15 minutes. If you didn't request a password reset, you can safely ignore this email.</p>
      </div>
    `,
  });
  return { sent: true };
}

module.exports = {
  isSmtpConfigured,
  sendSignupOtpEmail,
  sendPasswordResetEmail,
};
