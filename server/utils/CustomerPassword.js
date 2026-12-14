const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const hashOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const registeredCustomerFilter = { password: { $exists: true, $nin: [null, ''] } };

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64, hashOptions);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function matchesPassword(password, customer) {
  // Older customer accounts used a plain password and have no hash flag.
  if (!customer.passwordHashed) return customer.password === password;
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(customer.password)) return false;

  const [salt, key] = customer.password.split(':');
  const actual = await deriveKey(password, Buffer.from(salt, 'hex'), 64, hashOptions);
  return timingSafeEqual(actual, Buffer.from(key, 'hex'));
}

module.exports = { hashPassword, matchesPassword, registeredCustomerFilter };
