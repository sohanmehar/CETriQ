/**
 * MOCKED-SESSION TRANSACTION TESTS for POST /api/admin/colleges/add.
 *
 * The offline test sandbox has no live MongoDB replica set, so `mongoose.startSession()`
 * and `mongoose.connection.db.collection()` are mocked to verify:
 *   1. Successful atomic transaction with session passed to every DB operation.
 *   2. Failure during the second write (branches.updateOne) aborts transaction & returns 500.
 *   3. Failure during the third write (cutoffs.bulkWrite) aborts transaction & returns 500.
 *   4. session.endSession() is always called in finally after both success and failure.
 *   5. Duplicate college/branch handling reuses existing branchCode inside the same session.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-tx-tests-123456';

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const app = require('../server');
const User = require('../models/User');

let server;
let baseUrl;
let adminToken;
let origStartSession;
let origFindById;
let origDbDescriptor;

function createMockSession() {
  const state = {
    started: false,
    committed: false,
    aborted: false,
    ended: false
  };
  const session = {
    state,
    async withTransaction(fn) {
      state.started = true;
      try {
        await fn();
        state.committed = true;
      } catch (err) {
        state.aborted = true;
        throw err;
      }
    },
    async endSession() {
      state.ended = true;
    }
  };
  return session;
}

function createMockDb({ existingBranch = null, failOn = null } = {}) {
  const calls = [];
  const collections = {
    branches: {
      async findOne(filter, options) {
        calls.push({ op: 'branches.findOne', filter, options });
        return existingBranch;
      },
      async updateOne(filter, update, options) {
        calls.push({ op: 'branches.updateOne', filter, update, options });
        if (failOn === 'branches.updateOne') {
          throw new Error('Simulated branch write failure');
        }
        return { acknowledged: true, upsertedCount: 1 };
      }
    },
    colleges: {
      async updateOne(filter, update, options) {
        calls.push({ op: 'colleges.updateOne', filter, update, options });
        if (failOn === 'colleges.updateOne') {
          throw new Error('Simulated college write failure');
        }
        return { acknowledged: true, upsertedCount: 1 };
      }
    },
    cutoffs: {
      async bulkWrite(ops, options) {
        calls.push({ op: 'cutoffs.bulkWrite', ops, options });
        if (failOn === 'cutoffs.bulkWrite') {
          throw new Error('Simulated cutoffs bulkWrite failure');
        }
        return { acknowledged: true, upsertedCount: ops.length };
      }
    }
  };

  return {
    calls,
    db: {
      collection(name) {
        assert.ok(collections[name], `Unexpected collection: ${name}`);
        return collections[name];
      }
    }
  };
}

function setMockConnectionDb(mockDb) {
  Object.defineProperty(mongoose.connection, 'db', {
    configurable: true,
    get: () => mockDb
  });
}

async function postCollege(body) {
  const res = await fetch(`${baseUrl}/api/admin/colleges/add`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

before(async () => {
  adminToken = jwt.sign({ id: 'admin-tx-1', role: 'admin' }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h'
  });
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

beforeEach(() => {
  origStartSession = mongoose.startSession;
  origFindById = User.findById;
  origDbDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'db');

  User.findById = () => ({
    select: async () => ({ _id: 'admin-tx-1', role: 'admin', email: 'admin@test.com' })
  });
});

afterEach(() => {
  mongoose.startSession = origStartSession;
  User.findById = origFindById;
  if (origDbDescriptor) {
    Object.defineProperty(mongoose.connection, 'db', origDbDescriptor);
  } else {
    delete mongoose.connection.db;
  }
});

const validPayload = {
  collegeCode: '6271',
  collegeName: "SCTR's Pune Institute of Computer Technology",
  branchName: 'Computer Engineering',
  city: 'Pune',
  status: 'Unaided - Autonomous',
  tierLabel: 'Elite',
  rounds: [
    { round: 1, percentile: 99.65 },
    { round: 2, percentile: 99.51 }
  ]
};

describe('POST /api/admin/colleges/add Transaction Integrity (mocked MongoDB session)', () => {
  it('commits atomically and passes session to every DB operation', async () => {
    const session = createMockSession();
    const { db, calls } = createMockDb();
    mongoose.startSession = async () => session;
    setMockConnectionDb(db);

    const res = await postCollege(validPayload);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.collegeCode, '06271');
    assert.equal(res.data.data.roundsSaved, 2);

    assert.equal(session.state.started, true);
    assert.equal(session.state.committed, true);
    assert.equal(session.state.aborted, false);
    assert.equal(session.state.ended, true);

    assert.deepEqual(
      calls.map((c) => c.op),
      ['branches.findOne', 'colleges.updateOne', 'branches.updateOne', 'cutoffs.bulkWrite']
    );
    for (const call of calls) {
      assert.equal(call.options?.session, session, `${call.op} must receive active session`);
    }
  });

  it('aborts transaction, returns 500, and ends session when second write (branches.updateOne) fails', async () => {
    const session = createMockSession();
    const { db, calls } = createMockDb({ failOn: 'branches.updateOne' });
    mongoose.startSession = async () => session;
    setMockConnectionDb(db);

    const res = await postCollege(validPayload);
    assert.equal(res.status, 500);
    assert.equal(res.data.success, false);

    assert.equal(session.state.started, true);
    assert.equal(session.state.committed, false);
    assert.equal(session.state.aborted, true);
    assert.equal(session.state.ended, true);

    assert.deepEqual(
      calls.map((c) => c.op),
      ['branches.findOne', 'colleges.updateOne', 'branches.updateOne']
    );
  });

  it('aborts transaction, returns 500, and ends session when third write (cutoffs.bulkWrite) fails', async () => {
    const session = createMockSession();
    const { db, calls } = createMockDb({ failOn: 'cutoffs.bulkWrite' });
    mongoose.startSession = async () => session;
    setMockConnectionDb(db);

    const res = await postCollege(validPayload);
    assert.equal(res.status, 500);
    assert.equal(res.data.success, false);

    assert.equal(session.state.started, true);
    assert.equal(session.state.committed, false);
    assert.equal(session.state.aborted, true);
    assert.equal(session.state.ended, true);

    assert.deepEqual(
      calls.map((c) => c.op),
      ['branches.findOne', 'colleges.updateOne', 'branches.updateOne', 'cutoffs.bulkWrite']
    );
  });

  it('reuses existing branchCode for duplicate college/branch inside the same transaction', async () => {
    const session = createMockSession();
    const { db, calls } = createMockDb({
      existingBranch: { collegeCode: '06271', branchCode: '0627124510', branchName: 'Computer Engineering' }
    });
    mongoose.startSession = async () => session;
    setMockConnectionDb(db);

    const res = await postCollege(validPayload);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.branchCode, '0627124510');

    assert.equal(session.state.committed, true);
    assert.equal(session.state.ended, true);

    const branchUpdate = calls.find((c) => c.op === 'branches.updateOne');
    assert.equal(branchUpdate.filter.branchCode, '0627124510');
    assert.equal(branchUpdate.options.upsert, true);
    assert.equal(branchUpdate.options.session, session);

    const cutoffWrite = calls.find((c) => c.op === 'cutoffs.bulkWrite');
    for (const op of cutoffWrite.ops) {
      assert.equal(op.updateOne.filter.branchCode, '0627124510');
    }
  });
});
