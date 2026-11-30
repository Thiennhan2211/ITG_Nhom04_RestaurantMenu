const jwt = require('jsonwebtoken');
const MyConstants = require('./MyConstants');
const { Admin, Customer } = require('../models/Models');

const JwtUtil = {
  genToken(user, role) {
    const token = jwt.sign(
      {
        id: user._id ? user._id.toString() : user.id,
        username: user.username || user.phone || '',
        name: user.name || user.username || user.phone || '',
        guest: Boolean(user.guest),
        role,
        accountType: user.constructor?.modelName === 'Admin' ? 'staff' : user.constructor?.modelName === 'Customer' ? 'customer' : null,
        authVersion: Number(user.authVersion || 0)
      },
      MyConstants.JWT_SECRET,
      { expiresIn: MyConstants.JWT_EXPIRES }
    );
    return token;
  },

  checkToken(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
    const token = req.headers['x-access-token'] || bearerToken;

    if (!token) {
      return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập lại.' });
    }

    jwt.verify(token, MyConstants.JWT_SECRET, async (err, decoded) => {
      if (err || !decoded || !decoded.role) {
        return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
      }

      if (decoded.guest) {
        req.decoded = decoded;
        return next();
      }

      const AccountModel = decoded.accountType === 'staff'
        ? Admin
        : decoded.accountType === 'customer'
          ? Customer
          : (decoded.role === 'customer' ? Customer : Admin);
      try {
        const account = await AccountModel.findById(decoded.id).select('authVersion active');
        if (!account || Number(account.authVersion || 0) !== Number(decoded.authVersion || 0) || Number(account.active) === 0) {
          return res.status(401).json({ success: false, message: 'Tài khoản đã thay đổi. Vui lòng đăng nhập lại.' });
        }
        req.decoded = decoded;
        return next();
      } catch (lookupError) {
        return res.status(503).json({ success: false, message: 'Không thể xác minh phiên đăng nhập lúc này.' });
      }
    });
  },

  requireRole(...allowedRoles) {
    return (req, res, next) => {
      if (!req.decoded || !allowedRoles.includes(req.decoded.role)) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện thao tác này.' });
      }
      return next();
    };
  }
};

module.exports = JwtUtil;
