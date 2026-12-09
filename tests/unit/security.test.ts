import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkRateLimit,
  resetRateLimiter,
  safeEvaluateExpression,
  sanitizeErrorMessage,
  validateSafeExternalUrl,
} from '@/lib/agent/security';

describe('safeEvaluateExpression', () => {
  it('respects operator precedence and parentheses', () => {
    expect(safeEvaluateExpression('2 + 3 * 4')).toBe(14);
    expect(safeEvaluateExpression('(2 + 3) * 4')).toBe(20);
    expect(safeEvaluateExpression('100 - 20 / 4 + 3 % 2')).toBe(96);
    expect(safeEvaluateExpression('((10 + 5) * 2) / (3 + 2)')).toBe(6);
  });

  it('supports unary operators, decimals, and modulo', () => {
    expect(safeEvaluateExpression('-5 + 2.5 * 4')).toBe(5);
    expect(safeEvaluateExpression('-(3 + 4) * 2')).toBe(-14);
    expect(safeEvaluateExpression('+12.5 - 0.5')).toBe(12);
    expect(safeEvaluateExpression('17 % 5')).toBe(2);
  });

  it('throws clear errors on division or modulo by zero', () => {
    expect(() => safeEvaluateExpression('10 / 0')).toThrow(/Division by zero/i);
    expect(() => safeEvaluateExpression('10 / (5 - 5)')).toThrow(/Division by zero/i);
    expect(() => safeEvaluateExpression('10 % 0')).toThrow(/Modulo by zero/i);
  });

  it('rejects invalid syntax, excessive depth/length, and empty expressions', () => {
    expect(() => safeEvaluateExpression(10 as unknown as string)).toThrow(/string/i);
    expect(() => safeEvaluateExpression('')).toThrow(/empty/i);
    expect(() => safeEvaluateExpression('   ')).toThrow(/empty/i);
    expect(() => safeEvaluateExpression('1+'.repeat(300))).toThrow(/maximum length/i);
    expect(() => safeEvaluateExpression('9'.repeat(320))).toThrow(/out of range/i);
    expect(() => safeEvaluateExpression(`${'9'.repeat(200)} * ${'9'.repeat(120)}`)).toThrow(
      /non-finite/i,
    );
    expect(() => safeEvaluateExpression('(2 + 3')).toThrow(/parenthesis/i);
    expect(() => safeEvaluateExpression('2 3')).toThrow(/trailing/i);
    expect(() => safeEvaluateExpression('1.2.3')).toThrow(/Invalid numeric/i);
    expect(() => safeEvaluateExpression('1.')).toThrow(/Malformed decimal/i);
    expect(() => safeEvaluateExpression('1e999')).toThrow(/Disallowed/i);
    expect(() => safeEvaluateExpression(`${'('.repeat(70)}1${')'.repeat(70)}`)).toThrow(
      /nesting depth/i,
    );
    expect(() => safeEvaluateExpression('1 + * 2')).toThrow(/Unexpected token/i);
    expect(() => safeEvaluateExpression('1 +')).toThrow(/Unexpected end/i);
  });

  it('rejects malicious code strings and arbitrary identifiers', () => {
    expect(() => safeEvaluateExpression('process.exit()')).toThrow(/Disallowed/i);
    expect(() => safeEvaluateExpression("require('fs')")).toThrow(/Disallowed/i);
    expect(() => safeEvaluateExpression('1; process.exit(1)')).toThrow(/Disallowed/i);
    expect(() => safeEvaluateExpression('Math.pow(2, 10)')).toThrow(/Disallowed/i);
    expect(() => safeEvaluateExpression('eval("2+2")')).toThrow(/Disallowed/i);
    expect(() => safeEvaluateExpression('globalThis.fetch')).toThrow(/Disallowed/i);
  });
});

describe('validateSafeExternalUrl', () => {
  it('allows valid public HTTPS URLs', () => {
    expect(validateSafeExternalUrl('https://en.wikipedia.org/wiki/Artificial_intelligence')).toBe(
      'https://en.wikipedia.org/wiki/Artificial_intelligence'
    );
    expect(validateSafeExternalUrl('https://docs.python.org/3/library/asyncio.html')).toBe(
      'https://docs.python.org/3/library/asyncio.html'
    );
  });

  it('blocks localhost, loopback, metadata, and RFC1918 private addresses', () => {
    const blockedUrls = [
      'https://localhost/admin',
      'https://sub.localhost/api',
      'https://127.0.0.1/status',
      'https://127.10.20.30/health',
      'https://[::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.5/internal',
      'https://172.16.0.1/panel',
      'https://172.31.255.255/panel',
      'https://192.168.1.1/router',
      'https://192.0.2.1/test-net-1',
      'https://198.18.0.1/benchmark',
      'https://198.51.100.1/test-net-2',
      'https://203.0.113.1/test-net-3',
      'https://100.64.0.1/cgnat',
      'https://224.0.0.1/multicast',
      'https://0.0.0.0/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://app.internal/admin',
      'https://redis/keys',
      'https://2130706433/',
      'https://0177.0.0.1/',
      'https://0x7f.0.0.1/',
      'https://0x7f.0x00.0x00.0x01/',
      'https://./path',
      'https://[::]/',
      'https://[fe80::1]/',
      'https://[fd12::1]/',
      'https://[ff02::1]/',
      'https://[::ffff:7f00:1]/',
      'https://[::ffff:0:0:1]/',
      'https://[::ffff:not-an-ip]/',
      'https://[64:ff9b::1]/',
      'https://[100::1]/',
      'https://[2001:0::1]/',
    ];

    for (const url of blockedUrls) {
      expect(() => validateSafeExternalUrl(url), `Expected ${url} to be blocked`).toThrow();
    }

    expect(() => validateSafeExternalUrl(123 as unknown as string)).toThrow(/string/i);
    expect(() => validateSafeExternalUrl('')).toThrow(/non-empty/i);
    expect(() => validateSafeExternalUrl(`https://example.com/${'x'.repeat(2050)}`)).toThrow(
      /2048/,
    );
    expect(validateSafeExternalUrl('https://8.8.8.8/dns')).toBe('https://8.8.8.8/dns');
    expect(validateSafeExternalUrl('https://[::ffff:8.8.8.8]/')).toContain('::ffff:808:808');
    expect(validateSafeExternalUrl('https://[2001:4860:4860::8888]/dns')).toContain(
      '2001:4860:4860::8888',
    );
  });

  it('blocks non-HTTPS schemes, embedded credentials, and non-443 ports', () => {
    const invalidTransportUrls = [
      'http://en.wikipedia.org/wiki/Artificial_intelligence',
      'http://localhost:3000',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/plain;base64,SGVsbG8=',
      'ftp://example.com/resource',
      'https://user:pass@example.com/secret',
      'https://example.com:8443/api',
      'not-a-url',
    ];

    for (const url of invalidTransportUrls) {
      expect(() => validateSafeExternalUrl(url), `Expected ${url} to be blocked`).toThrow();
    }
  });
});

describe('checkRateLimit', () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  it('allows requests up to the configured limit and blocks overflow', () => {
    const now = 1_700_000_000_000;
    for (let i = 0; i < 15; i += 1) {
      const res = checkRateLimit('client-a', { now: now + i * 100 });
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(15 - (i + 1));
    }

    const blocked = checkRateLimit('client-a', { now: now + 2000 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(checkRateLimit('   ', { now }).allowed).toBe(true);
  });

  it('allows new requests once the sliding window expires', () => {
    const start = 1_700_000_000_000;
    for (let i = 0; i < 15; i += 1) {
      expect(checkRateLimit('client-b', { now: start }).allowed).toBe(true);
    }
    expect(checkRateLimit('client-b', { now: start + 10_000 }).allowed).toBe(false);

    const afterWindow = checkRateLimit('client-b', { now: start + 61_000 });
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.remaining).toBe(14);
  });

  it('bounds map entries to prevent unbounded memory growth', () => {
    const now = 1_700_000_000_000;
    for (let i = 0; i < 20; i += 1) {
      const res = checkRateLimit(`client-${i}`, { maxEntries: 5, maxRequests: 2, now: now + i });
      expect(res.allowed).toBe(true);
    }
    // Oldest client-0 was evicted so it should get a fresh full quota
    const rechecked = checkRateLimit('client-0', { maxEntries: 5, maxRequests: 2, now: now + 25 });
    expect(rechecked.allowed).toBe(true);
    expect(rechecked.remaining).toBe(1);

    // Expired entries are evicted first before LRU eviction when map hits capacity
    resetRateLimiter();
    expect(checkRateLimit('stale-client', { maxEntries: 2, windowMs: 1000, now: 1000 }).allowed).toBe(true);
    expect(checkRateLimit('fresh-client', { maxEntries: 2, windowMs: 1000, now: 2500 }).allowed).toBe(true);
    expect(checkRateLimit('', { maxEntries: 2, windowMs: 1000, now: 2600 }).allowed).toBe(true);
  });
});

describe('sanitizeErrorMessage', () => {
  it('redacts leaked API keys, tokens, and handles non-Error values', () => {
    const err = new Error(
      'Upstream failed with key AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz and Bearer secret.jwt.token api_key=mysecret123',
    );
    const cleaned = sanitizeErrorMessage(err);
    expect(cleaned).not.toContain('AIzaSy');
    expect(cleaned).not.toContain('secret.jwt.token');
    expect(cleaned).not.toContain('mysecret123');
    expect(cleaned).toContain('[REDACTED_KEY]');
    expect(cleaned).toContain('Bearer [REDACTED]');
    expect(cleaned).toContain('api_key=[REDACTED]');

    expect(sanitizeErrorMessage(null)).toBe('Unknown error');
    expect(sanitizeErrorMessage('Plain text error')).toBe('Plain text error');
  });
});

describe('default rate limit and URL edge cases', () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  it('uses default rate limit options and validates IPv6 zone IDs and trailing dots', () => {
    const res = checkRateLimit('default-opts-client');
    expect(res.allowed).toBe(true);
    expect(res.limit).toBe(15);

    expect(() => validateSafeExternalUrl('https://[fe80::1%25eth0]/')).toThrow();
    expect(validateSafeExternalUrl('HTTPS://EXAMPLE.COM./docs')).toBe('https://example.com./docs');
  });
});
