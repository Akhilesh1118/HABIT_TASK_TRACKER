import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import adminVercelHandler from '../api/admin.ts';
import platformVercelHandler from '../api/platform.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';
import {
  publicAnnouncementsRouter,
  publicSystemRouter,
  suggestionsRouter,
} from '../server/routes/publicPlatformRoutes.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { dbService } from '../server/services/dbService.ts';
import {
  authorizeAdminRequestAsync,
  isAdminUser,
  requireAdmin,
} from '../server/middleware/authMiddleware.ts';
import { securityHeadersMiddleware } from '../server/middleware/securityHeaders.ts';
import { csrfProtectionMiddleware } from '../server/middleware/csrfProtection.ts';
import {
  AdminAnnouncementModel,
  CuratedTemplateModel,
  StudentSuggestionModel,
  SystemFlowConfigModel,
} from '../server/models/PlatformConfig.ts';

function buildExpressApp() {
  const app = express();
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use('/api', csrfProtectionMiddleware);
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/announcements', publicAnnouncementsRouter);
  app.use('/api/system', publicSystemRouter);
  app.use('/api/suggestions', suggestionsRouter);
  app.use('/api/sync', syncRouter);
  return app;
}

function buildVercelApp() {
  const server = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url.startsWith('/api/admin')) {
      void adminVercelHandler(req as any, res as any);
      return;
    }
    if (
      url.startsWith('/api/announcements') ||
      url.startsWith('/api/system') ||
      url.startsWith('/api/suggestions') ||
      url.startsWith('/api/platform')
    ) {
      void platformVercelHandler(req as any, res as any);
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ success: false, error: 'Not found' }));
  });
  return server;
}

async function withExpressServer<T>(
  app: express.Express,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function withHttpServer<T>(
  server: http.Server,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function createRegisteredUser(
  prefix: string,
  role: 'admin' | 'user' = 'user',
  explicitEmail?: string
) {
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = explicitEmail || `${prefix}_${suffix}@phase4b.local`;
  const password = 'Phase4bTestPassword!9';
  return authService.register(email, password, `User ${prefix}`, '127.0.0.51').then((reg) => {
    assert.equal(reg.success, true, `Registration failed for ${email}: ${reg.error}`);
    const userId = reg.user!.userId;
    if (role === 'admin') {
      const record = dbService.findUserById(userId);
      assert.ok(record, 'Local user record must exist');
      record.role = 'admin';
      dbService.saveUserAuth(record);
    }
    const token = authService.issueToken({
      userId,
      email,
      name: reg.user!.name,
      role,
    });
    return { userId, email, password, token };
  });
}

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

// ============================================================================
// 1. VERCEL ADMIN & PUBLIC PLATFORM API COMPATIBILITY
// ============================================================================

test('Phase 4B.1: Vercel api/admin.ts, consolidated api/platform.ts & vercel.json parity (<= 12 Hobby functions)', async () => {
  const vercelJsonPath = path.resolve(process.cwd(), 'vercel.json');
  const vercelConfig = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
  const rewrites: Array<{ source: string; destination: string }> = vercelConfig.rewrites || [];

  for (const expected of [
    { source: '/api/admin/:path*', destination: '/api/admin?__path=:path*' },
    {
      source: '/api/announcements/:path*',
      destination: '/api/platform?__resource=announcements&__path=:path*',
    },
    {
      source: '/api/system/:path*',
      destination: '/api/platform?__resource=system&__path=:path*',
    },
    {
      source: '/api/suggestions',
      destination: '/api/platform?__resource=suggestions',
    },
    {
      source: '/api/suggestions/:path*',
      destination: '/api/platform?__resource=suggestions&__path=:path*',
    },
    {
      source: '/api/diagnostics/:kind',
      destination: '/api/diagnostics?__kind=:kind',
    },
  ]) {
    assert.ok(
      rewrites.some((r) => r.source === expected.source && r.destination === expected.destination),
      `vercel.json must define rewrite ${expected.source} -> ${expected.destination}`
    );
  }

  const admin = await createRegisteredUser('p4b_admin', 'admin');
  const student = await createRegisteredUser('p4b_student', 'user');
  let createdAnnouncementId: string | null = null;
  let createdTemplateId: string | null = null;

  try {
    await withHttpServer(buildVercelApp(), async (baseUrl) => {
      // Unauthenticated request to Vercel admin handler -> 401 + no-store
      const unauthRes = await fetch(`${baseUrl}/api/admin?__path=metrics`);
      assert.equal(unauthRes.status, 401);
      assert.match(unauthRes.headers.get('cache-control') || '', /no-store/i);

      // Authenticated non-admin -> 403
      const nonAdminRes = await fetch(`${baseUrl}/api/admin?__path=metrics`, {
        headers: { Authorization: `Bearer ${student.token}` },
      });
      assert.equal(nonAdminRes.status, 403);

      // Authenticated admin via Vercel rewrite `?__path=metrics`
      const metricsRes = await fetch(`${baseUrl}/api/admin?__path=metrics`, {
        headers: { Authorization: `Bearer ${admin.token}` },
      });
      assert.equal(metricsRes.status, 200);
      assert.match(metricsRes.headers.get('cache-control') || '', /no-store/i);
      const metricsBody = await metricsRes.json();
      assert.equal(metricsBody.success, true);
      assert.equal(typeof metricsBody.metrics.totalUsers, 'number');

      // Query parameter preservation through Vercel `?__path=users&search=...&role=user`
      const usersRes = await fetch(
        `${baseUrl}/api/admin?__path=users&search=${encodeURIComponent(student.email)}&role=user`,
        { headers: { Authorization: `Bearer ${admin.token}` } }
      );
      assert.equal(usersRes.status, 200);
      const usersBody = await usersRes.json();
      assert.equal(usersBody.success, true);
      assert.ok(usersBody.users.some((u: any) => u.email === student.email));

      // Nested dynamic route via Vercel `?__path=users/<id>/details`
      const detailsRes = await fetch(
        `${baseUrl}/api/admin?__path=users/${encodeURIComponent(student.userId)}/details`,
        { headers: { Authorization: `Bearer ${admin.token}` } }
      );
      assert.equal(detailsRes.status, 200);
      const detailsBody = await detailsRes.json();
      assert.equal(detailsBody.user.email, student.email);

      // Admin CRUD on announcements via Vercel -> visible on public `/api/announcements?__path=active`
      const createAnnRes = await fetch(`${baseUrl}/api/admin?__path=announcements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({
          title: 'Phase 4B Vercel Broadcast',
          message: 'Verified through Vercel serverless handler.',
          type: 'info',
          pinned: true,
          active: true,
        }),
      });
      assert.equal(createAnnRes.status, 201);
      const createdAnn = await createAnnRes.json();
      createdAnnouncementId = createdAnn.announcement.id;

      const publicAnnRes = await fetch(`${baseUrl}/api/announcements?__path=active`);
      assert.equal(publicAnnRes.status, 200);
      const publicAnnBody = await publicAnnRes.json();
      assert.equal(publicAnnBody.success, true);
      assert.ok(publicAnnBody.announcements.some((a: any) => a.id === createdAnnouncementId));

      // Admin flow-settings via Vercel -> reflected in `/api/system?__path=public-flow`
      const updateFlowRes = await fetch(`${baseUrl}/api/admin?__path=flow-settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({
          activeAcademicCycle: 'Phase 4B Cycle 2026',
          defaultStudyTargetHours: 5,
        }),
      });
      assert.equal(updateFlowRes.status, 200);

      const publicFlowRes = await fetch(`${baseUrl}/api/system?__path=public-flow`);
      assert.equal(publicFlowRes.status, 200);
      const publicFlowBody = await publicFlowRes.json();
      assert.equal(publicFlowBody.activeAcademicCycle, 'Phase 4B Cycle 2026');
      assert.equal(publicFlowBody.defaultStudyTargetHours, 5);

      // Admin templates + analytics + audit-logs via Vercel
      const saveTplRes = await fetch(`${baseUrl}/api/admin?__path=templates`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({
          title: 'Phase 4B Sprint Plan',
          description: 'Curated study routine persisted cleanly.',
          targetDailyHours: 4,
        }),
      });
      assert.equal(saveTplRes.status, 200);
      createdTemplateId = (await saveTplRes.json()).template.id;

      const analyticsRes = await fetch(`${baseUrl}/api/admin?__path=analytics&days=7`, {
        headers: { Authorization: `Bearer ${admin.token}` },
      });
      assert.equal(analyticsRes.status, 200);

      const auditRes = await fetch(`${baseUrl}/api/admin?__path=audit-logs`, {
        headers: { Authorization: `Bearer ${admin.token}` },
      });
      assert.equal(auditRes.status, 200);
      assert.equal((await auditRes.json()).success, true);

      // Cleanup created announcement & template via Vercel DELETE
      if (createdAnnouncementId) {
        const delAnn = await fetch(
          `${baseUrl}/api/admin?__path=announcements/${encodeURIComponent(createdAnnouncementId)}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${admin.token}` } }
        );
        assert.equal(delAnn.status, 200);
      }
      if (createdTemplateId) {
        const delTpl = await fetch(
          `${baseUrl}/api/admin?__path=templates/${encodeURIComponent(createdTemplateId)}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${admin.token}` } }
        );
        assert.equal(delTpl.status, 200);
      }
    });
  } finally {
    dbService.cascadePruneUserData([admin.userId, admin.email, student.userId, student.email]);
  }
});

// ============================================================================
// 2. ADMIN SESSION INVALIDATION & LIVE ROLE VERIFICATION
// ============================================================================

test('Phase 4B.2: Admin password reset, role demotion, and account deactivation immediately invalidate sessions & check live DB role', async () => {
  const superAdmin = await createRegisteredUser('p4b_super', 'admin');
  const secondAdmin = await createRegisteredUser('p4b_second_admin', 'admin');
  const targetUser = await createRegisteredUser('p4b_target', 'user');

  try {
    await withExpressServer(buildExpressApp(), async (baseUrl) => {
      // 2a. Verify target user's current JWT works on /api/auth/me
      const beforeResetMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${targetUser.token}` },
      });
      assert.equal((await beforeResetMe.json()).authenticated, true);

      // Admin resets target user's password -> must increment tokenVersion & invalidate old JWT immediately
      const resetRes = await fetch(
        `${baseUrl}/api/admin/users/${encodeURIComponent(targetUser.userId)}/reset-password`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${superAdmin.token}`,
          },
          body: JSON.stringify({ newPassword: 'AdminResetNewPass!2026' }),
        }
      );
      assert.equal(resetRes.status, 200);

      // Old target user JWT MUST now be rejected
      const afterResetMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${targetUser.token}` },
      });
      assert.equal(
        (await afterResetMe.json()).authenticated,
        false,
        'Old user JWT must be invalidated immediately after admin password reset'
      );

      // New login with reset password succeeds and issues a valid JWT at incremented tokenVersion
      const reloginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetUser.email,
          password: 'AdminResetNewPass!2026',
        }),
      });
      assert.equal(reloginRes.status, 200);
      const freshTargetToken = (await reloginRes.json()).token as string;
      assert.ok(freshTargetToken);

      // 2b. Admin suspends target user -> fresh JWT immediately rejected
      const suspendRes = await fetch(
        `${baseUrl}/api/admin/users/${encodeURIComponent(targetUser.userId)}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${superAdmin.token}`,
          },
          body: JSON.stringify({ isDeactivated: true }),
        }
      );
      assert.equal(suspendRes.status, 200);

      const afterSuspendMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${freshTargetToken}` },
      });
      assert.equal(
        (await afterSuspendMe.json()).authenticated,
        false,
        'Suspended user JWT must be invalidated immediately'
      );

      // 2c. Second admin can access admin endpoints before demotion
      const beforeDemote = await fetch(`${baseUrl}/api/admin/metrics`, {
        headers: { Authorization: `Bearer ${secondAdmin.token}` },
      });
      assert.equal(beforeDemote.status, 200);

      // Super admin demotes second admin -> old admin JWT MUST be invalidated immediately
      const demoteRes = await fetch(
        `${baseUrl}/api/admin/users/${encodeURIComponent(secondAdmin.userId)}/role`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${superAdmin.token}`,
          },
          body: JSON.stringify({ role: 'user' }),
        }
      );
      assert.equal(demoteRes.status, 200);

      const afterDemoteOldJwt = await fetch(`${baseUrl}/api/admin/metrics`, {
        headers: { Authorization: `Bearer ${secondAdmin.token}` },
      });
      assert.equal(
        afterDemoteOldJwt.status,
        401,
        'Demoted admin old JWT must be rejected immediately due to tokenVersion bump'
      );

      // Even if a stale JWT with matching tokenVersion claims role:'admin', live DB role check MUST reject with 403!
      const forgedStaleAdminClaimJwt = authService.issueToken({
        userId: secondAdmin.userId,
        email: secondAdmin.email,
        name: 'Demoted Admin',
        role: 'admin',
      });
      const liveRoleCheckRes = await fetch(`${baseUrl}/api/admin/metrics`, {
        headers: { Authorization: `Bearer ${forgedStaleAdminClaimJwt}` },
      });
      assert.equal(
        liveRoleCheckRes.status,
        403,
        'Live DB role verification must reject stale role:admin claim after demotion'
      );

      // Verify authorizeAdminRequestAsync also rejects demoted user with 403
      let capturedStatus = 0;
      const mockReq: any = {
        headers: { authorization: `Bearer ${forgedStaleAdminClaimJwt}` },
        cookies: {},
      };
      const mockRes: any = {
        setHeader: () => {},
        status: (code: number) => {
          capturedStatus = code;
          return { json: () => {} };
        },
      };
      const allowed = await authorizeAdminRequestAsync(mockReq, mockRes);
      assert.equal(allowed, false);
      assert.equal(capturedStatus, 403);

      // 2d. Revoked admin token (logout) must be rejected by requireAdmin
      await authService.revokeToken(superAdmin.token);
      const afterRevokeRes = await fetch(`${baseUrl}/api/admin/metrics`, {
        headers: { Authorization: `Bearer ${superAdmin.token}` },
      });
      assert.equal(afterRevokeRes.status, 401, 'Revoked admin JWT must be rejected');
    });
  } finally {
    dbService.cascadePruneUserData([
      superAdmin.userId,
      superAdmin.email,
      secondAdmin.userId,
      secondAdmin.email,
      targetUser.userId,
      targetUser.email,
    ]);
  }
});

// ============================================================================
// 3. REMOVAL OF HARDCODED ADMINISTRATOR EMAIL FALLBACKS
// ============================================================================

test('Phase 4B.3: No hardcoded personal admin emails in server/ or api/, and those emails do NOT receive implicit admin rights', async () => {
  const forbiddenEmails = ['akhileshyadav11189125198@gmail.com', 'aky9842@gmail.com'];
  const sourceDirs = [
    path.resolve(process.cwd(), 'server'),
    path.resolve(process.cwd(), 'api'),
    path.resolve(process.cwd(), 'src'),
  ];

  for (const dir of sourceDirs) {
    for (const file of walkSourceFiles(dir)) {
      const content = fs.readFileSync(file, 'utf8').toLowerCase();
      for (const email of forbiddenEmails) {
        assert.equal(
          content.includes(email),
          false,
          `Hardcoded personal admin email "${email}" must not exist in ${file}`
        );
      }
    }
  }

  // ensureAdminAccount() must return null when INITIAL_ADMIN_EMAIL is not configured
  const prevInitialAdmin = process.env.INITIAL_ADMIN_EMAIL;
  delete process.env.INITIAL_ADMIN_EMAIL;
  try {
    const bootstrapped = await authService.ensureAdminAccount();
    assert.equal(bootstrapped, null, 'ensureAdminAccount must not provision a hardcoded personal email');
  } finally {
    if (prevInitialAdmin !== undefined) process.env.INITIAL_ADMIN_EMAIL = prevInitialAdmin;
  }

  // Register a regular user with the formerly hardcoded email -> must NOT be elevated on login or middleware check
  const formerlyHardcodedEmail = 'aky9842@gmail.com';
  const existingBefore = dbService.findUserByEmail(formerlyHardcodedEmail);
  if (existingBefore) {
    dbService.cascadePruneUserData([existingBefore.id, formerlyHardcodedEmail]);
  }

  const regular = await createRegisteredUser('former_hardcoded', 'user', formerlyHardcodedEmail);
  try {
    assert.equal(
      isAdminUser({
        userId: regular.userId,
        email: formerlyHardcodedEmail,
        role: 'user',
      }),
      false,
      'Formerly hardcoded email must NOT pass isAdminUser'
    );

    await withExpressServer(buildExpressApp(), async (baseUrl) => {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formerlyHardcodedEmail,
          password: regular.password,
        }),
      });
      assert.equal(loginRes.status, 200);
      const loginBody = await loginRes.json();
      assert.equal(
        loginBody.user.role,
        'user',
        'Login must never auto-elevate formerly hardcoded personal emails'
      );

      const adminAttempt = await fetch(`${baseUrl}/api/admin/metrics`, {
        headers: { Authorization: `Bearer ${loginBody.token}` },
      });
      assert.equal(
        adminAttempt.status,
        403,
        'Formerly hardcoded email without DB admin role must receive 403 on admin routes'
      );
    });
  } finally {
    dbService.cascadePruneUserData([regular.userId, formerlyHardcodedEmail]);
  }
});

// ============================================================================
// 4. PUBLIC SUGGESTIONS ENDPOINT SECURITY HARDENING
// ============================================================================

test('Phase 4B.4: Suggestions API strips PII on GET, requires auth + validation + 16KB cap + rate limit + upvote deduplication on POST', async () => {
  const userA = await createRegisteredUser('p4b_sug_a', 'user');
  const userB = await createRegisteredUser('p4b_sug_b', 'user');
  const createdIds: string[] = [];

  try {
    await withHttpServer(buildVercelApp(), async (baseUrl) => {
      // 4a. Unauthenticated POST /api/suggestions -> 401
      const unauthPost = await fetch(`${baseUrl}/api/suggestions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Anonymous Spam Feature',
          description: 'Should be rejected without authentication.',
        }),
      });
      assert.equal(unauthPost.status, 401);

      // 4b. Unauthenticated upvote -> 401
      const unauthUpvote = await fetch(`${baseUrl}/api/suggestions?__path=sug_1/upvote`, {
        method: 'POST',
      });
      assert.equal(unauthUpvote.status, 401);

      // 4c. Invalid payload (too short description / invalid category) -> 400
      const invalidRes = await fetch(`${baseUrl}/api/suggestions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userA.token}`,
        },
        body: JSON.stringify({
          title: 'Hi',
          description: 'short',
          category: 'not_a_real_category',
        }),
      });
      assert.equal(invalidRes.status, 400);

      // 4d. Oversized payload > 16KB -> 413
      const hugeRes = await fetch(`${baseUrl}/api/suggestions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userA.token}`,
        },
        body: JSON.stringify({
          title: 'Oversized Payload Test',
          description: 'A'.repeat(20 * 1024),
        }),
      });
      assert.equal(hugeRes.status, 413);

      // 4e. Authenticated valid submission — spoofed userEmail/status in body MUST be ignored
      const createRes = await fetch(`${baseUrl}/api/suggestions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userA.token}`,
          'X-Forwarded-For': '10.44.0.10',
        },
        body: JSON.stringify({
          title: 'Add Dark Mode Pomodoro Presets',
          description: 'Allow students to save custom 50/10 and 25/5 presets with dark theme.',
          category: 'exam_prep',
          userEmail: 'spoofed-victim@example.com',
          userName: 'Spoofed Name',
          status: 'implemented',
        }),
      });
      assert.equal(createRes.status, 201);
      const createBody = await createRes.json();
      assert.equal(createBody.success, true);
      const sugId = createBody.suggestion.id as string;
      createdIds.push(sugId);
      assert.equal(createBody.suggestion.status, 'pending', 'Client must not be able to spoof status');
      assert.equal(createBody.suggestion.userEmail, undefined, 'Public response must not leak userEmail');
      assert.equal(createBody.suggestion.userId, undefined, 'Public response must not leak userId');

      // 4f. Public GET /api/suggestions strips userEmail, userId, adminNotes, upvotedByUserIds
      const listRes = await fetch(`${baseUrl}/api/suggestions`);
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.equal(listBody.success, true);
      for (const item of listBody.suggestions) {
        assert.equal('userEmail' in item, false, 'GET /api/suggestions must never expose userEmail');
        assert.equal('userId' in item, false, 'GET /api/suggestions must never expose userId');
        assert.equal('adminNotes' in item, false, 'GET /api/suggestions must never expose adminNotes');
        assert.equal('upvotedByUserIds' in item, false, 'GET /api/suggestions must never expose upvotedByUserIds');
      }

      // Verify internal stored record derived email strictly from authenticated req.user (not spoofed body)
      const storedRecord = dbService.getStudentSuggestions().find((s) => s.id === sugId);
      assert.ok(storedRecord);
      assert.equal(storedRecord.userEmail, userA.email);
      assert.equal(storedRecord.userId, userA.userId);

      // 4g. Upvote deduplication: author A already counted -> duplicate upvote does NOT increment
      const dupUpvoteA = await fetch(`${baseUrl}/api/suggestions?__path=${encodeURIComponent(sugId)}/upvote`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${userA.token}` },
      });
      assert.equal(dupUpvoteA.status, 200);
      const dupBodyA = await dupUpvoteA.json();
      assert.equal(dupBodyA.alreadyUpvoted, true);
      assert.equal(dupBodyA.upvotes, 1);

      // User B upvotes -> increments to 2; User B second upvote -> deduplicated at 2
      const upvoteB1 = await fetch(`${baseUrl}/api/suggestions?__path=${encodeURIComponent(sugId)}/upvote`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${userB.token}` },
      });
      assert.equal(upvoteB1.status, 200);
      const bodyB1 = await upvoteB1.json();
      assert.equal(bodyB1.alreadyUpvoted, false);
      assert.equal(bodyB1.upvotes, 2);

      const upvoteB2 = await fetch(`${baseUrl}/api/suggestions?__path=${encodeURIComponent(sugId)}/upvote`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${userB.token}` },
      });
      assert.equal(upvoteB2.status, 200);
      const bodyB2 = await upvoteB2.json();
      assert.equal(bodyB2.alreadyUpvoted, true);
      assert.equal(bodyB2.upvotes, 2);

      // 4h. Per-user rate limit: userA already submitted 1; submit 4 more (total 5) then 6th must return 429
      for (let i = 0; i < 4; i++) {
        const okRes = await fetch(`${baseUrl}/api/suggestions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${userA.token}`,
            'X-Forwarded-For': `10.44.0.${20 + i}`,
          },
          body: JSON.stringify({
            title: `Rate Limit Suggestion ${i}`,
            description: 'Valid suggestion body to test distributed rate limiting.',
            category: 'general',
          }),
        });
        assert.equal(okRes.status, 201);
        const body = await okRes.json();
        createdIds.push(body.suggestion.id);
      }

      const throttledRes = await fetch(`${baseUrl}/api/suggestions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userA.token}`,
          'X-Forwarded-For': '10.44.0.99',
        },
        body: JSON.stringify({
          title: 'Sixth Rapid Suggestion',
          description: 'This submission should be rate-limited with HTTP 429.',
          category: 'general',
        }),
      });
      assert.equal(throttledRes.status, 429, '6th suggestion within 15m window must be throttled with 429');
    });
  } finally {
    for (const id of createdIds) {
      dbService.deleteStudentSuggestion(id);
    }
    dbService.cascadePruneUserData([userA.userId, userA.email, userB.userId, userB.email]);
  }
});

// ============================================================================
// 5. PERSISTENT ADMIN CONFIGURATION MODELS & FAIL-CLOSED 503 ON OUTAGE
// ============================================================================

test('Phase 4B.5: Admin config Mongoose schemas exist and endpoints fail closed (503) when authoritative MongoDB is disconnected', async () => {
  // Verify persistent MongoDB collections & unique indexes exist
  assert.equal(SystemFlowConfigModel.collection.name, 'system_flow_configs');
  assert.equal(AdminAnnouncementModel.collection.name, 'admin_announcements');
  assert.equal(CuratedTemplateModel.collection.name, 'curated_templates');
  assert.equal(StudentSuggestionModel.collection.name, 'student_suggestions');

  const prevVercel = process.env.VERCEL;
  const prevMongoUri = process.env.MONGODB_URI;
  const prevSecret = process.env.JWT_SECRET;

  // Simulate Vercel serverless production where MongoDB is authoritative but disconnected
  process.env.VERCEL = '1';
  delete process.env.MONGODB_URI;
  process.env.JWT_SECRET = 'phase4b_fail_closed_test_secret_123456';

  const adminToken = authService.issueToken({
    userId: '507f1f77bcf86cd799439011',
    email: 'admin-outage@phase4b.local',
    name: 'Outage Admin',
    role: 'admin',
  });

  try {
    await withExpressServer(buildExpressApp(), async (baseUrl) => {
      // Public config endpoints must fail closed with 503 DATABASE_UNAVAILABLE (no fake empty 200 or ephemeral RAM)
      for (const publicPath of [
        '/api/announcements/active',
        '/api/system/public-flow',
        '/api/suggestions',
      ]) {
        const res = await fetch(`${baseUrl}${publicPath}`);
        assert.equal(
          res.status,
          503,
          `${publicPath} must fail closed with 503 when authoritative MongoDB is disconnected`
        );
        const body = await res.json();
        assert.equal(body.success, false);
        assert.equal(body.code, 'DATABASE_UNAVAILABLE');
        assert.equal(body.retryable, true);
      }

      // Admin endpoints must fail closed with 503 when distributed auth/security store is unavailable
      const adminRes = await fetch(`${baseUrl}/api/admin/flow-settings`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(
        adminRes.status,
        503,
        'Admin endpoints must fail closed with 503 when authoritative DB/security state cannot be verified'
      );
    });
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevMongoUri;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});
