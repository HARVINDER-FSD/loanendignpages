const path = require('path');
const express = require('express');
const dotenv = require('dotenv');
const { sendApplicationEmails } = require('./lib/mailer');

dotenv.config({ path: path.join(__dirname, '.env.local') });
dotenv.config({ path: path.join(__dirname, '.env') });

const app = express();
const PORT = Number(process.env.PORT || 8080);

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

app.use(express.json({ limit: '1mb' }));

app.get('/', (_req, res) => {
  res.status(200).json({ ok: true, service: 'loan-lending-nodemailer-server', endpoint: 'POST /api/send-email' });
});

app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true, service: 'loan-lending-nodemailer-server' });
});

app.post('/api/send-email', async (req, res) => {
  try {
    const result = await sendApplicationEmails(req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      error: err.message || 'Failed to send email via Nodemailer'
    });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Nodemailer backend running at http://localhost:${PORT}`);
  });
}

module.exports = app;
