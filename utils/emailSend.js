'use strict';

const nodemailer = require('nodemailer');

// Create a singleton transporter using environment configuration
// Supports common SMTP providers (e.g., Gmail via App Password, custom SMTP)
let transporter;
function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = port === 465; // true for 465, false for other ports
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) {
    throw new Error('SMTP_USER and SMTP_PASS must be set in environment');
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass }
  });

  return transporter;
}

/**
 * Sends an email using the configured transporter.
 * @param {Object} options
 * @param {string} options.to - Recipient email address
 * @param {string} options.subject - Email subject
 * @param {string} [options.text] - Plain text body
 * @param {string} [options.html] - HTML body
 * @param {string} [options.from] - From address (defaults to SMTP_FROM or no-reply)
 * @returns {Promise<{messageId: string, accepted: string[], rejected: string[]}>}
 */
async function sendEmail(options) {
  const transporterInstance = getTransporter();

  const from = options.from || process.env.SMTP_FROM || 'noreply@docmanager.local';
  const mail = {
    from,
    to: options.to,
    subject: options.subject,
    text: options.text,
    html: options.html
  };

  const info = await transporterInstance.sendMail(mail);
  return {
    messageId: info.messageId,
    accepted: info.accepted || [],
    rejected: info.rejected || []
  };
}

module.exports = {
  sendEmail
};



