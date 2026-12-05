import type { Request, Response, NextFunction } from 'express';

/**
 * Builds an application-compatible Content-Security-Policy header value.
 * Preserves support for:
 * - Google Identity Services (accounts.google.com, apis.google.com, googleusercontent.com)
 * - Google Fonts (fonts.googleapis.com, fonts.gstatic.com)
 * - Workbox PWA Service Worker (storage.googleapis.com, worker-src 'self' blob:)
 * - Inline theme/SW bootstrap scripts & Tailwind/Recharts/Motion inline styles
 * - Local Vite dev HMR & AI Studio preview iframe in non-production environments
 */
export function buildContentSecurityPolicy(isProduction: boolean): string {
  const connectSources = [
    "'self'",
    'https://accounts.google.com',
    'https://fonts.googleapis.com',
    'https://fonts.gstatic.com',
    'https://storage.googleapis.com',
  ];

  if (!isProduction) {
    connectSources.push('ws:', 'wss:', 'http://localhost:*', 'http://127.0.0.1:*');
  }

  const isEmbeddedPreview = !isProduction && Boolean(process.env.CSP_HEADER_VALUE);
  const scriptSources = [
    "'self'",
    "'unsafe-inline'",
    'https://accounts.google.com',
    'https://apis.google.com',
    'https://storage.googleapis.com',
  ];
  const imgSources = [
    "'self'",
    'data:',
    'blob:',
    'https://*.googleusercontent.com',
    'https://accounts.google.com',
  ];
  if (isEmbeddedPreview) {
    scriptSources.push('https://cdn.jsdelivr.net');
    imgSources.push('https://fonts.gstatic.com');
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    `img-src ${imgSources.join(' ')}`,
    `connect-src ${connectSources.join(' ')}`,
    "frame-src 'self' https://accounts.google.com",
    "worker-src 'self' blob:",
    "media-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  if (isProduction) {
    directives.push("frame-ancestors 'self'");
  }

  return directives.join('; ');
}

export function getBaselineSecurityHeaders(isProduction: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': buildContentSecurityPolicy(isProduction),
  };

  if (isProduction) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  return headers;
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  const isProduction = process.env.NODE_ENV === 'production';
  const headers = getBaselineSecurityHeaders(isProduction);
  const reqPath = typeof req?.path === 'string' ? req.path : typeof req?.url === 'string' ? req.url : '';
  const isApiRequest = reqPath.startsWith('/api');
  // In non-production embedded preview environments (where frame-ancestors is explicitly managed via
  // CSP_HEADER_VALUE), omit X-Frame-Options on non-API document responses so the preview iframe loads.
  if (!isProduction && !isApiRequest && Boolean(process.env.CSP_HEADER_VALUE)) {
    delete headers['X-Frame-Options'];
  }
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
  next();
}
