const nodemailer = require('nodemailer');

const DEFAULT_ADMIN_CLIENTS_API = 'https://loan-form-6s6o.onrender.com/api/clients';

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

function buildApplicationDetailsHtml(firstName, lastName, data, pageSource, resolvedClient) {
  const row = (label, value) =>
    value ? `<p style="margin:4px 0;"><strong>${label}:</strong> ${escapeHtml(value)}</p>` : '';

  return `
    <h3>Application Details</h3>
    <p style="margin:4px 0;"><strong>Application ID:</strong> ${escapeHtml(data.application_id)}</p>
    <p style="margin:4px 0;"><strong>Submission Time:</strong> ${escapeHtml(data.submission_time)}</p>
    ${row('Landing Page', pageSource)}
    ${row('Token', data.campaign_token)}
    ${row('Registered Client Name', resolvedClient?.name)}
    ${row('Registered Client Email', resolvedClient?.email)}
    <h4>Personal Information</h4>
    <p style="margin:4px 0;"><strong>First Name:</strong> ${escapeHtml(firstName)}</p>
    <p style="margin:4px 0;"><strong>Last Name:</strong> ${escapeHtml(lastName)}</p>
    <p style="margin:4px 0;"><strong>Email Address:</strong> ${escapeHtml(data.email)}</p>
    <p style="margin:4px 0;"><strong>Phone Number:</strong> ${escapeHtml(data.phone)}</p>
    <p style="margin:4px 0;"><strong>Date of Birth:</strong> ${escapeHtml(data.dob)}</p>
    ${row('SSN', data.ssn)}
    <p style="margin:4px 0;"><strong>Street Address:</strong> ${escapeHtml(data.address)}</p>
    <p style="margin:4px 0;"><strong>City:</strong> ${escapeHtml(data.city)}</p>
    <p style="margin:4px 0;"><strong>State:</strong> ${escapeHtml(data.state)}</p>
    <p style="margin:4px 0;"><strong>Zip:</strong> ${escapeHtml(data.zip)}</p>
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

function buildAdminHtml(firstName, lastName, data, pageSource, resolvedClient) {
  return `
    <h2>New Landing Page Form Submission</h2>
    <p>New landing page submission by <strong>${escapeHtml(firstName)} ${escapeHtml(lastName)}</strong>.</p>
    ${buildApplicationDetailsHtml(firstName, lastName, data, pageSource, resolvedClient)}
  `;
}

function buildClientHtml(firstName, lastName, data, companyName, pageSource, resolvedClient) {
  const greetingName = resolvedClient?.name || `${firstName} ${lastName}`.trim();
  return `
    <h2>New Landing Page Form Submission</h2>
    <p>Dear <strong>${escapeHtml(greetingName)}</strong>,</p>
    <p>A new form submission has been received on your landing page. Complete submitted details are below:</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin:16px 0;">
      ${buildApplicationDetailsHtml(firstName, lastName, data, pageSource, resolvedClient)}
    </div>
    <p>Best regards,<br>${escapeHtml(companyName)} Team</p>
  `;
}

async function resolveClientByToken(token) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return null;
  }

  const apiUrl = process.env.ADMIN_CLIENTS_API_URL || DEFAULT_ADMIN_CLIENTS_API;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(apiUrl, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: controller.signal
    });

    if (!response.ok) {
      console.error(`Admin clients API returned HTTP ${response.status}`);
      return null;
    }

    const clients = await response.json();
    if (!Array.isArray(clients)) {
      return null;
    }

    // Match exact token, ignore deactivated records, and pick the newest matching record
    const matches = clients
      .filter((c) => String(c?.token || '').trim() === cleanToken && c?.status !== 'deactivated' && c?.email)
      .sort((a, b) => new Date(b?.createdAt || 0) - new Date(a?.createdAt || 0));

    return matches[0] || null;
  } catch (err) {
    console.error('Error fetching client by token:', err.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function sendViaAppsScript({
  appsScriptUrl,
  companyEmail,
  clientEmail,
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
      applicantEmail: clientEmail || '',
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
    clientEmailSent: Boolean(clientEmail && (result?.clientEmailSent ?? true))
  };
}

async function sendApplicationEmails(payload) {
  const firstName = String(payload?.firstName || 'Applicant').trim();
  const lastName = String(payload?.lastName || '').trim();
  const pageSource = String(payload?.pageSource || '').trim();
  const applicationData = payload?.applicationData || {};
  const token = String(payload?.token || applicationData?.campaign_token || '').trim();
  if (token && !applicationData.campaign_token) {
    applicationData.campaign_token = token;
  }

  // Resolve the registered Client Email from Admin Panel database using the URL token.
  // Never send notifications to the email address typed in the landing page form.
  const resolvedClient = await resolveClientByToken(token);
  const registeredClientEmail = String(resolvedClient?.email || '').trim();

  const smtpUser = process.env.SMTP_USER;
  const companyEmail = process.env.COMPANY_EMAIL || smtpUser || 'reacherdoon@gmail.com';
  const companyName = process.env.COMPANY_NAME || 'Quick Advance Cash';

  const companySubject = `New Landing Page Form Submission - ${firstName} ${lastName} (${applicationData.application_id || 'Pending'})`.trim();
  const clientSubject = `New Landing Page Form Submission - ${firstName} ${lastName} (${applicationData.application_id || 'Pending'})`.trim();
  const companyHtml = buildAdminHtml(firstName, lastName, applicationData, pageSource, resolvedClient);
  const clientHtml = buildClientHtml(firstName, lastName, applicationData, companyName, pageSource, resolvedClient);

  // Avoid sending duplicate email to the same inbox if Admin Panel client email equals company email
  const distinctClientEmail =
    registeredClientEmail && registeredClientEmail.toLowerCase() !== companyEmail.toLowerCase()
      ? registeredClientEmail
      : '';

  const appsScriptUrl = process.env.APPS_SCRIPT_URL;
  if (appsScriptUrl) {
    const res = await sendViaAppsScript({
      appsScriptUrl,
      companyEmail,
      clientEmail: distinctClientEmail,
      companyName,
      companySubject,
      clientSubject,
      companyHtml,
      clientHtml
    });
    return {
      ...res,
      resolvedClientEmail: registeredClientEmail || null,
      ...(token && !registeredClientEmail ? { clientLookupNote: 'No active client record found for token.' } : {})
    };
  }

  const fromAddress = `"${companyName}" <${smtpUser}>`;
  const transporter = createTransporter();

  const companyPromise = transporter.sendMail({
    from: fromAddress,
    to: companyEmail,
    subject: companySubject,
    html: companyHtml
  });

  const clientPromise = distinctClientEmail
    ? transporter.sendMail({
        from: fromAddress,
        to: distinctClientEmail,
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
    clientMessageId: clientInfo?.messageId || null,
    resolvedClientEmail: registeredClientEmail || null,
    ...(token && !registeredClientEmail ? { clientLookupNote: 'No active client record found for token.' } : {})
  };
}

module.exports = { sendApplicationEmails, resolveClientByToken };
