process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-unit-tests-123456';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');

const app = require('../server');
const User = require('../models/User');
const auth = require('../middleware/auth');
const requireAdmin = require('../middleware/adminAuth');
const { createRateLimiter } = require('../middleware/rateLimit');
const {
  isValidEmail,
  isValidOtp,
  isValidPassword,
  isValidPercentile,
  isValidMobile,
  escapeRegex,
  sanitizeUser
} = require('../utils/validators');

let server;
let baseUrl;

function makeMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader(k, v) { headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; }
  };
}

async function request(path, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, data };
}

before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('Validators & Sanitization', () => {
  it('validates email addresses correctly', () => {
    assert.equal(isValidEmail('student@example.com'), true);
    assert.equal(isValidEmail('not-an-email'), false);
    assert.equal(isValidEmail(''), false);
    assert.equal(isValidEmail(null), false);
  });

  it('validates 6-digit numeric OTPs', () => {
    assert.equal(isValidOtp('123456'), true);
    assert.equal(isValidOtp('12345'), false);
    assert.equal(isValidOtp('12ab56'), false);
    assert.equal(isValidOtp(123456), false);
  });

  it('validates password bounds', () => {
    assert.equal(isValidPassword('secret1'), true);
    assert.equal(isValidPassword('12345'), false);
    assert.equal(isValidPassword('a'.repeat(129)), false);
  });

  it('validates percentiles in [0, 100]', () => {
    assert.equal(isValidPercentile(0), true);
    assert.equal(isValidPercentile(99.5), true);
    assert.equal(isValidPercentile(100), true);
    assert.equal(isValidPercentile(-0.1), false);
    assert.equal(isValidPercentile(100.1), false);
    assert.equal(isValidPercentile('abc'), false);
    assert.equal(isValidPercentile(''), false);
  });

  it('validates 10-digit mobile numbers', () => {
    assert.equal(isValidMobile('9876543210'), true);
    assert.equal(isValidMobile('98765'), false);
    assert.equal(isValidMobile('abcdefghij'), false);
  });

  it('escapes regex metacharacters to prevent ReDoS/injection', () => {
    const escaped = escapeRegex('OPEN.*+?^${}()|[]\\');
    assert.doesNotThrow(() => new RegExp(escaped));
    assert.equal(new RegExp(escaped).test('OPEN.*+?^${}()|[]\\'), true);
    assert.equal(new RegExp(escaped).test('OPENanything'), false);
  });

  it('sanitizeUser strips sensitive fields', () => {
    const sanitized = sanitizeUser({
      _id: 'abc123',
      name: 'Test Student',
      email: 'test@example.com',
      password: 'hashed-password',
      otpCode: '123456',
      otpExpires: new Date(),
      role: 'student'
    });
    assert.equal('password' in sanitized, false);
    assert.equal('otpCode' in sanitized, false);
    assert.equal('otpExpires' in sanitized, false);
    assert.equal(sanitized.role, 'student');
  });
});

describe('User Model Defaults & Role Enum', () => {
  it('defaults role to student', () => {
    const u = new User({ name: 'Alice', email: 'alice@example.com', password: 'hashedPassword123' });
    assert.equal(u.role, 'student');
  });

  it('rejects invalid roles via schema validation', async () => {
    const u = new User({
      name: 'Mallory',
      email: 'mallory@example.com',
      password: 'hashedPassword123',
      role: 'superadmin'
    });
    await assert.rejects(() => u.validate());
  });
});

describe('Auth & Admin Middleware', () => {
  it('rejects missing or malformed Authorization header', () => {
    const res1 = makeMockRes();
    let called = false;
    auth({ header: () => undefined }, res1, () => { called = true; });
    assert.equal(called, false);
    assert.equal(res1.statusCode, 401);

    const res2 = makeMockRes();
    auth({ header: () => 'Token abc' }, res2, () => { called = true; });
    assert.equal(called, false);
    assert.equal(res2.statusCode, 401);
  });

  it('accepts valid HS256 JWT and rejects expired JWT', () => {
    const valid = jwt.sign({ id: 'u1', role: 'student' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    const req = { header: () => `Bearer ${valid}` };
    const res = makeMockRes();
    let called = false;
    auth(req, res, () => { called = true; });
    assert.equal(called, true);
    assert.equal(req.user.id, 'u1');

    const expired = jwt.sign({ id: 'u1' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '-10s' });
    const resExp = makeMockRes();
    let expCalled = false;
    auth({ header: () => `Bearer ${expired}` }, resExp, () => { expCalled = true; });
    assert.equal(expCalled, false);
    assert.equal(resExp.statusCode, 401);
  });

  it('requireAdmin blocks students and allows admins based on DB lookup', async () => {
    const originalFindById = User.findById;
    try {
      // Student role -> 403
      User.findById = () => ({ select: async () => ({ _id: 's1', role: 'student', email: 's@test.com' }) });
      const resStudent = makeMockRes();
      let nextStudent = false;
      await requireAdmin({ user: { id: 's1' } }, resStudent, () => { nextStudent = true; });
      assert.equal(nextStudent, false);
      assert.equal(resStudent.statusCode, 403);

      // Missing user -> 401
      User.findById = () => ({ select: async () => null });
      const resMissing = makeMockRes();
      let nextMissing = false;
      await requireAdmin({ user: { id: 'missing' } }, resMissing, () => { nextMissing = true; });
      assert.equal(nextMissing, false);
      assert.equal(resMissing.statusCode, 401);

      // Admin role -> allowed
      User.findById = () => ({ select: async () => ({ _id: 'a1', role: 'admin', email: 'a@test.com' }) });
      const resAdmin = makeMockRes();
      let nextAdmin = false;
      await requireAdmin({ user: { id: 'a1' } }, resAdmin, () => { nextAdmin = true; });
      assert.equal(nextAdmin, true);
      assert.equal(resAdmin.statusCode, 200);
    } finally {
      User.findById = originalFindById;
    }
  });
});

describe('Rate Limiter Middleware', () => {
  it('blocks requests exceeding the configured threshold with 429', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2, message: 'Rate limited' });
    const req = { ip: '127.0.0.99' };

    const r1 = makeMockRes();
    let c1 = false;
    limiter(req, r1, () => { c1 = true; });
    assert.equal(c1, true);

    const r2 = makeMockRes();
    let c2 = false;
    limiter(req, r2, () => { c2 = true; });
    assert.equal(c2, true);

    const r3 = makeMockRes();
    let c3 = false;
    limiter(req, r3, () => { c3 = true; });
    assert.equal(c3, false);
    assert.equal(r3.statusCode, 429);
    assert.ok(Number(r3.headers['Retry-After']) >= 1);
  });
});

describe('HTTP API Security & Validation', () => {
  it('GET /api/health returns 200 ok with security headers', async () => {
    const res = await request('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
  });

  it('POST /api/auth/register rejects invalid payloads', async () => {
    const res1 = await request('/api/auth/register', { method: 'POST', body: {} });
    assert.equal(res1.status, 400);

    const res2 = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob', email: 'bad-email', password: 'password123' }
    });
    assert.equal(res2.status, 400);

    const res3 = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob', email: 'bob@example.com', password: '123' }
    });
    assert.equal(res3.status, 400);
  });

  it('POST /api/auth/verify-otp rejects malformed OTP', async () => {
    const res = await request('/api/auth/verify-otp', {
      method: 'POST',
      body: { email: 'bob@example.com', otp: 'abcdef' }
    });
    assert.equal(res.status, 400);
  });

  it('POST /api/auth/login rejects missing credentials', async () => {
    const res = await request('/api/auth/login', { method: 'POST', body: { email: 'bob@example.com' } });
    assert.equal(res.status, 400);
  });

  it('PUT /api/auth/onboard-profile requires authentication', async () => {
    const res = await request('/api/auth/onboard-profile', {
      method: 'PUT',
      body: { email: 'victim@example.com', district: 'Pune', percentile: 99, category: 'GOPENS' }
    });
    assert.equal(res.status, 401);
  });

  it('POST /api/preferences/sync requires auth and validates choices array', async () => {
    const unauth = await request('/api/preferences/sync', { method: 'POST', body: { choices: [] } });
    assert.equal(unauth.status, 401);

    const token = jwt.sign({ id: 'u1', role: 'student' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    const badBody = await request('/api/preferences/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { choices: 'not-an-array' }
    });
    assert.equal(badBody.status, 400);
  });

  it('POST /api/predict rejects invalid percentiles', async () => {
    const res = await request('/api/predict', {
      method: 'POST',
      body: { percentile: 150, category: 'GOPENS' }
    });
    assert.equal(res.status, 400);
  });

  it('POST /api/admin/colleges/add rejects unauthenticated and student users', async () => {
    const unauth = await request('/api/admin/colleges/add', {
      method: 'POST',
      body: { collegeCode: '06271', collegeName: 'PICT', branchName: 'CS', city: 'Pune' }
    });
    assert.equal(unauth.status, 401);

    const originalFindById = User.findById;
    try {
      User.findById = () => ({ select: async () => ({ _id: 's1', role: 'student' }) });
      const studentToken = jwt.sign({ id: 's1', role: 'admin' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
      // Even if a forged/stale JWT claimed admin, DB check blocks it with 403!
      const forbidden = await request('/api/admin/colleges/add', {
        method: 'POST',
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { collegeCode: '06271', collegeName: 'PICT', branchName: 'CS', city: 'Pune' }
      });
      assert.equal(forbidden.status, 403);
    } finally {
      User.findById = originalFindById;
    }
  });

  it('returns 404 JSON for unknown /api routes', async () => {
    const res = await request('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
  });

  it('legacy JWT without role claim works with auth middleware and is denied by requireAdmin when DB user has no role', async () => {
    const legacyToken = jwt.sign({ id: 'legacy-u1' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    const req = { header: () => `Bearer ${legacyToken}` };
    const resAuth = makeMockRes();
    let passedAuth = false;
    auth(req, resAuth, () => { passedAuth = true; });
    assert.equal(passedAuth, true);
    assert.equal(req.user.id, 'legacy-u1');

    const originalFindById = User.findById;
    try {
      // Simulate a legacy DB document that has no `role` property at all
      User.findById = () => ({ select: async () => ({ _id: 'legacy-u1', email: 'old@test.com' }) });
      const resAdmin = makeMockRes();
      let passedAdmin = false;
      await requireAdmin(req, resAdmin, () => { passedAdmin = true; });
      assert.equal(passedAdmin, false);
      assert.equal(resAdmin.statusCode, 403);
    } finally {
      User.findById = originalFindById;
    }
  });

  it('rejects NoSQL operator objects in auth endpoints', async () => {
    const resLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: { $ne: null }, password: { $ne: null } }
    });
    assert.equal(resLogin.status, 400);

    const resReg = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Attacker', email: { $gt: '' }, password: 'password123' }
    });
    assert.equal(resReg.status, 400);
  });

  it('POST /api/predict/simulate-mock rejects oversized preferences arrays', async () => {
    const prefs = Array.from({ length: 301 }, (_, i) => ({ collegeCode: String(1000 + i) }));
    const res = await request('/api/predict/simulate-mock', {
      method: 'POST',
      body: { percentile: 90, category: 'GOPENS', preferences: prefs }
    });
    assert.equal(res.status, 400);
  });

  it('POST /api/preferences/sync rejects non-string choice fields', async () => {
    const token = jwt.sign({ id: 'u1', role: 'student' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    const res = await request('/api/preferences/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        choices: [{ collegeCode: { $ne: '1' }, collegeName: 'Test', branchCode: 'B1', branchName: 'CS' }]
      }
    });
    assert.equal(res.status, 400);
  });

  it('POST /api/admin/colleges/add rejects invalid collegeCode objects and out-of-range rounds', async () => {
    const originalFindById = User.findById;
    try {
      User.findById = () => ({ select: async () => ({ _id: 'a1', role: 'admin', email: 'a@test.com' }) });
      const adminToken = jwt.sign({ id: 'a1', role: 'admin' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });

      const badCode = await request('/api/admin/colleges/add', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { collegeCode: { $ne: 1 }, collegeName: 'PICT', branchName: 'CS', city: 'Pune' }
      });
      assert.equal(badCode.status, 400);

      const badRound = await request('/api/admin/colleges/add', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          collegeCode: '06271',
          collegeName: 'PICT',
          branchName: 'CS',
          city: 'Pune',
          rounds: [{ round: 5, percentile: 99 }]
        }
      });
      assert.equal(badRound.status, 400);

      const badPerc = await request('/api/admin/colleges/add', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          collegeCode: '06271',
          collegeName: 'PICT',
          branchName: 'CS',
          city: 'Pune',
          rounds: [{ round: 1, percentile: 120 }]
        }
      });
      assert.equal(badPerc.status, 400);
    } finally {
      User.findById = originalFindById;
    }
  });

  it('rate limiter enforces maxKeys cap to bound memory usage', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 5, maxKeys: 3 });
    for (let i = 0; i < 10; i++) {
      const res = makeMockRes();
      let passed = false;
      limiter({ ip: `10.0.0.${i}` }, res, () => { passed = true; });
      assert.equal(passed, true);
    }
  });
});
