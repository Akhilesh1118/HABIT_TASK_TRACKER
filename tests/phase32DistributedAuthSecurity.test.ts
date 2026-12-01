import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  RevokedTokenModel,
  AuthRateLimitModel,
} from '../server/models/AuthSecurity.ts';
import {
  AuthSecurityUnavailableError,
  MongoAuthSecurityBackend,
  hashRateLimitKey,
  normalizeEmailKey,
  normalizeIpKey,
  type MongoAuthSecurityModels,
} from '../server/services/authSecurityStore.ts';
import { AuthService, authService } from '../server/services/authService.ts';
import { dbService } from '../server/services/dbService.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { securityHeadersMiddleware } from '../server/middleware/securityHeaders.ts';
import { csrfProtectionMiddleware } from '../server/middleware/csrfProtection.ts';

/**
 * Shared atomic MongoDB-semantics collection simulator used to test the REAL
 * `MongoAuthSecurityBackend` code path across TWO completely independent `AuthService`
 * instances (`instanceA` and `instanceB`) with zero shared process memory.
 *
 * Supports:
 * - Atomic `updateOne`, `exists`, `findOne`, `findOneAndUpdate` ($inc, $set, $setOnInsert, upsert),
 *   `findOneAndDelete`, `deleteOne`, `deleteMany`
 * - Unique-key enforcement (E11000)
 * - Controllable virtual clock (`clockNow`) WITHOUT automatic TTL deletion so expired-TTL-lag
 *   behavior is explicitly tested
 * - Explicit `runTtlSweep()` to test TTL cleanup
 * - Fault injection (`disconnected`, `forceError`, `hangForever` for timeout tests)
 */
class SharedAtomicMongoHarness {
  public revokedTokens = new Map<string, any>();
  public rateLimits = new Map<string, any>();

  public connected = true;
  public forceError: Error | null = null;
  public hangForever = false;
  public clockMs = Date.now();
  public simulateDuplicateKeyOnce = false;

  public now = () => new Date(this.clockMs);

  public advanceMs(ms: number) {
    this.clockMs += ms;
  }

  public runTtlSweep() {
    const nowMs = this.clockMs;
    for (const [k, doc] of this.revokedTokens.entries()) {
      if (new Date(doc.expiresAt).getTime() <= nowMs) this.revokedTokens.delete(k);
    }
    for (const [k, doc] of this.rateLimits.entries()) {
      if (new Date(doc.expiresAt).getTime() <= nowMs) this.rateLimits.delete(k);
    }
  }

  private async maybeFault(): Promise<void> {
    if (this.hangForever) {
      await new Promise(() => {}); // Never resolves -> exercises timeout fail-closed guard
    }
    if (this.forceError) {
      throw this.forceError;
    }
  }

  private matchesCondition(val: any, cond: any): boolean {
    if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
      if (cond instanceof Date && val instanceof Date) {
        return val.getTime() === cond.getTime();
      }
      return val === cond;
    }
    for (const [op, expected] of Object.entries(cond)) {
      const valTime = val instanceof Date ? val.getTime() : val;
      const expTime = expected instanceof Date ? expected.getTime() : expected;
      if (op === '$gt' && !(valTime > expTime)) return false;
      if (op === '$gte' && !(valTime >= expTime)) return false;
      if (op === '$lt' && !(valTime < expTime)) return false;
      if (op === '$lte' && !(valTime <= expTime)) return false;
      if (op === '$ne' && !(valTime !== expTime)) return false;
      if (op === '$in' && !(Array.isArray(expected) && expected.includes(val))) return false;
    }
    return true;
  }

  private matchesFilter(doc: any, filter: Record<string, any>): boolean {
    for (const [field, cond] of Object.entries(filter)) {
      if (field === '$or' && Array.isArray(cond)) {
        if (!cond.some((sub) => this.matchesFilter(doc, sub))) return false;
      } else {
        if (!this.matchesCondition(doc[field], cond)) return false;
      }
    }
    return true;
  }

  private cloneDoc(doc: any) {
    if (!doc) return null;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(doc)) {
      out[k] = v instanceof Date ? new Date(v.getTime()) : v;
    }
    return out;
  }

  private wrapLean<T>(promise: Promise<T>) {
    const p = promise as any;
    p.lean = () => promise;
    return p;
  }

  public createBackend(operationTimeoutMs = 300): MongoAuthSecurityBackend {
    const self = this;

    const revokedTokenModel: MongoAuthSecurityModels['revokedTokenModel'] = {
      updateOne: (async (filter: any, update: any, opts?: any) => {
        await self.maybeFault();
        const jti = filter.jti;
        const existing = self.revokedTokens.get(jti);
        if (existing) return { acknowledged: true, matchedCount: 1, modifiedCount: 0 } as any;
        if (opts?.upsert) {
          if (self.simulateDuplicateKeyOnce) {
            self.simulateDuplicateKeyOnce = false;
            const dup: any = new Error('E11000 duplicate key error');
            dup.code = 11000;
            throw dup;
          }
          const doc = { ...(update.$setOnInsert || {}), ...(update.$set || {}) };
          self.revokedTokens.set(jti, self.cloneDoc(doc));
        }
        return { acknowledged: true, matchedCount: 0, upsertedCount: 1 } as any;
      }) as any,
      exists: (async (filter: any) => {
        await self.maybeFault();
        const doc = self.revokedTokens.get(filter.jti);
        if (doc && self.matchesFilter(doc, filter)) {
          return { _id: doc.jti };
        }
        return null;
      }) as any,
      deleteMany: (async (filter: any) => {
        await self.maybeFault();
        let deletedCount = 0;
        for (const [k, doc] of self.revokedTokens.entries()) {
          if (self.matchesFilter(doc, filter)) {
            self.revokedTokens.delete(k);
            deletedCount += 1;
          }
        }
        return { acknowledged: true, deletedCount } as any;
      }) as any,
    };

    const rateLimitModel: MongoAuthSecurityModels['rateLimitModel'] = {
      deleteOne: (async (filter: any) => {
        await self.maybeFault();
        const doc = self.rateLimits.get(filter.keyHash);
        if (doc && self.matchesFilter(doc, filter)) {
          self.rateLimits.delete(filter.keyHash);
          return { acknowledged: true, deletedCount: 1 } as any;
        }
        return { acknowledged: true, deletedCount: 0 } as any;
      }) as any,
      findOneAndUpdate: ((filter: any, update: any, opts?: any) => {
        return self.wrapLean(
          (async () => {
            await self.maybeFault();
            const keyHash = filter.keyHash;
            let doc = self.rateLimits.get(keyHash);
            const matched = doc && self.matchesFilter(doc, filter);

            if (!matched) {
              if (!opts?.upsert) return null;
              if (doc) {
                // Unique index collision (e.g., expired doc not yet cleared or race)
                const dup: any = new Error('E11000 duplicate key error');
                dup.code = 11000;
                throw dup;
              }
              if (self.simulateDuplicateKeyOnce) {
                self.simulateDuplicateKeyOnce = false;
                const dup: any = new Error('E11000 duplicate key error');
                dup.code = 11000;
                throw dup;
              }
              doc = Array.isArray(update)
                ? { keyHash }
                : self.cloneDoc({ ...(update.$setOnInsert || {}), count: 0 });
              self.rateLimits.set(keyHash, doc);
            }

            if (Array.isArray(update)) {
              const evalExpr = (expr: any, curDoc: Record<string, any>): any => {
                if (expr === null || expr === undefined) return expr;
                if (expr instanceof Date) return new Date(expr.getTime());
                if (typeof expr === 'string') {
                  if (expr.startsWith('$')) {
                    const v = curDoc[expr.slice(1)];
                    return v === undefined ? null : v;
                  }
                  return expr;
                }
                if (typeof expr !== 'object' || Array.isArray(expr)) return expr;
                const keys = Object.keys(expr);
                if (keys.length !== 1) return expr;
                const op = keys[0];
                const arg = expr[op];
                const toComparable = (v: any) => (v instanceof Date ? v.getTime() : v);
                if (op === '$literal') return arg;
                if (op === '$ifNull') {
                  const [first, fallback] = arg;
                  const resolved = evalExpr(first, curDoc);
                  return resolved !== null && resolved !== undefined
                    ? resolved
                    : evalExpr(fallback, curDoc);
                }
                if (op === '$cond') {
                  const cond = evalExpr(arg.if, curDoc);
                  return cond ? evalExpr(arg.then, curDoc) : evalExpr(arg.else, curDoc);
                }
                if (op === '$and') return arg.every((sub: any) => Boolean(evalExpr(sub, curDoc)));
                if (op === '$or') return arg.some((sub: any) => Boolean(evalExpr(sub, curDoc)));
                if (op === '$gt') {
                  const [a, b] = arg.map((x: any) => evalExpr(x, curDoc));
                  return a !== null && b !== null && toComparable(a) > toComparable(b);
                }
                if (op === '$lte') {
                  const [a, b] = arg.map((x: any) => evalExpr(x, curDoc));
                  return a !== null && b !== null && toComparable(a) <= toComparable(b);
                }
                if (op === '$eq') {
                  const [a, b] = arg.map((x: any) => evalExpr(x, curDoc));
                  return toComparable(a) === toComparable(b);
                }
                if (op === '$add') {
                  return arg.reduce((sum: number, x: any) => sum + Number(evalExpr(x, curDoc) || 0), 0);
                }
                if (op === '$max') {
                  const vals = arg.map((x: any) => evalExpr(x, curDoc));
                  return vals.reduce((best: any, cur: any) =>
                    best === null || toComparable(cur) > toComparable(best) ? cur : best
                  , null);
                }
                return expr;
              };

              for (const stage of update) {
                if (stage.$set) {
                  const snapshot = self.cloneDoc(doc);
                  for (const [field, expr] of Object.entries(stage.$set)) {
                    const val = evalExpr(expr, snapshot);
                    doc[field] = val instanceof Date ? new Date(val.getTime()) : val;
                  }
                }
              }
              return self.cloneDoc(doc);
            }

            if (update.$inc) {
              for (const [field, delta] of Object.entries(update.$inc)) {
                doc[field] = (Number(doc[field]) || 0) + Number(delta);
              }
            }
            if (update.$set) {
              for (const [field, val] of Object.entries(update.$set)) {
                doc[field] = val instanceof Date ? new Date(val.getTime()) : val;
              }
            }
            return self.cloneDoc(doc);
          })()
        );
      }) as any,
      updateOne: (async (filter: any, update: any) => {
        await self.maybeFault();
        const doc = self.rateLimits.get(filter.keyHash);
        if (doc && self.matchesFilter(doc, filter)) {
          if (update.$set) {
            for (const [field, val] of Object.entries(update.$set)) {
              doc[field] = val instanceof Date ? new Date(val.getTime()) : val;
            }
          }
          return { acknowledged: true, matchedCount: 1, modifiedCount: 1 } as any;
        }
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0 } as any;
      }) as any,
    };

    return new MongoAuthSecurityBackend({
      revokedTokenModel,
      rateLimitModel,
      ensureConnected: async () => {
        if (self.hangForever) {
          await new Promise(() => {});
        }
        return self.connected;
      },
      now: self.now,
      operationTimeoutMs,
    });
  }
}

async function withServer(app: express.Express, fn: (baseUrl: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function buildApp() {
  const app = express();
  app.use(securityHeadersMiddleware);
  app.use(express.json());
  app.use(cookieParser());
  app.use(csrfProtectionMiddleware);
  app.use('/api/auth', authRouter);
  app.use('/api/tasks', taskRouter);
  return app;
}

// ============================================================================
// TEST 1: MongoDB Collections & Index Verification (Unique, TTL, Compound)
// ============================================================================
test('Phase 3.2 #1: AuthSecurity Mongoose models define required collections, unique indexes, and TTL indexes', () => {
  assert.equal(RevokedTokenModel.collection.collectionName, 'revoked_tokens');
  assert.equal(AuthRateLimitModel.collection.collectionName, 'auth_rate_limits');

  const revokedIndexes = RevokedTokenModel.schema.indexes();
  assert.ok(
    revokedIndexes.some(([spec, opts]) => spec.jti === 1 && opts?.unique === true),
    'revoked_tokens must have unique index on jti'
  );
  assert.ok(
    revokedIndexes.some(([spec, opts]) => spec.expiresAt === 1 && opts?.expireAfterSeconds === 0),
    'revoked_tokens must have TTL index on expiresAt with expireAfterSeconds: 0'
  );

  const rateLimitIndexes = AuthRateLimitModel.schema.indexes();
  assert.ok(
    rateLimitIndexes.some(([spec, opts]) => spec.keyHash === 1 && opts?.unique === true),
    'auth_rate_limits must have unique index on keyHash'
  );
  assert.ok(
    rateLimitIndexes.some(([spec, opts]) => spec.expiresAt === 1 && opts?.expireAfterSeconds === 0),
    'auth_rate_limits must have TTL index on expiresAt with expireAfterSeconds: 0'
  );
  assert.ok(
    rateLimitIndexes.some(([spec]) => spec.scope === 1 && spec.expiresAt === 1),
    'auth_rate_limits must have compound index on { scope: 1, expiresAt: 1 }'
  );
});

// ============================================================================
// TEST 2: Distributed JWT Revocation Across Separate Serverless Instances
// ============================================================================
test('Phase 3.2 #2: Distributed JWT revocation blocks cross-instance replay, preserves unrelated users, and cleans expired records', async () => {
  const harness = new SharedAtomicMongoHarness();
  const instanceA = new AuthService(harness.createBackend());
  const instanceB = new AuthService(harness.createBackend());

  const userA = {
    userId: 'usr_dist_a',
    email: 'dist_a@test.local',
    name: 'User A',
    role: 'user' as const,
  };
  const userB = {
    userId: 'usr_dist_b',
    email: 'dist_b@test.local',
    name: 'User B',
    role: 'user' as const,
  };

  const tokenA = instanceA.issueToken(userA, '24h');
  const tokenB = instanceB.issueToken(userB, '24h');

  const decodedAOnB = instanceB.verifyToken(tokenA);
  const decodedBOnA = instanceA.verifyToken(tokenB);
  assert.ok(decodedAOnB && decodedBOnA);

  // Before logout, both tokens are active on the opposite instance
  assert.equal(await instanceB.verifySessionState(decodedAOnB), true);
  assert.equal(await instanceA.verifySessionState(decodedBOnA), true);

  // Logout User A on Instance A (including duplicate-key concurrency resilience)
  harness.simulateDuplicateKeyOnce = true;
  await instanceA.revokeToken(tokenA);
  await instanceA.revokeToken(tokenA); // Idempotent second call

  // Replay User A's JWT on Instance B -> MUST be rejected immediately
  assert.equal(
    await instanceB.verifySessionState(decodedAOnB),
    false,
    'Logged-out JWT from Instance A must be rejected on Instance B'
  );

  // Unrelated User B's JWT MUST remain completely valid on both instances
  assert.equal(
    await instanceA.verifySessionState(decodedBOnA),
    true,
    'Unrelated user session must stay valid on Instance A'
  );
  assert.equal(
    await instanceB.verifySessionState(instanceB.verifyToken(tokenB)!),
    true,
    'Unrelated user session must stay valid on Instance B'
  );

  // Advance past 24h without running TTL sweep yet: explicit expiresAt check ignores stale record
  harness.advanceMs(25 * 60 * 60 * 1000);
  assert.equal(
    await instanceB.getSecurityStore().isTokenRevoked(decodedAOnB.jti!),
    false,
    'Explicit expiresAt > now check must not treat un-swept expired revocation as active'
  );
  assert.equal(harness.revokedTokens.size, 1, 'Document still present before TTL sweep');

  // TTL sweep removes expired revocation records automatically
  harness.runTtlSweep();
  assert.equal(harness.revokedTokens.size, 0, 'Expired revocation record must be removed by TTL cleanup');
});

// ============================================================================
// TEST 3: Distributed Rate Limiting Across Instances, Concurrency & Window Reset
// ============================================================================
test('Phase 3.2 #3: Distributed rate limiting shares counters across instances, resists concurrent bursts, stores zero raw PII, and resets after window', async () => {
  const harness = new SharedAtomicMongoHarness();
  const instanceA = new AuthService(harness.createBackend());
  const instanceB = new AuthService(harness.createBackend());

  const ipLogin = '198.51.100.42';
  const emailLogin = `p32_rl_login_${Date.now()}@test.local`;
  const createdIds: string[] = [];

  try {
    const seeded = await instanceA.register(emailLogin, 'StrongLoginPass123!', 'RL User', '198.51.100.1');
    assert.equal(seeded.success, true);
    createdIds.push(seeded.user!.userId);

    // 3a. Split 5 failed logins across Instance A (3) and Instance B (2) -> 6th on Instance A is locked (429)
    for (let i = 0; i < 3; i++) {
      const r = await instanceA.login(emailLogin, 'WrongPass!', ipLogin);
      assert.equal(r.success, false);
      assert.equal(r.lockoutRemainingSeconds, undefined);
    }
    for (let i = 0; i < 2; i++) {
      const r = await instanceB.login(emailLogin, 'WrongPass!', ipLogin);
      assert.equal(r.success, false);
      assert.equal(r.lockoutRemainingSeconds, undefined);
    }
    const sixthOnA = await instanceA.login(emailLogin, 'StrongLoginPass123!', ipLogin);
    assert.equal(sixthOnA.success, false);
    assert.ok(
      (sixthOnA.lockoutRemainingSeconds || 0) > 0,
      '6th attempt on Instance A must be rate-limited after 3+2 failures across A & B'
    );

    // Verify ZERO raw email or raw IP is stored in auth_rate_limits documents
    for (const doc of harness.rateLimits.values()) {
      const serialized = JSON.stringify(doc);
      assert.equal(serialized.includes(emailLogin), false, 'Rate limit doc must not store raw email');
      assert.equal(serialized.includes(ipLogin), false, 'Rate limit doc must not store raw IP');
      assert.match(doc.keyHash, /^[a-f0-9]{64}$/, 'keyHash must be a SHA-256 hex digest');
    }

    // 3b. Window reset even BEFORE TTL physical deletion (advance clock > 60s without runTtlSweep)
    harness.advanceMs(65 * 1000);
    const afterLockoutExpiry = await instanceB.login(emailLogin, 'StrongLoginPass123!', ipLogin);
    assert.equal(
      afterLockoutExpiry.success,
      true,
      'Login must succeed after 60s lockout window expires even before TTL deletion'
    );

    // 3c. Concurrent login burst (10 simultaneous wrong logins across A & B) cannot bypass 5-attempt limit
    const burstIp = '198.51.100.77';
    const burstResults = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        (idx % 2 === 0 ? instanceA : instanceB).login(emailLogin, 'BadBurstPass!', burstIp)
      )
    );
    const lockedCount = burstResults.filter((r) => (r.lockoutRemainingSeconds || 0) > 0).length;
    const authFailCount = burstResults.filter((r) => !r.success && !r.lockoutRemainingSeconds).length;
    assert.equal(authFailCount, 5, 'Exactly 5 concurrent login attempts may reach password verification');
    assert.equal(lockedCount, 5, 'Remaining 5 concurrent login attempts must be rate-limited immediately');

    // 3d. Concurrent registration burst across Instance A & B (15 simultaneous attempts, max 10 / 15m)
    const regIp = '203.0.113.55';
    harness.simulateDuplicateKeyOnce = true; // Verify E11000 retry handling on initial upsert race
    const regResults = await Promise.all(
      Array.from({ length: 15 }, (_, idx) =>
        (idx % 2 === 0 ? instanceA : instanceB).register(
          `burst_reg_${idx}_${Date.now()}@test.local`,
          'ValidRegPass123!',
          `User ${idx}`,
          regIp
        )
      )
    );
    for (const r of regResults) {
      if (r.user?.userId) createdIds.push(r.user.userId);
    }
    const allowedRegs = regResults.filter((r) => r.success).length;
    const rateLimitedRegs = regResults.filter((r) => (r.lockoutRemainingSeconds || 0) > 0).length;
    assert.equal(allowedRegs, 10, 'Exactly 10 concurrent registrations allowed within 15-minute window');
    assert.equal(rateLimitedRegs, 5, 'Remaining 5 concurrent registrations must be rate-limited');

    // Advance 15m+ without TTL sweep -> registration counter resets cleanly
    harness.advanceMs(15 * 60 * 1000 + 1000);
    const regAfterWindow = await instanceB.register(
      `after_window_${Date.now()}@test.local`,
      'ValidRegPass123!',
      'After Window',
      regIp
    );
    assert.equal(regAfterWindow.success, true, 'Registration limit must reset after 15-minute window');
    if (regAfterWindow.user?.userId) createdIds.push(regAfterWindow.user.userId);

    // 3e. Key normalization check (IPv6-mapped IPv4 & uppercase email hash identically)
    assert.equal(
      hashRateLimitKey('login_pair', [normalizeIpKey('::ffff:198.51.100.42'), normalizeEmailKey('USER@Example.COM ')]),
      hashRateLimitKey('login_pair', [normalizeIpKey('198.51.100.42'), normalizeEmailKey('user@example.com')])
    );
  } finally {
    if (createdIds.length > 0) dbService.cascadePruneUserData([...createdIds, emailLogin]);
  }
});

// ============================================================================
// TEST 4: Failure Scenarios — MongoDB Unavailable, MongoDB Timeout & HTTP 503 Fail-Closed
// ============================================================================
test('Phase 3.2 #4: MongoDB outage and timeouts enforce strict fail-closed behavior on revocation and rate limits', async () => {
  const harness = new SharedAtomicMongoHarness();
  const backend = harness.createBackend(120); // 120ms operation timeout for fast deterministic test
  const instance = new AuthService(backend);

  const validToken = instance.issueToken(
    { userId: 'usr_failclosed', email: 'fc@test.local', name: 'FC', role: 'user' },
    '24h'
  );
  const decoded = instance.verifyToken(validToken)!;

  // 4a. MongoDB disconnected -> ALL security operations fail closed (ZERO in-memory bypass)
  harness.connected = false;

  const sessionWhenDown = await instance.verifySessionStateWithStatus(decoded);
  assert.equal(sessionWhenDown.active, false, 'Revocation check must NEVER succeed when MongoDB is unavailable');
  assert.equal(sessionWhenDown.unavailable, true);

  await assert.rejects(
    () => instance.revokeToken(validToken),
    AuthSecurityUnavailableError,
    'revokeToken must signal unavailability when MongoDB is down'
  );

  const loginWhenDown = await instance.login('fc@test.local', 'Pass123!', '10.30.0.1');
  assert.equal(loginWhenDown.success, false);
  assert.equal(loginWhenDown.statusCode, 503, 'Login rate limit must fail closed with 503 when MongoDB is down');

  const regWhenDown = await instance.register('new_fc@test.local', 'Pass123!', 'FC', '10.30.0.1');
  assert.equal(regWhenDown.success, false);
  assert.equal(regWhenDown.statusCode, 503, 'Registration rate limit must fail closed with 503 when MongoDB is down');

  // 4b. MongoDB timeout (hung DB call exceeding timeoutMs) -> fails closed cleanly
  harness.connected = true;
  harness.hangForever = true;

  const sessionOnTimeout = await instance.verifySessionStateWithStatus(decoded);
  assert.equal(sessionOnTimeout.active, false, 'Revocation check must fail closed on DB timeout');
  assert.equal(sessionOnTimeout.unavailable, true);

  const loginOnTimeout = await instance.login('fc@test.local', 'Pass123!', '10.30.0.2');
  assert.equal(loginOnTimeout.statusCode, 503, 'Login must fail closed on DB timeout');

  // 5c. Real HTTP Express routes fail closed with 503 when NODE_ENV=production & MongoDB disconnected
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.JWT_SECRET;
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'phase32_prod_failclosed_secret_123456';
  try {
    const prodToken = authService.issueToken(
      { userId: 'usr_prod_fc', email: 'prod_fc@test.local', name: 'Prod FC', role: 'user' },
      '24h'
    );

    await withServer(buildApp(), async (baseUrl) => {
      // Protected endpoint returns 503 (NOT 200) and does NOT clear the user's cookie on transient DB outage
      const tasksRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Cookie: `auth_token=${prodToken}` },
      });
      assert.equal(tasksRes.status, 503, 'Protected route must fail closed with 503 when MongoDB is down in prod');
      assert.equal(
        (tasksRes.headers.get('set-cookie') || '').includes('auth_token=;'),
        false,
        'Transient 503 DB outage should not wipe a potentially valid browser cookie'
      );

      // GET /api/auth/me returns 503 when revocation store is unreachable in prod
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: `auth_token=${prodToken}` },
      });
      assert.equal(meRes.status, 503);

      // POST /api/auth/logout clears browser cookie AND returns 503 because revocation could not be persisted
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: `auth_token=${prodToken}`,
          'X-Requested-With': 'XMLHttpRequest',
          Origin: baseUrl,
        },
      });
      assert.equal(logoutRes.status, 503);
      assert.match(logoutRes.headers.get('set-cookie') || '', /auth_token=;/, 'Logout still clears browser cookie');

      // POST /api/auth/login returns 503 fail-closed
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Origin: baseUrl,
        },
        body: JSON.stringify({ email: 'prod_fc@test.local', password: 'AnyPassword123!' }),
      });
      assert.equal(loginRes.status, 503);
    });
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});
