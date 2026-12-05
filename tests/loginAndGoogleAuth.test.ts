import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import http from 'node:http';
import {
  GOOGLE_GSI_SCRIPT_ID,
  isGoogleSignInOriginSupported,
  loadGoogleIdentityScript,
  registerGoogleCredentialHandler,
  renderGoogleSignInButton,
  resetGoogleIdentityStateForTests,
} from '../src/utils/googleIdentity.ts';
import { verifyCsrfRequest, csrfProtectionMiddleware } from '../server/middleware/csrfProtection.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { dbService } from '../server/services/dbService.ts';

async function withAuthServer(fn: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', csrfProtectionMiddleware);
  app.use('/api/auth', authRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Google Identity origin check authorizes production domains, blocks iframes & preview origins by default, and honors explicit allowlist', () => {
  assert.equal(
    isGoogleSignInOriginSupported({
      isEmbeddedIframe: false,
      hostname: 'my-tracker.vercel.app',
      origin: 'https://my-tracker.vercel.app',
    }),
    true
  );

  // Embedded iframes must always be skipped (GIS rejects cross-origin iframes)
  assert.equal(
    isGoogleSignInOriginSupported({
      isEmbeddedIframe: true,
      hostname: 'my-tracker.vercel.app',
      origin: 'https://my-tracker.vercel.app',
    }),
    false
  );

  // Local and ephemeral preview origins skipped by default so no 403 GSI console errors occur
  assert.equal(
    isGoogleSignInOriginSupported({
      isEmbeddedIframe: false,
      hostname: 'localhost',
      origin: 'http://localhost:3000',
    }),
    false
  );
  assert.equal(
    isGoogleSignInOriginSupported({
      isEmbeddedIframe: false,
      hostname: 'ais-dev-abc123.asia-southeast1.run.app',
      origin: 'https://ais-dev-abc123.asia-southeast1.run.app',
    }),
    false
  );

  // Explicit allowlist enables authorized dev/staging origin
  assert.equal(
    isGoogleSignInOriginSupported({
      isEmbeddedIframe: false,
      hostname: 'localhost',
      origin: 'http://localhost:3000',
      allowedOriginsCsv: 'http://localhost:3000, https://staging.example.com',
    }),
    true
  );
});

test('Google Identity initializes once across React StrictMode double-mounts and preserves active callback after mount #1 cleanup', () => {
  resetGoogleIdentityStateForTests();
  const prevWindow = (globalThis as any).window;

  let initCallCount = 0;
  let renderCallCount = 0;
  let registeredGsiCallback: ((resp: { credential?: string }) => void) | null = null;

  (globalThis as any).window = {
    google: {
      accounts: {
        id: {
          initialize(opts: { client_id: string; callback: (resp: { credential?: string }) => void }) {
            initCallCount++;
            registeredGsiCallback = opts.callback;
          },
          renderButton(el: any) {
            renderCallCount++;
            el.innerHTML = '<div data-gsi="rendered"></div>';
          },
        },
      },
    },
  };

  try {
    const receivedCredentials: string[] = [];
    const container1 = { innerHTML: '' } as unknown as HTMLElement;
    const container2 = { innerHTML: '' } as unknown as HTMLElement;

    // Simulate React StrictMode mount #1 -> register callback & render button
    const cleanupMount1 = registerGoogleCredentialHandler((cred) => receivedCredentials.push(`m1:${cred}`));
    assert.equal(renderGoogleSignInButton('client-prod-123.apps.googleusercontent.com', container1), true);

    // Simulate React StrictMode mount #2 registering before/after mount #1 cleanup
    const cleanupMount2 = registerGoogleCredentialHandler((cred) => receivedCredentials.push(`m2:${cred}`));
    cleanupMount1(); // Must NOT wipe mount #2's active handler!
    assert.equal(renderGoogleSignInButton('client-prod-123.apps.googleusercontent.com', container2), true);

    // Simulate mode switch remount #3
    assert.equal(renderGoogleSignInButton('client-prod-123.apps.googleusercontent.com', container2), true);

    // initialize() MUST be called strictly ONCE despite 3 renders!
    assert.equal(initCallCount, 1, 'google.accounts.id.initialize() must be called only once');
    assert.equal(renderCallCount, 3, 'renderButton() should render into each active container');

    // Triggering the Google callback MUST still reach mount #2's active handler
    assert.ok(registeredGsiCallback, 'GIS callback must be registered');
    registeredGsiCallback!({ credential: 'fake-google-jwt-token' });
    assert.deepEqual(receivedCredentials, ['m2:fake-google-jwt-token']);

    cleanupMount2();
  } finally {
    (globalThis as any).window = prevWindow;
    resetGoogleIdentityStateForTests();
  }
});

test('loadGoogleIdentityScript deduplicates concurrent script injections into a single script tag', async () => {
  resetGoogleIdentityStateForTests();
  const prevWindow = (globalThis as any).window;
  const prevDocument = (globalThis as any).document;

  const appendedScripts: any[] = [];
  (globalThis as any).window = {};
  (globalThis as any).document = {
    getElementById(id: string) {
      return appendedScripts.find((s) => s.id === id) || null;
    },
    createElement() {
      return { id: '', src: '', async: false, defer: false, onload: null, onerror: null };
    },
    head: {
      appendChild(node: any) {
        appendedScripts.push(node);
        // Simulate script finishing load asynchronously
        setTimeout(() => {
          (globalThis as any).window.google = { accounts: { id: { initialize() {}, renderButton() {} } } };
          node.onload?.();
        }, 5);
      },
    },
  };

  try {
    const [r1, r2, r3] = await Promise.all([
      loadGoogleIdentityScript(),
      loadGoogleIdentityScript(),
      loadGoogleIdentityScript(),
    ]);
    assert.equal(r1, true);
    assert.equal(r2, true);
    assert.equal(r3, true);
    assert.equal(appendedScripts.length, 1, 'Only one GSI script tag may be injected');
    assert.equal(appendedScripts[0].id, GOOGLE_GSI_SCRIPT_ID);
  } finally {
    (globalThis as any).window = prevWindow;
    (globalThis as any).document = prevDocument;
    resetGoogleIdentityStateForTests();
  }
});

test('CSRF protection allows reverse-proxied requests from APP_URL while still blocking foreign origins and cross-site fetch metadata', () => {
  const prevAppUrl = process.env.APP_URL;
  process.env.APP_URL = 'https://ais-dev-preview.asia-southeast1.run.app';
  try {
    const sameAppReq = {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://ais-dev-preview.asia-southeast1.run.app',
        'sec-fetch-site': 'same-origin',
      },
    } as any;
    assert.equal(verifyCsrfRequest(sameAppReq).ok, true);

    const foreignOriginReq = {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://evil-attacker.example',
      },
    } as any;
    assert.equal(verifyCsrfRequest(foreignOriginReq).ok, false);

    const crossSiteMetaReq = {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://ais-dev-preview.asia-southeast1.run.app',
        'sec-fetch-site': 'cross-site',
      },
    } as any;
    assert.equal(verifyCsrfRequest(crossSiteMetaReq).ok, false);
  } finally {
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
  }
});

test('Complete Auth Suite: Register, Login, Remember Me (7d/24h), HttpOnly Cookie Refresh, Google Sign-In verification, Update Password, Logout, and Incognito Login', async () => {
  const email = `auth_full_${Date.now()}@example.com`;
  const googleEmail = `google_full_${Date.now()}@example.com`;
  let registeredUserId = '';
  let googleUserId = '';

  const prevGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  const prevFetch = globalThis.fetch;

  await withAuthServer(async (baseUrl) => {
    try {
      // 1. Register
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'InitialPassword123!', name: 'Full Auth Tester' }),
      });
      assert.equal(regRes.status, 201);
      const regBody: any = await regRes.json();
      assert.equal(regBody.success, true);
      registeredUserId = regBody.user.userId;

      const regCookie = (regRes.headers.get('set-cookie') || '').split(';')[0];
      assert.ok(regCookie.startsWith('auth_token='));

      // 2. Session restoration after refresh (cookie only, no Bearer token)
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: regCookie },
      });
      assert.equal(meRes.status, 200);
      const meBody: any = await meRes.json();
      assert.equal(meBody.authenticated, true);
      assert.equal(meBody.user.userId, registeredUserId);

      // 3. Logout + session revocation
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: regCookie, 'X-Requested-With': 'XMLHttpRequest' },
      });
      assert.equal(logoutRes.status, 200);
      const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: regCookie },
      });
      const meAfterLogoutBody: any = await meAfterLogout.json();
      assert.equal(meAfterLogoutBody.authenticated, false, 'Revoked cookie must not authenticate after logout');

      // 4. Login with Remember Me = false (24h cookie) vs true (7d cookie) — simulates fresh incognito login
      const shortLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'InitialPassword123!', rememberMe: false }),
      });
      assert.equal(shortLoginRes.status, 200);
      const shortSetCookie = shortLoginRes.headers.get('set-cookie') || '';
      assert.ok(shortSetCookie.includes('HttpOnly'), 'Auth cookie must be HttpOnly');
      assert.ok(shortSetCookie.includes('Max-Age=86400'), 'rememberMe=false must set 24h Max-Age');

      const longLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'InitialPassword123!', rememberMe: true }),
      });
      assert.equal(longLoginRes.status, 200);
      const longSetCookie = longLoginRes.headers.get('set-cookie') || '';
      assert.ok(longSetCookie.includes('Max-Age=604800'), 'rememberMe=true must set 7d Max-Age');
      const activeCookie = longSetCookie.split(';')[0];

      // 5. Account & Security -> Update Password
      const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Cookie: activeCookie,
        },
        body: JSON.stringify({
          currentPassword: 'InitialPassword123!',
          newPassword: 'UpdatedPassword456!',
          confirmPassword: 'UpdatedPassword456!',
        }),
      });
      assert.equal(changeRes.status, 200);
      const changeBody: any = await changeRes.json();
      assert.equal(changeBody.success, true);

      // Old password must fail, new password must succeed
      const oldPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'InitialPassword123!' }),
      });
      assert.equal(oldPwLogin.status, 401);

      const newPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'UpdatedPassword456!' }),
      });
      assert.equal(newPwLogin.status, 200);

      // 6. Google Sign-In verification on backend (/api/auth/google)
      process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
      globalThis.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.startsWith('https://oauth2.googleapis.com/tokeninfo?id_token=')) {
          if (url.includes('valid-google-credential')) {
            return new Response(
              JSON.stringify({
                aud: 'test-client-id.apps.googleusercontent.com',
                email: googleEmail,
                email_verified: 'true',
                name: 'Google Verified User',
                exp: String(Math.floor(Date.now() / 1000) + 3600),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error_description: 'Invalid Value' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return prevFetch(input, init);
      }) as typeof fetch;

      // Rejects invalid Google token
      const badGoogleRes = await fetch(`${baseUrl}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ credential: 'invalid-token' }),
      });
      assert.equal(badGoogleRes.status, 401);

      // Accepts valid Google token and issues HttpOnly session cookie
      const goodGoogleRes = await fetch(`${baseUrl}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ credential: 'valid-google-credential' }),
      });
      assert.equal(goodGoogleRes.status, 200);
      const goodGoogleBody: any = await goodGoogleRes.json();
      assert.equal(goodGoogleBody.success, true);
      assert.equal(goodGoogleBody.user.email, googleEmail);
      googleUserId = goodGoogleBody.user.userId;

      const googleCookie = (goodGoogleRes.headers.get('set-cookie') || '').split(';')[0];
      assert.ok(googleCookie.startsWith('auth_token='));
      const googleMe = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: googleCookie } });
      const googleMeBody: any = await googleMe.json();
      assert.equal(googleMeBody.authenticated, true);
      assert.equal(googleMeBody.user.userId, googleUserId);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevGoogleClientId;
      if (registeredUserId) dbService.cascadePruneUserData([registeredUserId, email]);
      if (googleUserId) dbService.cascadePruneUserData([googleUserId, googleEmail]);
    }
  });
});
