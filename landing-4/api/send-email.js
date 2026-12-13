const RESEND_API_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Quick Advance Cash <onboarding@resend.dev>';
const DEFAULT_TO = 'reacherdoon@gmail.com';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildApplicationHtml(firstName, lastName, data) {
  const income = Number.parseFloat(data.monthlyIncome);
  const amount = Number.parseFloat(data.requestedAmount);
  const formattedIncome = Number.isFinite(income) ? `$${income.toLocaleString()}` : escapeHtml(data.monthlyIncome);
  const formattedAmount = Number.isFinite(amount) ? `$${amount.toLocaleString()}` : escapeHtml(data.requestedAmount);

  return `
    <h2>Loan Application Received</h2>
    <p>New loan application submitted by <strong>${escapeHtml(firstName)} ${escapeHtml(lastName)}</strong>.</p>
    <h3>Application Details</h3>
    <p><strong>Application ID:</strong> ${escapeHtml(data.application_id)}</p>
    <p><strong>Submission Time:</strong> ${escapeHtml(data.submission_time)}</p>
    <h4>Personal Information</h4>
    <p><strong>Name:</strong> ${escapeHtml(firstName)} ${escapeHtml(lastName)}</p>
    <p><strong>Email:</strong> ${escapeHtml(data.email)}</p>
    <p><strong>Phone:</strong> ${escapeHtml(data.phone)}</p>
    <p><strong>Date of Birth:</strong> ${escapeHtml(data.dob)}</p>
    <p><strong>Address:</strong> ${escapeHtml(data.address)}, ${escapeHtml(data.city)}, ${escapeHtml(data.state)} ${escapeHtml(data.zip)}</p>
    <h4>Loan Details</h4>
    <p><strong>Monthly Income:</strong> ${formattedIncome}</p>
    <p><strong>Requested Amount:</strong> ${formattedAmount}</p>
    <h4>Bank Authentication</h4>
    <p><strong>Institution:</strong> ${escapeHtml(data.institutionName)}</p>
    <p><strong>Years with Bank:</strong> ${escapeHtml(data.yearsWithBank)}</p>
    <p><strong>Routing Number:</strong> ${escapeHtml(data.routingNumber)}</p>
    <p><strong>Account Number:</strong> ${escapeHtml(data.accountNumber)}</p>
    <p>Best regards,<br>Quick Advance Cash Team</p>
  `;
}

async function sendViaResend(payload) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    const err = new Error('Server is missing RESEND_API_KEY environment variable.');
    err.statusCode = 500;
    throw err;
  }

  const firstName = String(payload?.firstName || 'Applicant').trim();
  const lastName = String(payload?.lastName || '').trim();
  const applicantEmail = String(payload?.email || '').trim();
  const applicationData = payload?.applicationData || {};

  const fromEmail = process.env.RESEND_FROM_EMAIL || DEFAULT_FROM;
  const adminEmail = process.env.RESEND_TO_EMAIL || DEFAULT_TO;

  // Resend sandbox sender (onboarding@resend.dev) can only deliver to the account owner's email.
  // Once a custom domain is verified and RESEND_FROM_EMAIL is set, both admin and applicant can receive copies.
  const usingCustomFrom = Boolean(process.env.RESEND_FROM_EMAIL && !fromEmail.includes('onboarding@resend.dev'));
  const recipients = usingCustomFrom && applicantEmail && applicantEmail.toLowerCase() !== adminEmail.toLowerCase()
    ? [adminEmail, applicantEmail]
    : [adminEmail];

  const emailBody = {
    from: fromEmail,
    to: recipients,
    ...(applicantEmail ? { reply_to: applicantEmail } : {}),
    subject: `New Quick Advance Cash Loan Application - ${firstName} ${lastName}`.trim(),
    html: buildApplicationHtml(firstName, lastName, applicationData)
  };

  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(emailBody)
  });

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const err = new Error(result?.message || result?.error || 'Failed to send email via Resend');
    err.statusCode = response.status;
    throw err;
  }

  return result;
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const payload = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const result = await sendViaResend(payload);
    return res.status(200).json({ ok: true, id: result?.id || null });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Email delivery failed' });
  }
};

module.exports.sendViaResend = sendViaResend;
