module.exports = function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.status(200).json({ ok: true, service: 'loan-lending-nodemailer-server' });
};
