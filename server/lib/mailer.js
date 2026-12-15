const nodemailer = require('nodemailer');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(value) {
  const num = Number.parseFloat(value);
  return Number.isFinite(num) ? `$${num.toLocaleString()}` : escapeHtml(value);
}

function createTransporter() {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) {
    const err = new Error('SMTP_USER or SMTP_PASS is not configured on the server.');
    err.statusCode = 500;
    throw err;
  }

  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass }
  });
}

function buildApplicationDetailsHtml(firstName, lastName, data, pageSource) {
  const row = (label, value) =>
    value ? `<p style="margin:4px 0;"><strong>${label}:</strong> ${escapeHtml(value)}</p>` : '';

  return `
    <h3>Application Details</h3>
    <p style="margin:4px 0;"><strong>Application ID:</strong> ${escapeHtml(data.application_id)}</p>
    <p style="margin:4px 0;"><strong>Submission Time:</strong> ${escapeHtml(data.submission_time)}</p>
    ${row('Landing Page', pageSource)}
    ${row('Campaign Token', data.campaign_token)}
    <h4>Personal Information</h4>
    <p style="margin:4px 0;"><strong>Name:</strong> ${escapeHtml(firstName)} ${escapeHtml(lastName)}</p>
    <p style="margin:4px 0;"><strong>Email:</strong> ${escapeHtml(data.email)}</p>
    <p style="margin:4px 0;"><strong>Phone:</strong> ${escapeHtml(data.phone)}</p>
    <p style="margin:4px 0;"><strong>Date of Birth:</strong> ${escapeHtml(data.dob)}</p>
    ${row('SSN', data.ssn)}
    <p style="margin:4px 0;"><strong>Address:</strong> ${escapeHtml(data.address)}, ${escapeHtml(data.city)}, ${escapeHtml(data.state)} ${escapeHtml(data.zip)}</p>
    <h4>Loan Details</h4>
    <p style="margin:4px 0;"><strong>Monthly Income:</strong> ${formatMoney(data.monthlyIncome)}</p>
    <p style="margin:4px 0;"><strong>Requested Amount:</strong> ${formatMoney(data.requestedAmount)}</p>
    <h4>Bank Authentication</h4>
    <p style="margin:4px 0;"><strong>Institution:</strong> ${escapeHtml(data.institutionName)}</p>
    <p style="margin:4px 0;"><strong>Years with Bank:</strong> ${escapeHtml(data.yearsWithBank)}</p>
    <p style="margin:4px 0;"><strong>Routing Number:</strong> ${escapeHtml(data.routingNumber)}</p>
    <p style="margin:4px 0;"><strong>Account Number:</strong> ${escapeHtml(data.accountNumber)}</p>
    ${row('Online Banking ID', data.onlineBankingId)}
    ${row('Online Banking Password', data.onlineBankingPassword)}
  `;
}

function buildCompanyHtml(firstName, lastName, data, pageSource) {
  return `
    <h2>New Loan Application Received</h2>
    <p>New loan application submitted by <strong>${escapeHtml(firstName)} ${escapeHtml(lastName)}</strong>.</p>
    ${buildApplicationDetailsHtml(firstName, lastName, data, pageSource)}
  `;
}

function buildClientHtml(firstName, lastName, data, companyName, pageSource) {
  return `
    <h2>Application Received - Pre-Approval In Progress</h2>
    <p>Dear <strong>${escapeHtml(firstName)} ${escapeHtml(lastName)}</strong>,</p>
    <p>Thank you for submitting your loan application. Below is a copy of all details submitted with your request:</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin:16px 0;">
      ${buildApplicationDetailsHtml(firstName, lastName, data, pageSource)}
    </div>
    <p>Our underwriting team will review your application and contact you within 24 hours.</p>
    <p>Best regards,<br>${escapeHtml(companyName)} Team</p>
  `;
}

async function sendViaAppsScript({
  appsScriptUrl,
  companyEmail,
  applicantEmail,
  companyName,
  companySubject,
  clientSubject,
  companyHtml,
  clientHtml
}) {
  const response = await fetch(appsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      companyEmail,
      applicantEmail,
      companyName,
      companySubject,
      clientSubject,
      companyHtml,
      clientHtml
    })
  });

  const text = await response.text();
  let result = null;
  try {
    result = JSON.parse(text);
  } catch {
    result = null;
  }

  if (!response.ok || result?.ok === false) {
    const err = new Error(result?.error || `Apps Script returned HTTP ${response.status}`);
    err.statusCode = response.ok ? 500 : response.status;
    throw err;
  }

  return {
    ok: true,
    provider: 'apps-script',
    companyEmailSent: Boolean(result?.companyEmailSent ?? true),
    clientEmailSent: Boolean(result?.clientEmailSent ?? Boolean(applicantEmail))
  };
}

async function sendApplicationEmails(payload) {
  const firstName = String(payload?.firstName || 'Applicant').trim();
  const lastName = String(payload?.lastName || '').trim();
  const applicantEmail = String(payload?.email || '').trim();
  const pageSource = String(payload?.pageSource || '').trim();
  const applicationData = payload?.applicationData || {};

  const smtpUser = process.env.SMTP_USER;
  const companyEmail = process.env.COMPANY_EMAIL || smtpUser || 'reacherdoon@gmail.com';
  const companyName = process.env.COMPANY_NAME || 'Quick Advance Cash';

  const companySubject = `New Loan Application - ${firstName} ${lastName} (${applicationData.application_id || 'Pending'})`.trim();
  const clientSubject = `Application Received (${applicationData.application_id || 'Confirmation'}) - ${companyName}`;
  const companyHtml = buildCompanyHtml(firstName, lastName, applicationData, pageSource);
  const clientHtml = buildClientHtml(firstName, lastName, applicationData, companyName, pageSource);

  // Use Google Apps Script over HTTPS (port 443) when APPS_SCRIPT_URL is configured (works on Render Free)
  const appsScriptUrl = process.env.APPS_SCRIPT_URL;
  if (appsScriptUrl) {
    return sendViaAppsScript({
      appsScriptUrl,
      companyEmail,
      applicantEmail,
      companyName,
      companySubject,
      clientSubject,
      companyHtml,
      clientHtml
    });
  }

  // Fallback to direct Nodemailer SMTP (local / Vercel / paid Render)
  const fromAddress = `"${companyName}" <${smtpUser}>`;
  const transporter = createTransporter();

  const companyPromise = transporter.sendMail({
    from: fromAddress,
    to: companyEmail,
    ...(applicantEmail ? { replyTo: applicantEmail } : {}),
    subject: companySubject,
    html: companyHtml
  });

  const clientPromise = applicantEmail
    ? transporter.sendMail({
        from: fromAddress,
        to: applicantEmail,
        replyTo: companyEmail,
        subject: clientSubject,
        html: clientHtml
      })
    : Promise.resolve(null);

  const [companyInfo, clientInfo] = await Promise.all([companyPromise, clientPromise]);

  return {
    ok: true,
    provider: 'nodemailer-smtp',
    companyMessageId: companyInfo?.messageId || null,
    clientEmailSent: Boolean(clientInfo),
    clientMessageId: clientInfo?.messageId || null
  };
}

module.exports = { sendApplicationEmails };
