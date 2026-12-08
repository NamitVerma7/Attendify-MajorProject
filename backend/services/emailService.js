const nodemailer = require('nodemailer');
const env = require('../config/env');
const logger = require('../utils/logger');

let transporter = null;

const isPlaceholder = (val) =>
  !val || val.includes('your_email@example.com') || val.includes('your_app_password');

const isSmtpConfigured = () =>
  env.NODE_ENV !== 'test' &&
  Boolean(env.SMTP_HOST) &&
  !isPlaceholder(env.SMTP_USER) &&
  !isPlaceholder(env.SMTP_PASS);

const getTransporter = () => {
  if (!isSmtpConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return transporter;
};

const sendEmail = async ({ to, subject, text, html }) => {
  const activeTransporter = getTransporter();
  if (!activeTransporter) {
    logger.info('SMTP not configured; email delivery skipped in dev/test mode', { to, subject });
    return { delivered: false, skipped: true };
  }

  const info = await activeTransporter.sendMail({
    from: env.EMAIL_FROM,
    to,
    subject,
    text,
    html,
  });

  return { delivered: true, messageId: info.messageId };
};

const sendPasswordResetEmail = async ({ to, fullName, resetUrl }) => {
  return sendEmail({
    to,
    subject: 'Reset Your Attendify Password',
    text: `Hello ${fullName},\n\nUse the link below within 30 minutes to reset your password:\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: `
      <div style="font-family: Inter, Arial, sans-serif; color: #30352F; max-width: 520px; margin: 0 auto;">
        <h2 style="color: #294B32;">Reset Your Attendify Password</h2>
        <p>Hello ${fullName},</p>
        <p>We received a request to reset your account password. Click the button below within 30 minutes:</p>
        <p style="margin: 24px 0;">
          <a href="${resetUrl}" style="background-color: #52734D; color: #FFFFFF; padding: 12px 20px; border-radius: 10px; text-decoration: none; font-weight: 600;">Reset Password</a>
        </p>
        <p style="color: #777D72; font-size: 13px;">If you did not request a password reset, please ignore this email.</p>
      </div>
    `,
  });
};

module.exports = {
  isSmtpConfigured,
  sendEmail,
  sendPasswordResetEmail,
};

