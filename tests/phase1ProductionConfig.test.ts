import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isSyllabusDebugEnabled,
  sanitizeDiagPayload,
  emitSyllabusDiagLog,
} from '../shared/syllabusDiag.ts';
import { getCurrentIST as sharedGetCurrentIST } from '../shared/timeUtils.ts';
import { getCurrentIST as srcGetCurrentIST } from '../src/utils/timeUtils.ts';
import { aggregateCompletedStudyMinutes as sharedAgg } from '../shared/weeklyAnalytics.ts';
import { aggregateCompletedStudyMinutes as srcAgg } from '../src/utils/weeklyAnalytics.ts';
import { selectActiveSyllabusPlan as sharedSelect } from '../shared/syllabusUtils.ts';
import { selectActiveSyllabusPlan as srcSelect } from '../src/utils/syllabusUtils.ts';
import { SYLLABUS_TEMPLATES as sharedTemplates, cloneTemplateForUser } from '../shared/syllabusTemplates.ts';
import { SYLLABUS_TEMPLATES as srcTemplates } from '../src/utils/syllabusTemplates.ts';
import {
  buildContentSecurityPolicy,
  getBaselineSecurityHeaders,
  securityHeadersMiddleware,
} from '../server/middleware/securityHeaders.ts';
import healthHandler from '../api/health.ts';

const ROOT = process.cwd();

function collectFilesRecursively(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

test('vercel.json narrows includeFiles, preserves all API rewrites, and defines baseline security headers', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf-8');
  const config = JSON.parse(raw);

  const includeFiles = config?.functions?.['api/**/*.ts']?.includeFiles;
  assert.equal(typeof includeFiles, 'string');
  assert.equal(includeFiles.includes('src/**'), false, 'includeFiles must not package full src/** frontend tree');
  assert.equal(includeFiles.includes('server/**'), true, 'includeFiles must include server/**');
  assert.equal(includeFiles.includes('shared/**'), true, 'includeFiles must include shared/**');
  assert.equal(includeFiles.includes('src/types.ts'), true, 'includeFiles must retain src/types.ts');
  assert.equal(includeFiles.includes('src/utils/timeUtils.ts'), true, 'includeFiles must retain src/utils/timeUtils.ts');

  // Preserve unverified region behavior (do not assume bom1/sin1 without live Atlas verification)
  assert.equal(config.regions, undefined, 'regions must not be hardcoded without verified Atlas region');

  // All API rewrites must be intact with zero duplicates and deployable api/ functions <= 12 (Vercel Hobby limit)
  const apiFunctionFiles = collectFilesRecursively(path.join(ROOT, 'api')).filter((f) =>
    /\.(ts|js|mjs|cjs)$/.test(f)
  );
  assert.ok(
    apiFunctionFiles.length <= 12,
    `Vercel Hobby allows at most 12 serverless functions; found ${apiFunctionFiles.length}: ${apiFunctionFiles.map((f) => path.relative(ROOT, f)).join(', ')}`
  );

  assert.equal(Array.isArray(config.rewrites), true);
  assert.equal(config.rewrites.length, 14);
  const rewriteSources = config.rewrites.map((r: any) => r.source);
  assert.equal(new Set(rewriteSources).size, rewriteSources.length, 'vercel.json must not contain duplicate rewrite sources');
  assert.deepEqual(rewriteSources, [
    '/api/auth/:action',
    '/api/focus/:id',
    '/api/tasks/:id/complete',
    '/api/tasks/:id',
    '/api/habits/completions',
    '/api/habits/:id/toggle',
    '/api/habits/:id',
    '/api/syllabus/:path*',
    '/api/admin/:path*',
    '/api/announcements/:path*',
    '/api/system/:path*',
    '/api/suggestions',
    '/api/suggestions/:path*',
    '/api/diagnostics/:kind',
  ]);

  // Security headers must be configured on /(.*)
  assert.equal(Array.isArray(config.headers), true);
  const globalHeadersRule = config.headers.find((h: any) => h.source === '/(.*)');
  assert.ok(globalHeadersRule, 'Global /(.*) header rule must exist');

  const headerMap = new Map<string, string>(
    globalHeadersRule.headers.map((h: any) => [h.key, h.value])
  );
  assert.equal(headerMap.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headerMap.get('X-Frame-Options'), 'SAMEORIGIN');
  assert.equal(headerMap.get('Referrer-Policy'), 'strict-origin-when-cross-origin');

  const csp = headerMap.get('Content-Security-Policy') || '';
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes('https://accounts.google.com'), 'CSP must allow Google Identity Services');
  assert.ok(csp.includes('https://fonts.googleapis.com'), 'CSP must allow Google Fonts stylesheets');
  assert.ok(csp.includes('https://fonts.gstatic.com'), 'CSP must allow Google Fonts font files');
  assert.ok(csp.includes('https://storage.googleapis.com'), 'CSP must allow Workbox PWA service worker');
  assert.ok(csp.includes("worker-src 'self' blob:"), 'CSP must allow PWA service worker and confetti worker');
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("frame-ancestors 'self'"));
});

test('no serverless or backend runtime module imports frontend UI/component files from src/', () => {
  const backendFiles = [
    ...collectFilesRecursively(path.join(ROOT, 'api')),
    ...collectFilesRecursively(path.join(ROOT, 'server')),
  ].filter((f) => f.endsWith('.ts'));

  const allowedSrcRuntimePaths = new Set([
    '../src/utils/timeUtils.ts', // dynamic check in api/diagnostics.ts
  ]);

  for (const filePath of backendFiles) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.includes('src/')) continue;
      // Ignore type-only imports (`import type ...`) and comments
      if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
      if (/\bimport\s+type\b/.test(line)) continue;
      if (line.includes('src/types.ts')) continue;
      // Ignore string literals listing paths in api/diagnostics.ts
      if (filePath.endsWith(path.join('api', 'diagnostics.ts'))) {
        const dynamicImportMatch = line.match(/import\(['"]([^'"]+)['"]\)/);
        if (dynamicImportMatch) {
          assert.ok(
            allowedSrcRuntimePaths.has(dynamicImportMatch[1]),
            `Unexpected dynamic src import in diagnostics.ts: ${dynamicImportMatch[1]}`
          );
        }
        continue;
      }
      assert.fail(
        `Unexpected runtime src/ reference in ${path.relative(ROOT, filePath)}:${i + 1}: ${line.trim()}`
      );
    }
  }
});

test('shared utilities and src/utils re-exports expose identical runtime behavior', () => {
  const fixedDate = new Date('2026-11-28T10:30:00.000Z');
  assert.deepEqual(sharedGetCurrentIST(fixedDate), srcGetCurrentIST(fixedDate));

  const studyInput = [
    { occurrenceId: 'a', completed: true, subject: 'Quant', minutes: 45 },
    { occurrenceId: 'b', completed: true, subject: 'Quant', minutes: 15 },
    { occurrenceId: 'c', completed: false, subject: 'GK', minutes: 60 },
  ];
  assert.deepEqual(
    Array.from(sharedAgg(studyInput).entries()),
    Array.from(srcAgg(studyInput).entries())
  );
  assert.equal(sharedAgg(studyInput).get('Quant'), 60);

  assert.equal(sharedTemplates.length, srcTemplates.length);
  const cloned = cloneTemplateForUser(sharedTemplates[0], 'usr_test_1');
  assert.equal(sharedSelect([cloned])?.id, srcSelect([cloned])?.id);

  // Verify api/health handler executes cleanly with shared/timeUtils.ts
  let statusCode = 0;
  let body: any = null;
  const mockRes: any = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: any) {
      body = payload;
      return this;
    },
  };
  healthHandler({} as any, mockRes);
  assert.equal(statusCode, 200);
  assert.equal(body.status, 'ok');
  assert.equal(typeof body.ist?.dateStr, 'string');
});

test('production logging gate disables diagnostic logs in prod by default and enables them with debug_syllabus=1', () => {
  // Production default -> disabled
  assert.equal(
    isSyllabusDebugEnabled({ isProd: true, isDev: false, search: '', storageFlag: null, env: { NODE_ENV: 'production' } }),
    false
  );
  // Development default -> enabled
  assert.equal(
    isSyllabusDebugEnabled({ isProd: false, isDev: true, search: '', storageFlag: null, env: { NODE_ENV: 'development' } }),
    true
  );
  // Production + URL query ?debug_syllabus=1 -> enabled
  assert.equal(
    isSyllabusDebugEnabled({ isProd: true, isDev: false, search: '?tab=syllabus&debug_syllabus=1', storageFlag: null, env: { NODE_ENV: 'production' } }),
    true
  );
  // Production + localStorage debug_syllabus=1 -> enabled
  assert.equal(
    isSyllabusDebugEnabled({ isProd: true, isDev: false, search: '', storageFlag: '1', env: { NODE_ENV: 'production' } }),
    true
  );
  // Server production + queryDebug=1 -> enabled
  assert.equal(
    isSyllabusDebugEnabled({ queryDebug: '1', search: '', storageFlag: null, env: { NODE_ENV: 'production' } }),
    true
  );
  // Server production + DEBUG_SYLLABUS=1 -> enabled
  assert.equal(
    isSyllabusDebugEnabled({ search: '', storageFlag: null, env: { NODE_ENV: 'production', DEBUG_SYLLABUS: '1' } }),
    true
  );
  // Server production default -> disabled
  assert.equal(
    isSyllabusDebugEnabled({ search: '', storageFlag: null, env: { NODE_ENV: 'production' } }),
    false
  );
});

test('diagnostic payload sanitizer redacts JWT tokens, passwords, emails, cookies, and secrets', () => {
  const sampleJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJ1c3JfMSJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  const sanitized = sanitizeDiagPayload({
    userId: 'usr_123',
    plansCount: 2,
    token: sampleJwt,
    password: 'super-secret-password',
    email: 'student@example.com',
    cookie: 'auth_token=abc',
    authorization: `Bearer ${sampleJwt}`,
    nested: {
      jwtSecret: 'my_secret',
      message: `Contact student@example.com with token ${sampleJwt}`,
    },
  });

  assert.equal(sanitized.userId, 'usr_123');
  assert.equal(sanitized.plansCount, 2);
  assert.equal(sanitized.token, '[REDACTED]');
  assert.equal(sanitized.password, '[REDACTED]');
  assert.equal(sanitized.email, '[REDACTED]');
  assert.equal(sanitized.cookie, '[REDACTED]');
  assert.equal(sanitized.authorization, '[REDACTED]');
  assert.equal(sanitized.nested.jwtSecret, '[REDACTED]');
  assert.equal(sanitized.nested.message.includes('student@example.com'), false);
  assert.equal(sanitized.nested.message.includes('eyJhbGci'), false);
  assert.ok(sanitized.nested.message.includes('[REDACTED_EMAIL]'));
  assert.ok(sanitized.nested.message.includes('[REDACTED_TOKEN]'));

  // Verify emitSyllabusDiagLog does NOT call console.info in production by default
  const origInfo = console.info;
  let called = 0;
  console.info = () => {
    called += 1;
  };
  try {
    const emitted = emitSyllabusDiagLog(
      '[SyllabusDiag]',
      { userId: 'usr_1', plansCount: 1 },
      { isProd: true, isDev: false, search: '', storageFlag: null, env: { NODE_ENV: 'production' } }
    );
    assert.equal(emitted, false);
    assert.equal(called, 0);
  } finally {
    console.info = origInfo;
  }
});

test('no deprecated Mongoose { new: true } options remain across server/ and api/', () => {
  const files = [
    ...collectFilesRecursively(path.join(ROOT, 'api')),
    ...collectFilesRecursively(path.join(ROOT, 'server')),
  ].filter((f) => f.endsWith('.ts'));

  const offending: string[] = [];
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (/\bnew\s*:\s*true\b/.test(lines[i])) {
        offending.push(`${path.relative(ROOT, filePath)}:${i + 1}`);
      }
    }
  }
  assert.deepEqual(offending, [], `Deprecated Mongoose { new: true } found in: ${offending.join(', ')}`);
});

test('Express securityHeadersMiddleware sets baseline headers and environment-appropriate CSP', () => {
  const prodHeaders = getBaselineSecurityHeaders(true);
  assert.equal(prodHeaders['X-Content-Type-Options'], 'nosniff');
  assert.equal(prodHeaders['X-Frame-Options'], 'SAMEORIGIN');
  assert.equal(prodHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.ok(prodHeaders['Content-Security-Policy'].includes("frame-ancestors 'self'"));

  const devCsp = buildContentSecurityPolicy(false);
  assert.ok(devCsp.includes('ws: wss:'), 'Dev CSP must allow Vite HMR WebSockets');
  assert.equal(devCsp.includes("frame-ancestors 'self'"), false, 'Dev CSP allows preview iframe embedding');

  const prevNodeEnv = process.env.NODE_ENV;
  const prevCspHeader = process.env.CSP_HEADER_VALUE;
  try {
    process.env.NODE_ENV = 'development';
    process.env.CSP_HEADER_VALUE = "frame-ancestors 'self' https://aistudio.google.com;";
    const appliedPreviewDoc: Record<string, string> = {};
    let devNextCalled = false;
    securityHeadersMiddleware(
      { path: '/' } as any,
      {
        setHeader(name: string, value: string) {
          appliedPreviewDoc[name] = value;
        },
      } as any,
      () => {
        devNextCalled = true;
      }
    );
    assert.equal(devNextCalled, true);
    assert.equal(appliedPreviewDoc['X-Content-Type-Options'], 'nosniff');
    assert.equal(appliedPreviewDoc['X-Frame-Options'], undefined, 'Dev preview document omits X-Frame-Options for iframe embedding');
    assert.equal(appliedPreviewDoc['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.ok(appliedPreviewDoc['Content-Security-Policy'].includes("default-src 'self'"));

    const appliedDevApi: Record<string, string> = {};
    securityHeadersMiddleware(
      { path: '/api/auth/me' } as any,
      {
        setHeader(name: string, value: string) {
          appliedDevApi[name] = value;
        },
      } as any,
      () => {}
    );
    assert.equal(appliedDevApi['X-Frame-Options'], 'SAMEORIGIN');

    process.env.NODE_ENV = 'production';
    const appliedProd: Record<string, string> = {};
    let prodNextCalled = false;
    securityHeadersMiddleware(
      { path: '/' } as any,
      {
        setHeader(name: string, value: string) {
          appliedProd[name] = value;
        },
      } as any,
      () => {
        prodNextCalled = true;
      }
    );
    assert.equal(prodNextCalled, true);
    assert.equal(appliedProd['X-Content-Type-Options'], 'nosniff');
    assert.equal(appliedProd['X-Frame-Options'], 'SAMEORIGIN');
    assert.equal(appliedProd['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.ok(appliedProd['Content-Security-Policy'].includes("frame-ancestors 'self'"));
    assert.ok(appliedProd['Strict-Transport-Security'].includes('max-age='));
  } finally {
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
    if (prevCspHeader === undefined) {
      delete process.env.CSP_HEADER_VALUE;
    } else {
      process.env.CSP_HEADER_VALUE = prevCspHeader;
    }
  }
});
