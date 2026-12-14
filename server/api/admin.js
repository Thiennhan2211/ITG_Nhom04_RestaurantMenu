const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const JwtUtil = require('../utils/JwtUtil');
const { Admin, Category, Product, Order, Customer, Voucher, TableRequest, Reservation } = require('../models/Models');
const { createProductUploadSignature } = require('../utils/CloudinaryUtil');
const { hashPassword, matchesPassword, registeredCustomerFilter } = require('../utils/CustomerPassword');
const { requestReset, completeReset, resetManagedPassword } = require('./customerPassword');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const personNamePattern = /^[\p{L}\p{M}]+(?:[ '\u2019.-][\p{L}\p{M}]+)*$/u;
const isValidPersonName = (value) => {
  const name = String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ');
  const letters = name.replace(/[^\p{L}\p{M}]/gu, '');
  return name.length <= 100 && personNamePattern.test(name) && Array.from(letters).length >= 2;
};
const isDrinkProduct = (product) => {
  const categoryName = String(product.category?.name || '').toLowerCase();
  return ['uống', 'nước', 'drink', 'beverage'].some(keyword => categoryName.includes(keyword));
};
const priceToppings = (selectedToppings, toppings) => {
  const configuredToppings = new Map((toppings || []).map(topping => [topping.name, topping]));
  const quantities = [];
  let toppingTotal = 0;
  let toppingCostTotal = 0;
  for (const [name, rawQuantity] of Object.entries(selectedToppings)) {
    const quantity = Number(rawQuantity);
    const topping = configuredToppings.get(name);
    if (!topping || !Number.isSafeInteger(quantity) || quantity < 1) return null;
    quantities.push([name, quantity]);
    toppingTotal += Number(topping.price) * quantity;
    toppingCostTotal += Number(topping.costPrice || 0) * quantity;
  }
  return { selectedToppings: Object.fromEntries(quantities), toppingTotal, toppingCostTotal };
};
const getVietnamMonthRange = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: 'numeric'
  }).formatToParts(date);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const vietnamOffset = 7 * 60 * 60 * 1000;
  return {
    start: new Date(Date.UTC(year, month - 1, 1) - vietnamOffset),
    end: new Date(Date.UTC(year, month, 1) - vietnamOffset)
  };
};
const getVietnamYear = (date = new Date()) => Number(new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric'
}).format(date));
const getVietnamYearRange = (year) => {
  const vietnamOffset = 7 * 60 * 60 * 1000;
  return {
    start: new Date(Date.UTC(year, 0, 1) - vietnamOffset),
    end: new Date(Date.UTC(year + 1, 0, 1) - vietnamOffset)
  };
};
const getVietnamDayRange = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: 'numeric', day: 'numeric'
  }).formatToParts(date);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const day = Number(parts.find(part => part.type === 'day')?.value);
  const vietnamOffset = 7 * 60 * 60 * 1000;
  return {
    start: new Date(Date.UTC(year, month - 1, day) - vietnamOffset),
    end: new Date(Date.UTC(year, month - 1, day + 1) - vietnamOffset)
  };
};
const getVietnamDateString = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  const day = parts.find(part => part.type === 'day')?.value;
  return `${year}-${month}-${day}`;
};
const isValidDateString = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
};
const calculateVoucherDiscount = (voucher, subtotal) => {
  const rawDiscount = voucher.discountType === 'percent'
    ? subtotal * Number(voucher.discount || 0) / 100
    : Number(voucher.discount || 0);
  return Math.min(subtotal, Math.max(0, Math.round(rawDiscount)));
};

const MEMBER_TIERS = ['BRONZE', 'SILVER', 'GOLD', 'DIAMOND'];
const getTierFromSpend = (totalSpent = 0) => {
  if (totalSpent >= 15000000) return 'DIAMOND';
  if (totalSpent >= 5000000) return 'GOLD';
  if (totalSpent >= 2000000) return 'SILVER';
  return 'BRONZE';
};
const normalizeTier = (tier) => MEMBER_TIERS.includes(String(tier || '').toUpperCase())
  ? String(tier).toUpperCase()
  : 'BRONZE';
const tierCanUseVoucher = (customerTier, minimumTier) =>
  MEMBER_TIERS.indexOf(normalizeTier(customerTier)) >= MEMBER_TIERS.indexOf(normalizeTier(minimumTier));
const getMembershipSummary = async (customerId) => {
  if (!customerId || !mongoose.Types.ObjectId.isValid(customerId)) {
    return { totalSpent: 0, tier: 'BRONZE' };
  }
  const [customer, spendRows] = await Promise.all([
    Customer.findById(customerId).select('totalSpent'),
    Order.aggregate([
      { $match: {
        customer: new mongoose.Types.ObjectId(customerId),
        status: { $nin: ['CANCELED', 'CANCELLED'] },
        $or: [
          { paymentStatus: 'PAID' },
          { paymentStatus: { $exists: false }, status: { $in: ['APPROVED', 'COMPLETED'] } }
        ]
      } },
      { $group: { _id: null, totalSpent: { $sum: { $ifNull: ['$total', 0] } } } }
    ])
  ]);
  const totalSpent = Math.max(Number(customer?.totalSpent || 0), Number(spendRows[0]?.totalSpent || 0));
  return { totalSpent, tier: getTierFromSpend(totalSpent) };
};
const parseVoucherExpiryDate = (value) => {
  let day = String(value || '').trim();
  const dmy = day.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) day = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const isoDay = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDay) {
    const [, year, month, date] = isoDay;
    const check = new Date(`${day}T00:00:00.000Z`);
    if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== day) return null;
    return new Date(Date.UTC(Number(year), Number(month) - 1, Number(date), 16, 59, 59, 999));
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const getEffectiveVoucherExpiry = (voucher) => {
  const expiry = new Date(voucher.expiryDate);
  if (Number.isNaN(expiry.getTime())) return new Date(0);
  if (expiry.getUTCHours() === 0 && expiry.getUTCMinutes() === 0 && expiry.getUTCSeconds() === 0 && expiry.getUTCMilliseconds() === 0) {
    expiry.setUTCHours(16, 59, 59, 999);
  }
  return expiry;
};
const buildVoucherPayload = (body) => {
  const code = String(body.code || '').trim().toUpperCase();
  const discount = Number(body.discount);
  const discountType = body.discountType === 'percent' ? 'percent' : 'amount';
  const minOrder = Number(body.minOrder || 0);
  const expiryDate = parseVoucherExpiryDate(body.expiryDate);
  const minimumTier = normalizeTier(body.minimumTier);
  if (!code || !Number.isFinite(discount) || discount <= 0 ||
      (discountType === 'percent' && discount > 100) ||
      !Number.isFinite(minOrder) || minOrder < 0 || !expiryDate) {
    return { error: 'Vui lòng kiểm tra mã, mức giảm, đơn tối thiểu và ngày hết hạn.' };
  }
  return {
    code,
    title: String(body.title || '').trim(),
    discount,
    discountType,
    minOrder,
    expiryDate,
    minimumTier,
    description: String(body.description || '').trim(),
    status: body.status === 'Inactive' ? 'Inactive' : 'Active'
  };
};

const normalizeStaffRole = (value) => {
  const role = String(value || 'admin').trim().toLowerCase();
  const aliases = {
    reception: 'receptionist',
    frontdesk: 'receptionist',
    'front-desk': 'receptionist',
    chef: 'kitchen',
    cook: 'kitchen'
  };
  const normalizedRole = aliases[role] || role;
  return ['admin', 'receptionist', 'kitchen'].includes(normalizedRole) ? normalizedRole : null;
};
const normalizeAccountRole = (value) => {
  const role = String(value || '').trim().toLowerCase();
  if (role === 'customer') return role;
  return normalizeStaffRole(role);
};
// API ĐĂNG KÝ KHÁCH HÀNG
router.post('/customer-register', async (req, res) => {
  try {
    const { phone, username, password, email } = req.body;

    if (!phone || !username || !password) {
      return res.json({ success: false, message: 'Vui lòng điền đầy đủ thông tin bắt buộc!' });
    }

    // Kiểm tra xem số điện thoại hoặc username đã tồn tại chưa
    const existingCustomer = await Customer.findOne({ $or: [{ phone }, { username }] });
    if (existingCustomer) {
      return res.json({ success: false, message: 'Số điện thoại hoặc tên đăng nhập đã được sử dụng!' });
    }

    const newCustomer = new Customer({
      phone,
      username,
      password: await hashPassword(String(password)),
      passwordHashed: true,
      email,
      cdate: new Date(),
      active: 1 
    });

    await newCustomer.save();
    res.json({ success: true, message: 'Đăng ký thành công!' });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ.' });
  }
});
// ==================== API ĐĂNG NHẬP CHUNG (UNIFIED LOGIN) ====================
router.post('/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tên đăng nhập và mật khẩu.' });
    }

    const usernamePattern = new RegExp(`^${escapeRegex(username)}$`, 'i');
    const adminUser = await Admin.findOne({ username: usernamePattern, password, active: { $ne: 0 } });
    let foundUser = adminUser;
    let assignedRole = adminUser ? normalizeAccountRole(adminUser.role || 'admin') : null;

    if (!adminUser) {
      const candidates = await Customer.find({
        $or: [
          { username: usernamePattern },
          { phone: username }
        ],
        ...registeredCustomerFilter,
        active: { $ne: 0 }
      }).select('+password +passwordHashed');
      for (const candidate of candidates) {
        if (await matchesPassword(password, candidate)) {
          foundUser = candidate;
          break;
        }
      }
      if (foundUser) assignedRole = normalizeAccountRole(foundUser.role || 'customer');
    }

    if (!foundUser || !assignedRole) {
      return res.status(401).json({
        success: false,
        message: 'Tên đăng nhập hoặc mật khẩu không chính xác.'
      });
    }

    const token = JwtUtil.genToken(foundUser, assignedRole);
    return res.json({
      success: true,
      message: 'Đăng nhập thành công.',
      token,
      role: assignedRole,
      username: foundUser.name || foundUser.username || foundUser.phone || username
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ success: false, message: 'Đăng nhập tạm thời không khả dụng.' });
  }
});

router.post('/guest-session', (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100);
  if (!name) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập tên để tiếp tục.' });
  }

  const guestUser = {
    id: `guest-${require('crypto').randomBytes(12).toString('hex')}`,
    name,
    username: name,
    guest: true
  };
  return res.json({
    success: true,
    token: JwtUtil.genToken(guestUser, 'customer'),
    role: 'customer',
    username: name
  });
});

router.post('/customer-password/forgot', requestReset);
router.post('/customer-password/reset', completeReset);

router.use(JwtUtil.checkToken);

// API Kiểm tra Token hợp lệ
router.get('/token', function (req, res) {
  const token = req.headers['x-access-token'] || req.headers['authorization'];
  res.json({ success: true, message: 'Token hợp lệ', token: token });
});

// 1. DANH MỤC (CATEGORY)
router.get('/categories', JwtUtil.requireRole('admin', 'customer'), async (req, res) => {
  try {
    const categories = await Category.find().sort({ _id: 1 });
    const categoriesWithCount = await Promise.all(
      categories.map(async (cat, index) => {
        const count = await Product.countDocuments({
          $or: [
            { category: cat._id },
            { category: cat._id.toString() }
          ]
        });
        return {
          ...cat.toObject(),
          autoIndex: index + 1,
          productCount: count
        };
      })
    );
    res.json(categoriesWithCount);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/categories', JwtUtil.requireRole('admin'), async (req, res) => {
  const category = await Category.create(req.body);
  res.json(category);
});

router.put('/categories/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  const category = await Category.findByIdAndUpdate(req.params.id, req.body, { new: true });
  res.json(category);
});

router.delete('/categories/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  await Category.findByIdAndDelete(req.params.id);
  res.json({ success: true });
});

// 2. THỰC ĐƠN (PRODUCT)
router.get('/products', JwtUtil.requireRole('admin', 'customer', 'kitchen'), async (req, res) => {
  // Khách cần nhận cả trạng thái món tạm hết để đồng bộ các món đang giữ trong giỏ.
  const products = await Product.find({}).populate('category');
  res.json(products);
});

router.post('/products/upload-signature', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const timestamp = Math.floor(Date.now() / 1000);
    return res.json(createProductUploadSignature(timestamp));
  } catch (err) {
    console.error('Cloudinary signature error:', err.message);
    return res.status(503).json({ success: false, message: err.message });
  }
});

router.post('/products', JwtUtil.requireRole('admin'), async (req, res) => {
  const product = await Product.create(req.body);
  res.json(product);
});

router.put('/products/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  const product = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true });
  res.json(product);
});

router.put('/products/:id/availability', JwtUtil.requireRole('admin', 'kitchen'), async (req, res) => {
  const status = req.body.status;
  if (!['Active', 'Inactive'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Trạng thái món ăn không hợp lệ.' });
  }
  const product = await Product.findByIdAndUpdate(req.params.id, { status }, { new: true }).populate('category');
  if (!product) return res.status(404).json({ success: false, message: 'Không tìm thấy món ăn.' });
  return res.json(product);
});

router.delete('/products/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.json({ success: true });
});

// 3. ĐƠN HÀNG (ORDER)
router.post('/orders', JwtUtil.requireRole('customer'), async (req, res) => {
  try {
    const tableNo = String(req.body.tableNo || '').trim();
    const requestedItems = req.body.items;

    if (!tableNo || !Array.isArray(requestedItems) || requestedItems.length === 0) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn bàn và ít nhất một món.' });
    }

    const productIds = [];
    for (const item of requestedItems) {
      const quantity = Number(item?.quantity);
      if (!mongoose.Types.ObjectId.isValid(item?.product) || !Number.isSafeInteger(quantity) || quantity < 1) {
        return res.status(400).json({ success: false, message: 'Thông tin món ăn hoặc số lượng không hợp lệ.' });
      }
      productIds.push(item.product);
    }

    const products = await Product.find({ _id: { $in: productIds } }).populate('category', 'name');
    const productsById = new Map(products.map(product => [product._id.toString(), product]));
    if (productsById.size !== new Set(productIds.map(id => id.toString())).size) {
      return res.status(400).json({ success: false, message: 'Một hoặc nhiều món không còn tồn tại.' });
    }
    if (products.some(product => product.status && product.status !== 'Active')) {
      return res.status(409).json({ success: false, message: 'Một hoặc nhiều món vừa được báo hết hàng. Vui lòng cập nhật giỏ hàng.' });
    }

    const orderItems = [];
    let subtotal = 0;
    for (const item of requestedItems) {
      const product = productsById.get(item.product.toString());
      const quantity = Number(item.quantity);
      const selectedToppings = item.selectedToppings && typeof item.selectedToppings === 'object' && !Array.isArray(item.selectedToppings)
        ? item.selectedToppings
        : {};
      const isDrink = isDrinkProduct(product);
      if (isDrink && Object.keys(selectedToppings).length > 0) {
        return res.status(400).json({ success: false, message: 'Đồ uống không nhận topping.' });
      }
      if (!isDrink && item.drinkOptions) {
        return res.status(400).json({ success: false, message: 'Tuỳ chọn đá và đường chỉ dành cho đồ uống.' });
      }

      const pricedToppings = priceToppings(selectedToppings, product.toppings);
      if (!pricedToppings) {
        return res.status(400).json({ success: false, message: 'Thông tin món thêm không hợp lệ.' });
      }

      let drinkOptions = null;
      if (isDrink) {
        const ice = String(item.drinkOptions?.ice || 'normal').toLowerCase();
        const sugar = Number(item.drinkOptions?.sugar ?? 100);
        if (!['normal', 'less', 'none'].includes(ice) || ![30, 50, 70, 100].includes(sugar)) {
          return res.status(400).json({ success: false, message: 'Tuỳ chọn đá hoặc đường không hợp lệ.' });
        }
        drinkOptions = { ice, sugar };
      }

      const lineTotal = (Number(product.price) + pricedToppings.toppingTotal) * quantity;
      subtotal += lineTotal;
      orderItems.push({
        product: product._id,
        quantity,
        price: product.price,
        costPrice: Number(product.costPrice || 0),
        note: String(item.note || '').trim(),
        ...pricedToppings,
        drinkOptions
      });
    }

    const customer = req.decoded.guest ? null : await Customer.findById(req.decoded.id);
    if (!req.decoded.guest && !customer) {
      return res.status(401).json({ success: false, message: 'Không tìm thấy tài khoản khách hàng.' });
    }

    const customerKey = String(req.decoded.id);
    const voucherCode = String(req.body.voucherCode || '').trim().toUpperCase();
    if (req.decoded.guest && voucherCode) {
      return res.status(403).json({ success: false, message: 'Khách chưa đăng nhập không thể sử dụng mã ưu đãi.' });
    }
    let redeemedVoucher = null;
    let discount = 0;
    if (voucherCode) {
      const customerTier = customer ? (await getMembershipSummary(customer._id)).tier : 'BRONZE';
      const voucher = await Voucher.findOne({
        code: new RegExp(`^${escapeRegex(voucherCode)}$`, 'i'),
        status: 'Active',
        usedBy: { $ne: customerKey }
      });
      if (!voucher || getEffectiveVoucherExpiry(voucher) < new Date()) {
        return res.status(409).json({ success: false, message: 'Mã ưu đãi đã hết hạn, không hợp lệ hoặc bạn đã sử dụng.' });
      }
      if (!tierCanUseVoucher(customerTier, voucher.minimumTier)) {
        const tierNames = { BRONZE: 'Đồng', SILVER: 'Bạc', GOLD: 'Vàng', DIAMOND: 'Kim Cương' };
        return res.status(403).json({ success: false, message: `Mã này chỉ dành cho khách hàng hạng ${tierNames[normalizeTier(voucher.minimumTier)]} trở lên.` });
      }
      if (subtotal < Number(voucher.minOrder || 0)) {
        return res.status(400).json({ success: false, message: `Đơn hàng cần đạt tối thiểu ${Number(voucher.minOrder || 0).toLocaleString('vi-VN')} đ để dùng mã này.` });
      }
      const reserved = await Voucher.updateOne({
        _id: voucher._id,
        status: 'Active',
        minOrder: { $lte: subtotal },
        usedBy: { $ne: customerKey }
      }, { $addToSet: { usedBy: customerKey } });
      const changedCount = reserved.modifiedCount ?? reserved.nModified ?? reserved.matchedCount ?? reserved.n ?? 0;
      if (changedCount !== 1) {
        return res.status(409).json({ success: false, message: 'Mã ưu đãi vừa được sử dụng hoặc không còn hợp lệ.' });
      }
      redeemedVoucher = voucher;
      discount = calculateVoucherDiscount(voucher, subtotal);
    }

    const total = Math.max(0, subtotal - discount);
    let order;
    try {
      order = await Order.create({
        tableNo,
        ...(customer ? { customer: customer._id } : { guestSessionId: customerKey }),
        customerName: customer?.name || customer?.username || customer?.phone || req.decoded.name || req.decoded.username,
        customerPhone: customer?.phone || '',
        items: orderItems,
        subtotal,
        discount,
        voucher: redeemedVoucher?._id,
        voucherCode: redeemedVoucher?.code || '',
        total,
        status: 'PENDING',
        paymentStatus: 'UNPAID'
      });
    } catch (createError) {
      if (redeemedVoucher) {
        await Voucher.updateOne({ _id: redeemedVoucher._id }, { $pull: { usedBy: customerKey } });
      }
      throw createError;
    }

    await order.populate('items.product');
    return res.status(201).json(order);
  } catch (err) {
    console.error('Create customer order error:', err);
    return res.status(500).json({ success: false, message: 'Không thể gửi đơn hàng lúc này.' });
  }
});

router.get('/orders', JwtUtil.requireRole('admin', 'receptionist', 'kitchen'), async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const yearValue = String(req.query.year || getVietnamYear());
  const year = yearValue === 'all' ? null : (/^\d{4}$/.test(yearValue) ? Number(yearValue) : getVietnamYear());
  const yearRange = year === null ? null : getVietnamYearRange(year);
  const yearMatch = yearRange ? { cdate: { $gte: yearRange.start, $lt: yearRange.end } } : {};
  const match = { ...yearMatch };
  const status = String(req.query.status || 'ALL').toUpperCase();
  if (status === 'PENDING') match.status = 'PENDING';
  else if (status === 'COOKING') match.status = { $in: ['COOKING', 'APPROVED'] };
  else if (status === 'COMPLETED') match.status = 'COMPLETED';
  else if (status === 'CANCELLED') match.status = { $in: ['CANCELED', 'CANCELLED'] };
  const type = String(req.query.type || 'ALL').toUpperCase();
  if (type === 'TABLE') match.tableNo = { $exists: true, $nin: ['', null] };
  else if (type === 'TAKEAWAY') match.$or = [{ tableNo: { $exists: false } }, { tableNo: '' }, { tableNo: null }];
  const paymentMethod = String(req.query.paymentMethod || 'ALL').toUpperCase();
  if (paymentMethod !== 'ALL') match.paymentMethod = paymentMethod;
  const search = String(req.query.search || '').trim();
  if (search) {
    const escapedSearch = escapeRegex(search);
    match.$and = [{ $or: [
      { customerName: { $regex: escapedSearch, $options: 'i' } },
      { customerPhone: { $regex: escapedSearch, $options: 'i' } },
      { tableNo: { $regex: escapedSearch, $options: 'i' } },
      { $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: escapedSearch, options: 'i' } } }
    ] }];
  }

  // Legacy consumers (kitchen/reception) still receive their array payload.
  // The admin history page opts into server pagination by sending `page`.
  if (!Object.prototype.hasOwnProperty.call(req.query, 'page')) {
    const recentCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const orders = await Order.find({ $or: [
      { status: { $in: ['PENDING', 'COOKING', 'APPROVED'] } },
      { status: 'COMPLETED', completedAt: { $gte: recentCutoff } },
      { status: 'COMPLETED', completedAt: { $exists: false }, cdate: { $gte: recentCutoff } }
    ] }).sort({ cdate: -1 }).populate('items.product').populate('customer', 'name username phone email');
    return res.json(orders);
  }

  const todayRange = getVietnamDayRange();
  const [orders, total, groupedStatuses, completedToday, yearRows] = await Promise.all([
    Order.find(match).sort({ cdate: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('items.product').populate('customer', 'name username phone email'),
    Order.countDocuments(match),
    Order.aggregate([{ $match: yearMatch }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Order.countDocuments({ status: 'COMPLETED', completedAt: { $gte: todayRange.start, $lt: todayRange.end } }),
    Order.aggregate([
      { $match: { cdate: { $type: 'date' } } },
      { $group: { _id: { $year: { date: '$cdate', timezone: 'Asia/Ho_Chi_Minh' } } } },
      { $sort: { _id: -1 } }
    ])
  ]);
  const counts = Object.fromEntries(groupedStatuses.map(row => [row._id, Number(row.count || 0)]));
  return res.json({
    orders,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    limit,
    year: year ?? 'all',
    years: [...new Set([getVietnamYear(), ...yearRows.map(row => Number(row._id))])].sort((a, b) => b - a),
    summary: {
      total: Object.values(counts).reduce((sum, count) => sum + count, 0),
      pending: counts.PENDING || 0,
      cooking: (counts.COOKING || 0) + (counts.APPROVED || 0),
      completed: counts.COMPLETED || 0,
      cancelled: (counts.CANCELED || 0) + (counts.CANCELLED || 0),
      completedToday
    }
  });
});

router.get('/orders/kitchen-average', JwtUtil.requireRole('kitchen'), async (req, res) => {
  try {
    const [summary] = await Order.aggregate([
      { $match: {
        status: 'COMPLETED',
        completedAt: { $type: 'date' },
        cdate: { $type: 'date' },
        $expr: { $gte: ['$completedAt', '$cdate'] }
      } },
      { $project: {
        durationMinutes: { $divide: [{ $subtract: ['$completedAt', '$cdate'] }, 60000] }
      } },
      { $group: {
        _id: null,
        averageMinutes: { $avg: '$durationMinutes' },
        completedOrderCount: { $sum: 1 }
      } }
    ]);
    return res.json({
      averageMinutes: summary?.averageMinutes ?? null,
      completedOrderCount: summary?.completedOrderCount || 0
    });
  } catch (error) {
    console.error('Kitchen completion average error:', error);
    return res.status(500).json({ success: false, message: 'Không thể tải thời gian hoàn thành trung bình.' });
  }
});

router.put('/orders/status/:id', JwtUtil.requireRole('kitchen'), async (req, res) => {
  const status = String(req.body.status || '').trim().toUpperCase();
  if (!['COOKING', 'COMPLETED'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Trạng thái đơn hàng không hợp lệ.' });
  }
  const previous = await Order.findById(req.params.id);
  if (!previous) return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
  const validTransition = status === 'COOKING'
    ? previous.status === 'PENDING'
    : ['COOKING', 'APPROVED'].includes(previous.status);
  if (!validTransition) {
    return res.status(409).json({ success: false, message: 'Đơn hàng đã được cập nhật hoặc không thể chuyển sang trạng thái này.' });
  }
  const update = { $set: { status } };
  if (status === 'COMPLETED' && previous.status !== 'COMPLETED') update.$set.completedAt = new Date();
  if (status !== 'COMPLETED') update.$unset = { completedAt: 1 };
  const order = await Order.findOneAndUpdate({ _id: previous._id, status: previous.status }, update, { new: true });
  if (!order) return res.status(409).json({ success: false, message: 'Đơn hàng vừa được cập nhật. Vui lòng thử lại.' });
  return res.json(order);
});

router.get('/customer/orders', JwtUtil.requireRole('customer'), async (req, res) => {
  const customerKey = String(req.decoded.id);
  const query = req.decoded.guest
    ? { guestSessionId: customerKey }
    : { customer: req.decoded.id };
  const orders = await Order.find(query).sort({ cdate: -1 }).populate('items.product');
  return res.json(orders);
});

const customerOrderOwner = (session) => session.guest
  ? { guestSessionId: String(session.id) }
  : { customer: session.id };

const pendingCustomerOrder = (order) => ({
  _id: order._id,
  status: 'PENDING',
  paymentStatus: { $ne: 'PAID' }
});

const releaseOrderVoucher = async (order, customerId) => {
  if (order.voucher) {
    await Voucher.updateOne({ _id: order.voucher }, { $pull: { usedBy: String(customerId) } });
  }
};

router.patch('/customer/orders/:id/items/:index', JwtUtil.requireRole('customer'), async (req, res) => {
  const index = Number(req.params.index);
  const { revision, remove, selectedToppings } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(req.params.id) || !Number.isSafeInteger(index) || index < 0
    || !Number.isSafeInteger(revision) || revision < 0) {
    return res.status(400).json({ message: 'Thông tin món hoặc đơn hàng không hợp lệ.' });
  }

  const owner = customerOrderOwner(req.decoded);
  const order = await Order.findOne({ _id: req.params.id, ...owner }).lean();
  if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng của bạn.' });
  if (order.status !== 'PENDING' || order.paymentStatus === 'PAID' || (order.itemsRevision ?? 0) !== revision) {
    return res.status(409).json({ message: 'Đơn hàng đã thay đổi hoặc được tiếp nhận. Vui lòng kiểm tra lại.' });
  }
  const item = order.items?.[index];
  if (!item) return res.status(404).json({ message: 'Không tìm thấy món trong đơn.' });

  const items = [...order.items];
  if (remove === true) {
    items.splice(index, 1);
  } else {
    if (item.drinkOptions || !selectedToppings || typeof selectedToppings !== 'object' || Array.isArray(selectedToppings)
      || Object.keys(selectedToppings).some(name => !Object.hasOwn(item.selectedToppings || {}, name))) {
      return res.status(400).json({ message: 'Bạn chỉ có thể thay đổi số lượng topping đã chọn.' });
    }
    const product = await Product.findById(item.product).select('toppings').lean();
    const pricedToppings = priceToppings(selectedToppings, product?.toppings);
    if (!pricedToppings) {
      return res.status(400).json({ message: 'Một topping hiện không còn trong thực đơn. Hãy giảm topping đó về 0.' });
    }
    items[index] = { ...item, ...pricedToppings };
  }

  const filter = { ...pendingCustomerOrder(order), ...owner, itemsRevision: order.itemsRevision ?? null };
  const subtotal = items.reduce((sum, line) => sum + (Number(line.price || 0) + Number(line.toppingTotal || 0)) * Number(line.quantity || 0), 0);
  let discount = 0;
  if (items.length && order.voucher) {
    const voucher = await Voucher.findById(order.voucher);
    if (voucher && subtotal < Number(voucher.minOrder || 0)) {
      return res.status(400).json({ message: `Đơn cần đạt tối thiểu ${Number(voucher.minOrder).toLocaleString('vi-VN')}đ để giữ mã ưu đãi.` });
    }
    discount = voucher ? calculateVoucherDiscount(voucher, subtotal) : Math.min(subtotal, Number(order.discount || 0));
  }

  const changes = items.length
    ? { items, subtotal, discount, total: subtotal - discount }
    : { status: 'CANCELED' };
  const updatedOrder = await Order.findOneAndUpdate(filter, {
    $set: { ...changes, itemsRevision: revision + 1 }
  }, { new: true }).populate('items.product');
  if (!updatedOrder) {
    return res.status(409).json({ message: 'Đơn vừa thay đổi hoặc được tiếp nhận. Vui lòng kiểm tra lại.' });
  }
  if (!items.length) await releaseOrderVoucher(order, req.decoded.id);
  return res.json(updatedOrder);
});

router.put('/customer/orders/:id/cancel', JwtUtil.requireRole('customer'), async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Mã đơn hàng không hợp lệ.' });
  }

  const ownerQuery = customerOrderOwner(req.decoded);
  const order = await Order.findOne({ _id: req.params.id, ...ownerQuery });
  if (!order) return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng của bạn.' });
  if (order.status !== 'PENDING' || order.paymentStatus === 'PAID') {
    return res.status(409).json({ success: false, message: 'Chỉ có thể huỷ đơn đang chờ nhà hàng xác nhận.' });
  }

  const cancelledOrder = await Order.findOneAndUpdate(
    { ...pendingCustomerOrder(order), ...ownerQuery },
    { $set: { status: 'CANCELED' } },
    { new: true }
  ).populate('items.product');
  if (!cancelledOrder) {
    return res.status(409).json({ success: false, message: 'Đơn vừa được nhà hàng tiếp nhận nên không thể huỷ.' });
  }

  await releaseOrderVoucher(order, req.decoded.id);
  return res.json({ success: true, order: cancelledOrder });
});

router.get('/customer-vouchers', JwtUtil.requireRole('customer'), async (req, res) => {
  try {
    if (req.decoded.guest) return res.json({ canUseVouchers: false, vouchers: [] });

    const customerKey = String(req.decoded.id);
    const membership = await getMembershipSummary(customerKey);
    const candidates = await Voucher.find({
      status: 'Active',
      usedBy: { $ne: customerKey }
    }).select('code title discount discountType minOrder expiryDate description minimumTier').sort({ expiryDate: 1 });
    const now = new Date();
    return res.json({
      canUseVouchers: true,
      vouchers: candidates.filter(voucher =>
        getEffectiveVoucherExpiry(voucher) >= now && tierCanUseVoucher(membership.tier, voucher.minimumTier)
      )
    });
  } catch (err) {
    console.error('Load customer vouchers error:', err);
    return res.status(500).json({ success: false, message: 'Không thể tải mã ưu đãi lúc này.' });
  }
});

router.post('/customer-vouchers/validate', JwtUtil.requireRole('customer'), async (req, res) => {
  if (req.decoded.guest) {
    return res.status(403).json({ success: false, message: 'Khách chưa đăng nhập không thể sử dụng mã ưu đãi.' });
  }
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const subtotal = Number(req.body.subtotal);
    if (!code || !Number.isFinite(subtotal) || subtotal <= 0) {
      return res.status(400).json({ success: false, message: 'Nhập mã ưu đãi và thêm món vào giỏ trước.' });
    }
    const customerKey = String(req.decoded.id);
    const membership = await getMembershipSummary(customerKey);
    const voucher = await Voucher.findOne({
      code: new RegExp(`^${escapeRegex(code)}$`, 'i'),
      status: 'Active',
      usedBy: { $ne: customerKey }
    }).select('code title discount discountType minOrder expiryDate description minimumTier');
    if (!voucher || getEffectiveVoucherExpiry(voucher) < new Date()) {
      return res.status(404).json({ success: false, message: 'Mã ưu đãi không hợp lệ, hết hạn hoặc đã được sử dụng.' });
    }
    if (!tierCanUseVoucher(membership.tier, voucher.minimumTier)) {
      const tierNames = { BRONZE: 'Đồng', SILVER: 'Bạc', GOLD: 'Vàng', DIAMOND: 'Kim Cương' };
      return res.status(403).json({ success: false, message: `Mã này chỉ dành cho khách hàng hạng ${tierNames[normalizeTier(voucher.minimumTier)]} trở lên.` });
    }
    if (subtotal < Number(voucher.minOrder || 0)) {
      return res.status(400).json({ success: false, message: `Đơn hàng cần đạt tối thiểu ${Number(voucher.minOrder || 0).toLocaleString('vi-VN')} đ để dùng mã này.` });
    }
    return res.json({
      code: voucher.code,
      title: voucher.title,
      discount: voucher.discount,
      discountType: voucher.discountType,
      discountAmount: calculateVoucherDiscount(voucher, subtotal),
      minOrder: voucher.minOrder,
      minimumTier: normalizeTier(voucher.minimumTier),
      expiryDate: getEffectiveVoucherExpiry(voucher)
    });
  } catch (err) {
    console.error('Validate customer voucher error:', err);
    return res.status(500).json({ success: false, message: 'Không thể kiểm tra mã ưu đãi lúc này.' });
  }
});

// 4. KHÁCH HÀNG (CUSTOMER)
const findManagedAccount = (accountType, id) => accountType === 'customer'
  ? Customer.findOne({ _id: id, ...registeredCustomerFilter })
  : Admin.findById(id);

router.get('/accounts', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const search = String(req.query.search || '').trim().toLocaleLowerCase('vi');
    const roleFilter = String(req.query.role || 'ALL').toLowerCase();
    const tierFilter = String(req.query.tier || 'ALL').toUpperCase();
    const statusFilter = String(req.query.status || 'ALL').toUpperCase();
    const [customerAccounts, staffAccounts] = await Promise.all([
      Customer.find(registeredCustomerFilter)
        .select('username name phone email address cdate active role totalSpent')
        .lean(),
      Admin.find({}).select('username name phone email address role active').lean()
    ]);

    const memberAccounts = customerAccounts.filter(account =>
      normalizeAccountRole(account.role || 'customer') === 'customer'
    );
    const memberIds = memberAccounts.map(account => account._id);
    const { start: monthStart, end: monthEnd } = getVietnamMonthRange();
    const paidOrders = {
      customer: { $in: memberIds },
      status: { $nin: ['CANCELED', 'CANCELLED'] },
      $or: [
        { paymentStatus: 'PAID' },
        { paymentStatus: { $exists: false }, status: { $in: ['APPROVED', 'COMPLETED'] } }
      ]
    };
    const [spendingRows, monthlyPointRows] = memberIds.length ? await Promise.all([
      Order.aggregate([
        { $match: paidOrders },
        { $group: {
          _id: '$customer',
          totalSpent: { $sum: { $ifNull: ['$total', 0] } },
          lastOrderDate: { $max: { $ifNull: ['$paidAt', '$cdate'] } }
        } }
      ]),
      Order.aggregate([
        { $match: paidOrders },
        { $match: { $expr: { $and: [
          { $gte: [{ $ifNull: ['$paidAt', '$cdate'] }, monthStart] },
          { $lt: [{ $ifNull: ['$paidAt', '$cdate'] }, monthEnd] }
        ] } } },
        { $group: { _id: '$customer', monthlySpent: { $sum: { $ifNull: ['$total', 0] } } } }
      ])
    ]) : [[], []];

    const spendingByMember = new Map(spendingRows.map(row => [String(row._id), row]));
    const pointsByMember = new Map(monthlyPointRows.map(row => [String(row._id), Math.floor(Number(row.monthlySpent || 0) / 10000)]));
    const memberDetails = memberAccounts.map(account => {
      const spending = spendingByMember.get(String(account._id));
      const totalSpent = Math.max(Number(account.totalSpent || 0), Number(spending?.totalSpent || 0));
      return {
        totalSpent,
        points: pointsByMember.get(String(account._id)) || 0,
        lastOrderDate: spending?.lastOrderDate || null,
        membershipTier: getTierFromSpend(totalSpent)
      };
    });
    const tierCounts = Object.fromEntries(MEMBER_TIERS.map(tier => [tier, 0]));
    memberDetails.forEach(member => { tierCounts[member.membershipTier] += 1; });
    const monthKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit'
    }).format(new Date());
    const summary = {
      total: memberAccounts.length,
      newThisMonth: memberAccounts.filter(account => account.cdate && new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit'
      }).format(new Date(account.cdate)) === monthKey).length,
      vip: tierCounts.GOLD + tierCounts.DIAMOND,
      totalPoints: memberDetails.reduce((sum, member) => sum + member.points, 0),
      tiers: tierCounts
    };
    const memberDetailsById = new Map(memberAccounts.map((account, index) => [String(account._id), memberDetails[index]]));

    const accounts = [
      ...customerAccounts.map(account => {
        const role = normalizeAccountRole(account.role || 'customer') || 'customer';
        return {
          ...account,
          accountType: 'customer',
          accountKind: role === 'customer' ? 'customer' : 'staff',
          role,
          active: Number(account.active) === 0 ? 0 : 1,
          ...(role === 'customer' ? memberDetailsById.get(String(account._id)) : {})
        };
      }),
      ...staffAccounts.map(account => ({
        ...account,
        accountType: 'staff',
        accountKind: 'staff',
        role: normalizeAccountRole(account.role || 'admin') || 'admin',
        active: Number(account.active) === 0 ? 0 : 1
      }))
    ].filter(account => {
      const searchable = [account.name, account.username, account.phone, account.email]
        .filter(Boolean).join(' ').toLocaleLowerCase('vi');
      const matchesSearch = !search || searchable.includes(search);
      const matchesRole = roleFilter === 'all' || account.role === roleFilter;
      const matchesTier = tierFilter === 'ALL' ||
        (account.accountKind === 'customer' && account.membershipTier === tierFilter);
      const matchesStatus = statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && account.active === 1) ||
        (statusFilter === 'LOCKED' && account.active === 0);
      return matchesSearch && matchesRole && matchesTier && matchesStatus;
    }).sort((a, b) => new Date(b.cdate || 0) - new Date(a.cdate || 0));

    return res.json({
      accounts: accounts.slice((page - 1) * limit, page * limit),
      total: accounts.length,
      page,
      pages: Math.max(1, Math.ceil(accounts.length / limit)),
      limit,
      summary
    });
  } catch (error) {
    console.error('Load accounts error:', error);
    return res.status(500).json({ success: false, message: 'Không thể tải danh sách tài khoản.' });
  }
});

router.put('/accounts/:accountType/:id/role', JwtUtil.requireRole('admin'), async (req, res) => {
  const { accountType, id } = req.params;
  const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
  const role = requestedRole ? normalizeAccountRole(requestedRole) : null;
  if (!['customer', 'staff'].includes(accountType) || !mongoose.Types.ObjectId.isValid(id) || !role) {
    return res.status(400).json({ success: false, message: 'Thông tin tài khoản hoặc quyền không hợp lệ.' });
  }

  try {
    const convertsStaffToCustomer = accountType === 'staff' && role === 'customer';
    const result = await mongoose.connection.transaction(async (session) => {
      const query = findManagedAccount(accountType, id).session(session);
      if (convertsStaffToCustomer) query.select('+password');
      const account = await query;
      if (!account) {
        return { status: 404, message: 'Không tìm thấy tài khoản.' };
      }
      if (Number(account.active) === 0) {
        return { status: 409, message: 'Hãy mở khóa tài khoản trước khi thay đổi quyền.' };
      }

      const actorType = req.decoded.accountType || 'staff';
      if (String(account._id) === String(req.decoded.id) && accountType === actorType && role !== 'admin') {
        return { status: 409, message: 'Bạn không thể tự hạ quyền tài khoản đang đăng nhập.' };
      }

      const currentRole = normalizeAccountRole(account.role || (accountType === 'staff' ? 'admin' : 'customer'));
      if (role === currentRole && !convertsStaffToCustomer) {
        return { _id: account._id, accountType, role };
      }

      if (currentRole === 'admin' && role !== 'admin') {
        const staffAdmins = await Admin.countDocuments({
          active: { $ne: 0 },
          $or: [{ role: 'admin' }, { role: { $exists: false } }, { role: null }, { role: '' }]
        }).session(session);
        const customerAdmins = await Customer.countDocuments({
          ...registeredCustomerFilter, role: 'admin', active: { $ne: 0 }
        }).session(session);
        if (staffAdmins + customerAdmins <= 1) {
          return { status: 409, message: 'Hệ thống cần giữ lại ít nhất một quản trị viên.' };
        }
      }

      const authVersion = Number(account.authVersion || 0) + 1;
      if (convertsStaffToCustomer) {
        const { _id, username, password, name, address, phone, email, cdate } = account.toObject();
        if (!username || !password) {
          return { status: 409, message: 'Tài khoản thiếu thông tin đăng nhập để chuyển sang khách hàng.' };
        }

        const usernamePattern = new RegExp('^' + escapeRegex(username) + '$', 'i');
        const conflict = await Customer.exists({ $or: [{ _id }, { username: usernamePattern }] }).session(session);
        if (conflict) {
          return { status: 409, message: 'Không thể chuyển tài khoản vì thông tin đăng nhập đã được sử dụng.' };
        }

        const deletion = await account.deleteOne({ session });
        if (deletion.deletedCount !== 1) {
          return { status: 409, message: 'Tài khoản vừa thay đổi. Vui lòng tải lại và thử lại.' };
        }
        const customer = new Customer({
          _id, username, password: await hashPassword(password), passwordHashed: true,
          name, address, phone, email, cdate: cdate || new Date(),
          role, authVersion, active: 1
        });
        await customer.save({ session });
        return { _id, accountType: 'customer', role };
      }

      account.role = role;
      account.authVersion = authVersion;
      await account.save({ session });
      return { _id: account._id, accountType, role };
    });

    if (result.status) {
      return res.status(result.status).json({ success: false, message: result.message });
    }
    return res.json({ success: true, account: result });
  } catch (error) {
    console.error('Update account role error:', error);
    return res.status(500).json({ success: false, message: 'Không thể cập nhật quyền tài khoản.' });
  }
});

router.put('/accounts/:accountType/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const { accountType, id } = req.params;
    if (!['customer', 'staff'].includes(accountType) || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Thông tin tài khoản không hợp lệ.' });
    }

    const account = await findManagedAccount(accountType, id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    const name = String(req.body.name ?? account.name ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
    const phone = String(req.body.phone ?? account.phone ?? '').trim().replace(/[\s()-]/g, '');
    const email = String(req.body.email ?? account.email ?? '').trim();
    const address = String(req.body.address ?? account.address ?? '').trim();
    const nextActive = req.body.active !== undefined ? (Number(req.body.active) === 0 ? 0 : 1) : (Number(account.active) === 0 ? 0 : 1);

    if (name && !isValidPersonName(name)) {
      return res.status(400).json({ success: false, message: 'Họ tên không hợp lệ.' });
    }
    if (phone && !/^0\d{9}$/.test(phone)) {
      return res.status(400).json({ success: false, message: 'Số điện thoại phải có 10 chữ số và bắt đầu bằng 0.' });
    }

    const isSelf = String(account.username || account.phone || '').toLowerCase() === String(req.decoded.username || '').toLowerCase();
    if (isSelf && nextActive === 0) {
      return res.status(409).json({ success: false, message: 'Bạn không thể tự khóa tài khoản đang đăng nhập.' });
    }

    const currentRole = normalizeAccountRole(account.role || (accountType === 'staff' ? 'admin' : 'customer'));
    if (currentRole === 'admin' && nextActive === 0) {
      const [staffAdmins, customerAdmins] = await Promise.all([
        Admin.countDocuments({ $or: [{ role: 'admin' }, { role: { $exists: false } }, { role: null }] }),
        Customer.countDocuments({ role: 'admin', active: { $ne: 0 } })
      ]);
      if (staffAdmins + customerAdmins <= 1) {
        return res.status(409).json({ success: false, message: 'Hệ thống cần giữ lại ít nhất một quản trị viên.' });
      }
    }

    if (phone) {
      const duplicatePhone = await Customer.findOne({ phone, _id: { $ne: account._id } });
      if (duplicatePhone) {
        return res.status(409).json({ success: false, message: 'Số điện thoại đã được sử dụng bởi tài khoản khác.' });
      }
    }

    const prevActive = Number(account.active) === 0 ? 0 : 1;
    account.name = name;
    if (accountType === 'customer' || 'phone' in account.schema.paths) account.phone = phone;
    if (accountType === 'customer' || 'email' in account.schema.paths) account.email = email;
    if ('address' in account.schema.paths) account.address = address;
    account.active = nextActive;
    if (prevActive !== 0 && nextActive === 0) {
      account.authVersion = Number(account.authVersion || 0) + 1;
    }

    await account.save();

    return res.json({
      success: true,
      account: {
        _id: account._id,
        accountType,
        name: account.name,
        username: account.username,
        phone: account.phone || '',
        email: account.email || '',
        address: account.address || '',
        active: Number(account.active) === 0 ? 0 : 1
      }
    });
  } catch (error) {
    console.error('Update account detail error:', error);
    return res.status(500).json({ success: false, message: 'Không thể cập nhật thông tin tài khoản.' });
  }
});
router.put('/accounts/customer/:id/password', JwtUtil.requireRole('admin'), resetManagedPassword);

router.delete('/accounts/:accountType/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const { accountType, id } = req.params;
    if (!['customer', 'staff'].includes(accountType) || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Thông tin tài khoản không hợp lệ.' });
    }

    const account = await findManagedAccount(accountType, id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    const isSelf = String(account.username || account.phone || '').toLowerCase() === String(req.decoded.username || '').toLowerCase();
    if (isSelf) {
      return res.status(409).json({ success: false, message: 'Bạn không thể tự xóa tài khoản đang đăng nhập.' });
    }

    const currentRole = normalizeAccountRole(account.role || (accountType === 'staff' ? 'admin' : 'customer'));
    if (currentRole === 'admin') {
      const [staffAdmins, customerAdmins] = await Promise.all([
        Admin.countDocuments({ $or: [{ role: 'admin' }, { role: { $exists: false } }, { role: null }] }),
        Customer.countDocuments({ role: 'admin', active: { $ne: 0 } })
      ]);
      if (staffAdmins + customerAdmins <= 1) {
        return res.status(409).json({ success: false, message: 'Hệ thống cần giữ lại ít nhất một quản trị viên.' });
      }
    }

    await account.deleteOne();
    return res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete account error:', error);
    return res.status(500).json({ success: false, message: 'Không thể xóa tài khoản.' });
  }
});
router.get('/customers', JwtUtil.requireRole('admin'), async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const yearValue = String(req.query.year || getVietnamYear());
  const year = yearValue === 'all' ? null : (/^\d{4}$/.test(yearValue) ? Number(yearValue) : getVietnamYear());
  const yearRange = year === null ? null : getVietnamYearRange(year);
  const customerQuery = { password: { $exists: true, $ne: null } };
  if (yearRange) customerQuery.cdate = { $gte: yearRange.start, $lt: yearRange.end };

  const [allCustomers, yearRows] = await Promise.all([
    Customer.find(customerQuery).select('-password').sort({ cdate: -1 }).lean(),
    Customer.aggregate([
      { $match: { password: { $exists: true, $ne: null }, cdate: { $type: 'date' } } },
      { $group: { _id: { $year: { date: '$cdate', timezone: 'Asia/Ho_Chi_Minh' } } } },
      { $sort: { _id: -1 } }
    ])
  ]);
  const years = [...new Set([getVietnamYear(), ...yearRows.map(row => Number(row._id))])].sort((a, b) => b - a);
  if (!allCustomers.length) {
    return res.json({
      customers: [], total: 0, page, pages: 1, limit, year: year ?? 'all', years,
      summary: { total: 0, newThisMonth: 0, vip: 0, totalPoints: 0, tiers: {} }
    });
  }

  const customerIds = allCustomers.map(customer => customer._id);
  const eligibleOrders = {
    customer: { $in: customerIds },
    status: { $nin: ['CANCELED', 'CANCELLED'] },
    $or: [
      { paymentStatus: 'PAID' },
      { paymentStatus: { $exists: false }, status: { $in: ['APPROVED', 'COMPLETED'] } }
    ]
  };
  const { start: monthStart, end: monthEnd } = getVietnamMonthRange();
  const [spendingRows, monthlyPointRows] = await Promise.all([
    Order.aggregate([
      { $match: eligibleOrders },
      { $group: {
        _id: '$customer',
        totalSpent: { $sum: { $ifNull: ['$total', 0] } },
        lastOrderDate: { $max: { $ifNull: ['$paidAt', '$cdate'] } }
      } }
    ]),
    Order.aggregate([
      { $match: eligibleOrders },
      { $match: { $expr: { $and: [
        { $gte: [{ $ifNull: ['$paidAt', '$cdate'] }, monthStart] },
        { $lt: [{ $ifNull: ['$paidAt', '$cdate'] }, monthEnd] }
      ] } } },
      { $group: { _id: '$customer', monthlySpent: { $sum: { $ifNull: ['$total', 0] } } } }
    ])
  ]);
  const spendingByCustomer = new Map(spendingRows.map(row => [String(row._id), row]));
  const monthlyPointsByCustomer = new Map(monthlyPointRows.map(row => [String(row._id), Math.floor(Number(row.monthlySpent || 0) / 10000)]));
  const customers = allCustomers.map(customer => {
    const spending = spendingByCustomer.get(String(customer._id));
    const totalSpent = Math.max(Number(customer.totalSpent || 0), Number(spending?.totalSpent || 0));
    return {
      ...customer,
      totalSpent,
      points: monthlyPointsByCustomer.get(String(customer._id)) || 0,
      lastOrderDate: spending?.lastOrderDate || customer.lastOrderDate || null
    };
  });

  const tiers = customers.reduce((result, customer) => {
    const tier = getTierFromSpend(customer.totalSpent);
    result[tier] = (result[tier] || 0) + 1;
    return result;
  }, {});
  const currentMonthKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit'
  }).format(new Date());
  const summary = {
    total: customers.length,
    newThisMonth: customers.filter(customer => customer.cdate && new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit'
    }).format(new Date(customer.cdate)) === currentMonthKey).length,
    vip: (tiers.GOLD || 0) + (tiers.DIAMOND || 0),
    totalPoints: customers.reduce((sum, customer) => sum + Number(customer.points || 0), 0),
    tiers
  };

  const search = String(req.query.search || '').trim().toLocaleLowerCase('vi');
  const tierFilter = String(req.query.tier || 'ALL').toUpperCase();
  const statusFilter = String(req.query.status || 'ALL').toUpperCase();
  const sort = String(req.query.sort || 'NEWEST').toUpperCase();
  let filtered = customers.filter(customer => {
    const rank = getTierFromSpend(customer.totalSpent);
    const searchable = [customer.name, customer.username, customer.phone, customer.email].filter(Boolean).join(' ').toLocaleLowerCase('vi');
    const matchesSearch = !search || searchable.includes(search);
    const matchesTier = tierFilter === 'ALL' || tierFilter === rank;
    const matchesStatus = statusFilter === 'ALL' ||
      (statusFilter === 'ACTIVE' && Number(customer.active) !== 0) ||
      (statusFilter === 'LOCKED' && Number(customer.active) === 0);
    return matchesSearch && matchesTier && matchesStatus;
  });
  if (sort === 'SPENT_DESC') filtered.sort((a, b) => b.totalSpent - a.totalSpent);
  else if (sort === 'SPENT_ASC') filtered.sort((a, b) => a.totalSpent - b.totalSpent);
  else if (sort === 'POINTS_DESC') filtered.sort((a, b) => b.points - a.points);
  else if (sort === 'POINTS_ASC') filtered.sort((a, b) => a.points - b.points);
  else filtered.sort((a, b) => new Date(b.cdate || 0) - new Date(a.cdate || 0));

  const total = filtered.length;
  const pageCustomers = filtered.slice((page - 1) * limit, page * limit);
  return res.json({
    customers: pageCustomers,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    limit,
    year: year ?? 'all',
    years,
    summary
  });
});
router.delete('/customers/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Mã khách hàng không hợp lệ.' });
  }
  const customer = await Customer.findOneAndDelete({ _id: req.params.id, password: { $exists: true, $ne: null } });
  if (!customer) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản khách hàng.' });
  return res.json({ success: true, deletedId: customer._id });
});

router.put('/customers/status/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  const customer = await Customer.findByIdAndUpdate(req.params.id, { active: req.body.active }, { new: true });
  res.json(customer);
});

router.post('/reception/customers', JwtUtil.requireRole('receptionist'), async (req, res) => {
  const name = String(req.body.name || '').normalize('NFC').trim().replace(/\s+/g, ' ');
  const phone = String(req.body.phone || '').trim().replace(/[\s()-]/g, '');
  const username = String(req.body.username || '').trim().slice(0, 60);
  const password = String(req.body.password || '');
  const email = String(req.body.email || '').trim().slice(0, 150);
  const review = String(req.body.review || '').trim().slice(0, 1000);
  const rating = Number(req.body.rating);
  if (!isValidPersonName(name)) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập họ tên hợp lệ, gồm ít nhất 2 chữ và không có số.' });
  }
  if (!/^0\d{9}$/.test(phone)) {
    return res.status(400).json({ success: false, message: 'Số điện thoại phải có đúng 10 chữ số và bắt đầu bằng số 0.' });
  }
  if (!username || password.length < 6 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập tên, số điện thoại, tên đăng nhập, mật khẩu từ 6 ký tự và đánh giá từ 1 đến 5 sao.' });
  }

  const usernamePattern = new RegExp(`^${escapeRegex(username)}$`, 'i');
  const existingCustomer = await Customer.findOne({ $or: [{ phone }, { username: usernamePattern }] });
  if (existingCustomer) {
    return res.status(409).json({ success: false, message: 'Số điện thoại hoặc tên đăng nhập đã được sử dụng.' });
  }

  const customer = await Customer.create({
    name, phone, username, password: await hashPassword(password), passwordHashed: true,
    email, rating, review, cdate: new Date(), active: 1
  });
  return res.status(201).json({
    success: true,
    customer: { id: customer._id, name: customer.name, username: customer.username, phone: customer.phone, rating: customer.rating }
  });
});

// 5. MÃ GIẢM GIÁ (VOUCHER)
router.get('/vouchers', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const vouchers = await Voucher.find().sort({ _id: -1 });
    const now = new Date();
    
    const processedVouchers = vouchers.map((v, index) => {
      const currentStatus = getEffectiveVoucherExpiry(v) < now ? 'Expired' : v.status;
      return {
        ...v.toObject(),
        minimumTier: normalizeTier(v.minimumTier),
        autoIndex: index + 1,
        computedStatus: currentStatus
      };
    });

    res.json(processedVouchers);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/vouchers', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const payload = buildVoucherPayload(req.body);
    if (payload.error) return res.status(400).json({ success: false, message: payload.error });
    if (payload.expiryDate < new Date()) {
      return res.status(400).json({ success: false, message: 'Ngày hết hạn không thể ở quá khứ.' });
    }
    const duplicate = await Voucher.findOne({ code: new RegExp(`^${escapeRegex(payload.code)}$`, 'i') });
    if (duplicate) return res.status(409).json({ success: false, message: 'Mã voucher này đã tồn tại.' });
    const newVoucher = new Voucher(payload);
    const saved = await newVoucher.save();
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/vouchers/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const payload = buildVoucherPayload(req.body);
    if (payload.error) return res.status(400).json({ success: false, message: payload.error });
    const duplicate = await Voucher.findOne({
      code: new RegExp(`^${escapeRegex(payload.code)}$`, 'i'),
      _id: { $ne: req.params.id }
    });
    if (duplicate) return res.status(409).json({ success: false, message: 'Mã voucher này đã tồn tại.' });
    const updated = await Voucher.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    if (!updated) return res.status(404).json({ success: false, message: 'Không tìm thấy mã voucher.' });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/vouchers/:id', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    await Voucher.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. BÁO CÁO (DASHBOARD)
router.get('/reports', JwtUtil.requireRole('admin'), async (req, res) => {
  try {
    const vietnamNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
    const today = `${vietnamNow.getUTCFullYear()}-${String(vietnamNow.getUTCMonth() + 1).padStart(2, '0')}-${String(vietnamNow.getUTCDate()).padStart(2, '0')}`;
    const periodType = req.query.periodType === 'month' ? 'month' : 'day';
    const defaultPeriod = periodType === 'month' ? today.slice(0, 7) : today;
    const fromDate = String(req.query.fromDate || defaultPeriod);
    const toDate = String(req.query.toDate || defaultPeriod);
    const isValidDate = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    };
    const isValidMonth = (value) => {
      if (!/^\d{4}-\d{2}$/.test(value)) return false;
      const [year, month] = value.split('-').map(Number);
      return month >= 1 && month <= 12 && year >= 1;
    };
    const isValidPeriod = periodType === 'month'
      ? isValidMonth(fromDate) && isValidMonth(toDate)
      : isValidDate(fromDate) && isValidDate(toDate);
    if (!isValidPeriod || fromDate > toDate) {
      return res.status(400).json({ success: false, message: 'Khoảng thời gian lọc không hợp lệ.' });
    }

    const [startYear, startMonth, startDay = 1] = fromDate.split('-').map(Number);
    const [endYear, endMonth, endDay = 1] = toDate.split('-').map(Number);
    const vietnamOffset = 7 * 60 * 60 * 1000;
    const startDateObj = new Date(Date.UTC(startYear, startMonth - 1, periodType === 'month' ? 1 : startDay) - vietnamOffset);
    const endDateObj = new Date((periodType === 'month'
      ? Date.UTC(endYear, endMonth, 1)
      : Date.UTC(endYear, endMonth - 1, endDay + 1)) - vietnamOffset);
    const chartDateFormat = periodType === 'month' ? '%Y-%m' : '%Y-%m-%d';
    const paidOrderMatch = {
      status: { $nin: ['CANCELED', 'CANCELLED'] },
      $or: [
        { paymentStatus: 'PAID' },
        { paymentStatus: { $exists: false }, status: { $in: ['APPROVED', 'COMPLETED'] } }
      ],
      $expr: {
        $and: [
          { $gte: [{ $ifNull: ['$paidAt', '$cdate'] }, startDateObj] },
          { $lt: [{ $ifNull: ['$paidAt', '$cdate'] }, endDateObj] }
        ]
      }
    };

    const [revenueByDay, costByDay, ordersByDay, customersByDay, orders, customerCounts, products, pendingOrders, topItems] = await Promise.all([
      Order.aggregate([
        { $match: paidOrderMatch },
        { $group: {
          _id: { $dateToString: { format: chartDateFormat, date: { $ifNull: ['$paidAt', '$cdate'] }, timezone: 'Asia/Ho_Chi_Minh' } },
          revenue: { $sum: '$total' }
        } }
      ]),
      Order.aggregate([
        { $match: paidOrderMatch },
        { $unwind: '$items' },
        { $lookup: { from: 'products', localField: 'items.product', foreignField: '_id', as: 'productInfo' } },
        { $set: {
          effectiveCost: { $ifNull: [
            '$items.costPrice',
            { $ifNull: [{ $arrayElemAt: ['$productInfo.costPrice', 0] }, 0] }
          ] },
          effectiveToppingCost: { $ifNull: ['$items.toppingCostTotal', 0] }
        } },
        { $group: {
          _id: { $dateToString: { format: chartDateFormat, date: { $ifNull: ['$paidAt', '$cdate'] }, timezone: 'Asia/Ho_Chi_Minh' } },
          cost: { $sum: { $multiply: [
            { $add: ['$effectiveCost', '$effectiveToppingCost'] },
            { $ifNull: ['$items.quantity', 0] }
          ] } }
        } }
      ]),
      Order.aggregate([
        { $match: paidOrderMatch },
        { $group: {
          _id: { $dateToString: { format: chartDateFormat, date: { $ifNull: ['$paidAt', '$cdate'] }, timezone: 'Asia/Ho_Chi_Minh' } },
          orders: { $sum: 1 }
        } }
      ]),
      Order.aggregate([
        { $match: paidOrderMatch },
        { $group: {
          _id: {
            date: { $dateToString: { format: chartDateFormat, date: { $ifNull: ['$paidAt', '$cdate'] }, timezone: 'Asia/Ho_Chi_Minh' } },
            customer: { $ifNull: ['$customer', { $ifNull: ['$guestSessionId', { $toString: '$_id' }] }] }
          }
        } },
        { $group: { _id: '$_id.date', customers: { $sum: 1 } } }
      ]),
      Order.countDocuments(paidOrderMatch),
      Order.aggregate([
        { $match: paidOrderMatch },
        { $group: { _id: { $ifNull: ['$customer', { $ifNull: ['$guestSessionId', { $toString: '$_id' }] }] } } },
        { $count: 'count' }
      ]),
      Product.countDocuments(),
      Order.find({ status: 'PENDING', cdate: { $gte: startDateObj, $lt: endDateObj } }).sort({ cdate: -1 }).limit(5),
      Order.aggregate([
        { $match: paidOrderMatch },
        { $unwind: '$items' },
        { $group: { _id: '$items.product', totalSold: { $sum: '$items.quantity' } } },
        { $sort: { totalSold: -1 } },
        { $limit: 4 }
      ])
    ]);

    const revenueByDate = new Map(revenueByDay.map(item => [item._id, Number(item.revenue || 0)]));
    const costByDate = new Map(costByDay.map(item => [item._id, Number(item.cost || 0)]));
    const ordersByDate = new Map(ordersByDay.map(item => [item._id, Number(item.orders || 0)]));
    const customersByDate = new Map(customersByDay.map(item => [item._id, Number(item.customers || 0)]));
    const chartData = [];
    const cursor = new Date(Date.UTC(startYear, startMonth - 1, periodType === 'month' ? 1 : startDay));
    const lastDate = new Date(Date.UTC(endYear, endMonth - 1, periodType === 'month' ? 1 : endDay));
    while (cursor <= lastDate) {
      const key = cursor.toISOString().slice(0, periodType === 'month' ? 7 : 10);
      const revenue = revenueByDate.get(key) || 0;
      const cost = costByDate.get(key) || 0;
      chartData.push({
        _id: key,
        revenue,
        cost,
        profit: revenue - cost,
        orders: ordersByDate.get(key) || 0,
        customers: customersByDate.get(key) || 0
      });
      if (periodType === 'month') cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      else cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    const revenue = chartData.reduce((sum, item) => sum + item.revenue, 0);
    const cost = chartData.reduce((sum, item) => sum + item.cost, 0);
    const profit = revenue - cost;
    const customers = Number(customerCounts[0]?.count || 0);
    const topProductsRaw = await Product.populate(topItems, { path: '_id' });
    const topProducts = topProductsRaw.map(item => ({
      _id: item._id?._id,
      name: item._id?.name || 'Món ăn',
      price: item._id?.price || 0,
      image: item._id?.image || '',
      totalSold: item.totalSold
    }));

    return res.json({
      reportVersion: 6,
      period: { periodType, fromDate, toDate },
      revenue,
      cost,
      profit,
      orders,
      customers,
      products,
      chartData,
      tableRequests: pendingOrders,
      topProducts
    });
  } catch (err) {
    console.error("Lỗi báo cáo:", err);
    res.status(500).json({ error: err.message });
  }
});
// Reception desk APIs: table occupancy, reservations, guest service requests, and checkout.
const getTableNumber = (value) => {
  const match = String(value || '').match(/\d+/);
  return match ? Number(match[0]) : 0;
};

router.get('/tables-status', JwtUtil.requireRole('admin', 'receptionist'), async (req, res) => {
  try {
    const now = new Date();
    const reservationHighlightUntil = new Date(now.getTime() + (2 * 60 * 60 * 1000));
    const requestedDate = String(req.query.date || '');
    const date = isValidDateString(requestedDate) ? requestedDate : getVietnamDateString(now);
    const tables = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      name: `Bàn ${String(index + 1).padStart(2, '0')}`,
      status: 'empty',
      guests: 0,
      time: '',
      note: '4 ghế'
    }));

    if (date === getVietnamDateString(now)) {
      const activeOrders = await Order.find({
        paymentStatus: { $ne: 'PAID' },
        status: { $nin: ['CANCELED', 'CANCELLED'] }
      }).select('tableNo items cdate');
      activeOrders.forEach((order) => {
        const table = tables.find(item => item.id === getTableNumber(order.tableNo));
        if (!table) return;
        table.status = 'occupied';
        table.guests += 1;
        table.time = order.cdate || new Date();
      });
    }

    const reservations = await Reservation.find({
      serviceDate: date,
      completed: false,
      reservedAt: { $gte: now }
    }).sort({ reservedAt: 1 });
    reservations.forEach((reservation) => {
      const table = tables.find(item => item.id === getTableNumber(reservation.tableNo));
      if (table && table.status === 'empty' && reservation.reservedAt <= reservationHighlightUntil) {
        table.status = 'reserved';
        table.time = reservation.reservedAt;
      }
    });

    return res.json({ success: true, tables, reservations });
  } catch (err) {
    console.error('Reception table status error:', err);
    return res.status(500).json({ success: false, message: 'Không thể tải trạng thái bàn.' });
  }
});

router.get('/service-requests', JwtUtil.requireRole('admin', 'receptionist'), async (req, res) => {
  const requests = await TableRequest.find({ status: 'PENDING' }).sort({ cdate: 1 });
  return res.json(requests);
});

router.post('/service-requests', JwtUtil.requireRole('customer'), async (req, res) => {
  const tableNo = String(req.body.tableNo || '').trim();
  const content = String(req.body.content || '').trim().slice(0, 300);
  if (!tableNo || getTableNumber(tableNo) < 1 || getTableNumber(tableNo) > 12 || !content) {
    return res.status(400).json({ success: false, message: 'Thông tin yêu cầu phục vụ không hợp lệ.' });
  }
  const request = await TableRequest.create({
    tableNo,
    content,
    customerName: String(req.decoded.name || req.decoded.username || '').trim()
  });
  return res.status(201).json(request);
});

router.put('/service-requests/:id/status', JwtUtil.requireRole('admin', 'receptionist'), async (req, res) => {
  if (req.body.status !== 'RESOLVED') {
    return res.status(400).json({ success: false, message: 'Trạng thái yêu cầu không hợp lệ.' });
  }
  const request = await TableRequest.findByIdAndUpdate(req.params.id, { status: 'RESOLVED' }, { new: true });
  if (!request) return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu phục vụ.' });
  return res.json(request);
});

router.post('/reservations', JwtUtil.requireRole('admin', 'receptionist'), async (req, res) => {
  const tableNumber = getTableNumber(req.body.tableNo);
  const customerName = String(req.body.customerName || '').normalize('NFC').trim().replace(/\s+/g, ' ');
  const rawPhone = String(req.body.customerPhone || '').trim();
  const compactPhone = rawPhone.replace(/[\s()-]/g, '');
  const customerPhone = compactPhone.startsWith('+84') ? `0${compactPhone.slice(3)}` : compactPhone;
  const reservedAt = new Date(req.body.reservedAt);
  const serviceDate = String(req.body.serviceDate || '').trim();
  const guests = Number(req.body.guests);
  const validName = isValidPersonName(customerName);
  const validPhone = /^0\d{9}$/.test(customerPhone);
  const validDate = isValidDateString(serviceDate);
  const reservationDateMatches = validDate && !Number.isNaN(reservedAt.getTime())
    && getVietnamDateString(reservedAt) === serviceDate;
  if (tableNumber < 1 || tableNumber > 12 || !validName || !validPhone ||
      Number.isNaN(reservedAt.getTime()) || reservedAt.getTime() <= Date.now() || !reservationDateMatches ||
      serviceDate < getVietnamDateString() || !Number.isInteger(guests) || guests < 1 || guests > 4) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập tên hợp lệ, số điện thoại 10 chữ số bắt đầu bằng 0, ngày và giờ trong tương lai, cùng số khách từ 1 đến 4.'
    });
  }

  const tableNo = String(tableNumber);
  const existing = await Reservation.findOne({ tableNo, serviceDate, completed: false, reservedAt: { $gte: new Date() } });
  if (existing) return res.status(409).json({ success: false, message: 'Bàn này đã có lịch đặt trong ngày.' });

  const reservation = await Reservation.create({ tableNo, customerName, customerPhone, guests, reservedAt, serviceDate });
  return res.status(201).json(reservation);
});

router.put('/reservations/:id/complete', JwtUtil.requireRole('admin', 'receptionist'), async (req, res) => {
  const reservation = await Reservation.findByIdAndUpdate(req.params.id, { completed: true }, { new: true });
  if (!reservation) return res.status(404).json({ success: false, message: 'Không tìm thấy lịch đặt bàn.' });
  return res.json(reservation);
});

router.get('/tables/:id/bill', JwtUtil.requireRole('admin', 'receptionist'), async (req, res) => {
  const tableNumber = Number(req.params.id);
  if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
    return res.status(400).json({ success: false, message: 'Số bàn không hợp lệ.' });
  }
  const openOrders = await Order.find({
    paymentStatus: { $ne: 'PAID' },
    status: { $nin: ['CANCELED', 'CANCELLED'] }
  }).populate('items.product').sort({ cdate: 1 });
  const orders = openOrders.filter(order => getTableNumber(order.tableNo) === tableNumber);
  return res.json({ orders });
});

router.put('/tables/:id/checkout', JwtUtil.requireRole('admin', 'receptionist'), async (req, res) => {
  const tableNumber = Number(req.params.id);
  if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
    return res.status(400).json({ success: false, message: 'Số bàn không hợp lệ.' });
  }
  const paymentMethod = String(req.body.paymentMethod || '').trim();
  if (!['CASH', 'BANK_TRANSFER', 'MOMO_QR'].includes(paymentMethod)) {
    return res.status(400).json({ success: false, message: 'Vui lòng chọn phương thức thanh toán.' });
  }
  const openOrders = await Order.find({ paymentStatus: { $ne: 'PAID' }, status: { $nin: ['CANCELED', 'CANCELLED'] } }).select('_id tableNo');
  const orderIds = openOrders.filter(order => getTableNumber(order.tableNo) === tableNumber).map(order => order._id);
  if (orderIds.length === 0) return res.status(409).json({ success: false, message: 'Bàn này không có hóa đơn cần thanh toán.' });
  const result = await Order.updateMany({
    _id: { $in: orderIds },
    paymentStatus: { $ne: 'PAID' },
    status: { $nin: ['CANCELED', 'CANCELLED'] }
  }, { paymentStatus: 'PAID', paymentMethod, paidAt: new Date() });
  if (!result.modifiedCount) return res.status(409).json({ success: false, message: 'Bàn này không có hóa đơn cần thanh toán.' });
  return res.json({ success: true, paidOrders: result.modifiedCount });
});
module.exports = router;
