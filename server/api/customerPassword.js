const { createHash, randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const nodemailer = require('nodemailer');
const { Customer } = require('../models/Models');
const { hashPassword, registeredCustomerFilter } = require('../utils/CustomerPassword');

const requestMessage = 'Nếu thông tin khớp với tài khoản, liên kết đặt lại mật khẩu sẽ được gửi đến email đã đăng ký.';
const invalidLinkMessage = 'Liên kết không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu liên kết mới.';
const passwordMessage = 'Mật khẩu mới phải từ 6 đến 128 ký tự.';
const customerFilter = { ...registeredCustomerFilter, role: { $in: [/^\s*customer\s*$/i, '', null] } };
const activeCustomerFilter = { ...customerFilter, active: { $ne: 0 } };
const currentAuthVersion = { $ifNull: ['$authVersion', 0] };
const resetLifetimeMinutes = 15;
const requestCooldownMs = 60 * 1000;

const digestToken = token => createHash('sha256').update(token).digest('hex');
const hasValidPassword = password => typeof password === 'string' && password.length >= 6 &&
  password.length <= 128 && password.trim().length > 0;
const exactMatch = value => new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

function mailSettings() {
  const { SMTP_URL, PASSWORD_RESET_FROM, PASSWORD_RESET_BASE_URL } = process.env;
  if (!SMTP_URL || !PASSWORD_RESET_FROM || !PASSWORD_RESET_BASE_URL) return null;

  try {
    const smtp = new URL(SMTP_URL);
    const page = new URL('/admin/reset-password', PASSWORD_RESET_BASE_URL);
    if (!['smtp:', 'smtps:'].includes(smtp.protocol) || !smtp.hostname ||
        !['http:', 'https:'].includes(page.protocol) || page.username || page.password ||
        (process.env.NODE_ENV === 'production' && page.protocol !== 'https:')) return null;

    const secure = smtp.protocol === 'smtps:';
    const transport = nodemailer.createTransport({
      host: smtp.hostname,
      port: Number(smtp.port || (secure ? 465 : 587)),
      secure,
      requireTLS: !secure && process.env.NODE_ENV === 'production',
      auth: smtp.username ? { user: decodeURIComponent(smtp.username), pass: decodeURIComponent(smtp.password) } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });

    return { transport, from: PASSWORD_RESET_FROM, page };
  } catch {
    return null;
  }
}

async function requestReset(req, res) {
  const login = typeof req.body?.login === 'string' ? req.body.login.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  if (!login || login.length > 254 || email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập tên đăng nhập hoặc số điện thoại và email hợp lệ.' });
  }

  const mail = mailSettings();
  if (!mail) {
    return res.status(503).json({ success: false, message: 'Dịch vụ gửi email đặt lại mật khẩu chưa khả dụng. Vui lòng liên hệ nhà hàng để được hỗ trợ.' });
  }

  try {
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    const account = await Customer.findOneAndUpdate({
      ...activeCustomerFilter,
      email: exactMatch(email),
      $and: [
        { $or: [{ username: exactMatch(login) }, { phone: login }] },
        { $or: [{ 'passwordReset.requestedAt': { $exists: false } },
          { 'passwordReset.requestedAt': { $lte: new Date(now - requestCooldownMs) } }] }
      ]
    }, [{ $set: { passwordReset: {
      tokenHash: digestToken(token),
      expiresAt: new Date(now + resetLifetimeMinutes * 60 * 1000),
      requestedAt: new Date(now),
      email: '$email',
      authVersion: currentAuthVersion
    } } }], { updatePipeline: true }).select('email').lean();

    if (account) {
      mail.page.hash = new URLSearchParams({ token }).toString();
      mail.transport.sendMail({
        from: mail.from,
        to: { address: account.email },
        subject: 'Đặt lại mật khẩu QR Menu Nhà hàng Văn Lang',
        text: `Mở liên kết dưới đây để đặt mật khẩu mới. Liên kết hết hạn sau ${resetLifetimeMinutes} phút và dùng được một lần.\n\n${mail.page}\n\nNếu bạn không yêu cầu đặt lại mật khẩu, bạn có thể bỏ qua email này.`
      }).catch(error => console.error('Password reset email failed:', error.code || 'SMTP error'));
    }

    return res.json({ success: true, message: requestMessage });
  } catch {
    return res.status(503).json({ success: false, message: 'Không thể xử lý yêu cầu lúc này. Vui lòng thử lại.' });
  }
}

async function updatePassword(filter, password) {
  const hash = await hashPassword(password);
  return Customer.updateOne(filter, [
    { $set: { password: { $literal: hash }, passwordHashed: true, authVersion: { $add: [currentAuthVersion, 1] } } },
    { $unset: 'passwordReset' }
  ], { updatePipeline: true });
}

async function completeReset(req, res) {
  const { token, password } = req.body || {};
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ success: false, message: invalidLinkMessage });
  }
  if (!hasValidPassword(password)) {
    return res.status(400).json({ success: false, message: passwordMessage });
  }

  try {
    const tokenFilter = {
      ...activeCustomerFilter,
      'passwordReset.tokenHash': digestToken(token),
      $expr: { $and: [
        { $gt: ['$passwordReset.expiresAt', '$$NOW'] },
        { $eq: ['$passwordReset.email', '$email'] },
        { $eq: ['$passwordReset.authVersion', currentAuthVersion] }
      ] }
    };
    const account = await Customer.exists(tokenFilter);
    if (!account) return res.status(400).json({ success: false, message: invalidLinkMessage });

    const result = await updatePassword({ ...tokenFilter, _id: account._id }, password);
    if (!result.modifiedCount) return res.status(400).json({ success: false, message: invalidLinkMessage });

    return res.json({ success: true, message: 'Đã cập nhật mật khẩu. Hãy đăng nhập bằng mật khẩu mới.' });
  } catch {
    return res.status(503).json({ success: false, message: 'Không thể đặt lại mật khẩu lúc này. Vui lòng thử lại.' });
  }
}

async function resetManagedPassword(req, res) {
  const { id } = req.params;
  const { password } = req.body || {};
  if (!mongoose.isObjectIdOrHexString(id)) {
    return res.status(400).json({ success: false, message: 'Tài khoản không hợp lệ.' });
  }
  if (!hasValidPassword(password)) {
    return res.status(400).json({ success: false, message: passwordMessage });
  }

  try {
    const result = await updatePassword({ ...customerFilter, _id: id }, password);
    if (!result.modifiedCount) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản khách hàng.' });
    }
    return res.json({ success: true, message: 'Đã đặt mật khẩu mới. Khách cần đăng nhập lại.' });
  } catch {
    return res.status(503).json({ success: false, message: 'Không thể đặt lại mật khẩu lúc này. Vui lòng thử lại.' });
  }
}

module.exports = { requestReset, completeReset, resetManagedPassword };
