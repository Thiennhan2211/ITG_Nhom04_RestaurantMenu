const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const nodemailer = require('nodemailer');
const { Admin, Customer } = require('../models/Models');
const { matchesPassword } = require('../utils/CustomerPassword');
const { requestReset, completeReset } = require('./customerPassword');
const adminRouter = require('./admin');

const customerId = '507f1f77bcf86cd799439011';

function createResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function handlerFor(path, method) {
  return adminRouter.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack;
}

test('a recovery request sends the token to the registered address and stores only its digest', async t => {
  const settings = {
    SMTP_URL: 'smtp://mailer:password@localhost:587',
    PASSWORD_RESET_FROM: 'menu@example.test',
    PASSWORD_RESET_BASE_URL: 'https://menu.example.test'
  };
  const originals = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const messages = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async message => { messages.push(message); }
  }));
  let savedReset;
  t.mock.method(Customer, 'findOneAndUpdate', (query, update) => {
    assert.equal(query.active.$ne, 0);
    assert.ok(query.$and[1].$or[1]['passwordReset.requestedAt'].$lte instanceof Date);
    savedReset = update[0].$set.passwordReset;
    const email = 'registered@example.test';
    return { select: () => ({ lean: async () => query.email.test(email) ? { email } : null }) };
  });

  const accepted = createResponse();
  await requestReset({ body: { login: 'customer', email: 'Registered@Example.test' } }, accepted);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to.address, 'registered@example.test');
  const link = new URL(messages[0].text.match(/https:\/\/\S+/)[0]);
  const token = new URLSearchParams(link.hash.slice(1)).get('token');
  assert.equal(link.pathname, '/admin/reset-password');
  assert.equal(savedReset.tokenHash, createHash('sha256').update(token).digest('hex'));
  assert.equal(savedReset.expiresAt - savedReset.requestedAt, 15 * 60 * 1000);
  assert.ok(!JSON.stringify(accepted.body).includes(token));

  const unknown = createResponse();
  await requestReset({ body: { login: 'customer', email: 'different@example.test' } }, unknown);
  assert.deepEqual(unknown.body, accepted.body);
  assert.equal(messages.length, 1);
});

test('a valid reset link changes the credential once and bumps the session version', async t => {
  const token = 'a'.repeat(64);
  const oldPassword = 'legacy-password';
  const newPassword = 'replacement-password';
  assert.equal(await matchesPassword(oldPassword, { password: oldPassword }), true);

  let credential;
  let resetAvailable = true;
  t.mock.method(Customer, 'exists', async query => {
    assert.equal(query['passwordReset.tokenHash'], createHash('sha256').update(token).digest('hex'));
    assert.deepEqual(query.$expr.$and[0], { $gt: ['$passwordReset.expiresAt', '$$NOW'] });
    return resetAvailable ? { _id: customerId } : null;
  });
  t.mock.method(Customer, 'updateOne', async (query, update) => {
    assert.equal(query._id, customerId);
    assert.ok(query['passwordReset.tokenHash']);
    assert.equal(update[1].$unset, 'passwordReset');
    assert.deepEqual(update[0].$set.authVersion, { $add: [{ $ifNull: ['$authVersion', 0] }, 1] });
    credential = { password: update[0].$set.password.$literal, passwordHashed: update[0].$set.passwordHashed };
    resetAvailable = false;
    return { modifiedCount: 1 };
  });

  const request = { body: { token, password: newPassword } };
  const response = createResponse();
  await completeReset(request, response);
  assert.equal(response.body.success, true);
  assert.notEqual(credential.password, newPassword);
  assert.equal(await matchesPassword(newPassword, credential), true);
  assert.equal(await matchesPassword(oldPassword, credential), false);

  const replay = createResponse();
  await completeReset(request, replay);
  assert.equal(replay.statusCode, 400);

  t.mock.method(Admin, 'findOne', async () => null);
  t.mock.method(Customer, 'find', () => ({ select: async () => [{
    _id: customerId, username: 'customer', role: 'customer', authVersion: 1, ...credential
  }] }));
  const login = handlerFor('/login', 'post')[0].handle;
  const signedIn = createResponse();
  await login({ body: { username: 'customer', password: newPassword } }, signedIn);
  assert.equal(signedIn.body.role, 'customer');
  assert.ok(signedIn.body.token);
  assert.equal(signedIn.body.password, undefined);
});

test('only admins can reset a customer password from account management', async t => {
  const [roleCheck, handler] = handlerFor('/accounts/customer/:id/password', 'put').map(layer => layer.handle);
  const forbidden = createResponse();
  roleCheck({ decoded: { role: 'customer' } }, forbidden, () => assert.fail('Customer reached the admin reset'));
  assert.equal(forbidden.statusCode, 403);

  t.mock.method(Customer, 'updateOne', async (query, update) => {
    assert.equal(query._id, customerId);
    assert.ok(query.role.$in[0].test('CUSTOMER'));
    assert.ok(!query.role.$in[0].test('admin'));
    assert.equal(update[1].$unset, 'passwordReset');
    return { modifiedCount: 1 };
  });
  const request = { decoded: { role: 'admin' }, params: { id: customerId }, body: { password: 'new-password' } };
  const updated = createResponse();
  await roleCheck(request, updated, () => handler(request, updated));
  assert.equal(updated.body.success, true);
  assert.equal(updated.body.password, undefined);
});
