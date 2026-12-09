const BLOCKED_EXACT_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'host.docker.internal',
  'gateway.docker.internal',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
  '.lan',
  '.intranet',
];

function isPrivateOrReservedIpv4(octets: number[]): boolean {
  if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return true;
  }

  const [a, b, c] = octets;

  // 0.0.0.0/8 (current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-local / Cloud instance metadata)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918 private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.168.0.0/16 (RFC1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Network benchmark tests)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (Multicast) and 240.0.0.0/4 (Reserved / Broadcast)
  if (a >= 224) return true;

  return false;
}

function parseDottedIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    // Reject leading zero octal ambiguity (e.g. 0177)
    if (part.length > 1 && part.startsWith('0')) return null;
    const val = Number(part);
    if (val < 0 || val > 255) return null;
    octets.push(val);
  }
  return octets;
}

function isBlockedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;

  // Strip zone identifier if present (e.g., fe80::1%eth0)
  const clean = host.split('%')[0] ?? host;

  // Unspecified (::) or Loopback (::1)
  if (clean === '::' || clean === '::1' || clean === '0:0:0:0:0:0:0:0' || clean === '0:0:0:0:0:0:0:1') {
    return true;
  }

  // IPv4-mapped IPv6: ::ffff:a.b.c.d or ::ffff:xxxx:yyyy
  if (clean.startsWith('::ffff:')) {
    const suffix = clean.slice('::ffff:'.length);
    const dotted = parseDottedIpv4(suffix);
    if (dotted) {
      return isPrivateOrReservedIpv4(dotted);
    }
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(suffix);
    if (hexMatch) {
      const high = Number.parseInt(hexMatch[1], 16);
      const low = Number.parseInt(hexMatch[2], 16);
      const octets = [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff];
      return isPrivateOrReservedIpv4(octets);
    }
    return true;
  }

  // Unique local addresses (fc00::/7 -> fc.. or fd..)
  if (/^f[cd][0-9a-f]{0,2}:/.test(clean)) {
    return true;
  }

  // Link-local addresses (fe80::/10 -> fe80..febf)
  if (/^fe[89ab][0-9a-f]:/.test(clean)) {
    return true;
  }

  // Multicast (ff00::/8)
  if (clean.startsWith('ff')) {
    return true;
  }

  return false;
}

/**
 * Validates that a URL is strictly HTTPS and resolves syntactically to a public internet host.
 * Protects against SSRF targeting localhost, loopback, link-local metadata, RFC1918 networks,
 * IPv6 private ranges, obfuscated numeric IPs, and non-HTTPS schemes.
 */
export function validateSafeExternalUrl(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new Error('URL must be a string.');
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('URL must be non-empty and at most 2048 characters.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL syntax.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`Blocked insecure or unsupported protocol "${parsed.protocol}". Only https: is allowed.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed.');
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    throw new Error(`Blocked non-standard port "${parsed.port}". Only standard HTTPS port 443 is allowed.`);
  }

  const normalizedHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!normalizedHost) {
    throw new Error('URL hostname is missing.');
  }

  if (BLOCKED_EXACT_HOSTNAMES.has(normalizedHost)) {
    throw new Error(`Blocked internal/restricted hostname "${normalizedHost}".`);
  }

  if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix))) {
    throw new Error(`Blocked private domain suffix in hostname "${normalizedHost}".`);
  }

  // Check IPv6 literal
  if (normalizedHost.startsWith('[') || normalizedHost.includes(':')) {
    if (isBlockedIpv6(normalizedHost)) {
      throw new Error(`Blocked private or loopback IPv6 address "${normalizedHost}".`);
    }
    return parsed.toString();
  }

  // Reject single-label non-IP hostnames (e.g., "redis", "internal-db", "2130706433", "0x7f000001")
  if (!normalizedHost.includes('.')) {
    throw new Error(`Blocked non-FQDN or obfuscated hostname "${normalizedHost}".`);
  }

  // Check IPv4 dotted literal
  const ipv4Octets = parseDottedIpv4(normalizedHost);
  if (ipv4Octets) {
    if (isPrivateOrReservedIpv4(ipv4Octets)) {
      throw new Error(`Blocked private, loopback, or reserved IPv4 address "${normalizedHost}".`);
    }
    return parsed.toString();
  }

  // Reject mixed numeric/hex/octal IPv4 obfuscations where all segments look numeric
  const labels = normalizedHost.split('.');
  if (labels.length === 4 && labels.every((l) => /^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(l))) {
    throw new Error(`Blocked obfuscated IP literal "${normalizedHost}".`);
  }

  // Validate TLD isn't purely numeric
  const tld = labels[labels.length - 1];
  if (!tld || /^\d+$/.test(tld)) {
    throw new Error(`Invalid top-level domain in hostname "${normalizedHost}".`);
  }

  return parsed.toString();
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'operator'; value: '+' | '-' | '*' | '/' | '%' }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenizeArithmetic(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (ch === undefined) break;

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }

    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length) {
        const cur = expr[i];
        if (cur === undefined) break;
        if (cur >= '0' && cur <= '9') {
          numStr += cur;
          i += 1;
        } else if (cur === '.') {
          dotCount += 1;
          if (dotCount > 1) {
            throw new Error(`Invalid numeric literal near "${numStr}."`);
          }
          numStr += cur;
          i += 1;
        } else {
          break;
        }
      }

      if (numStr === '.' || numStr.endsWith('.')) {
        throw new Error(`Malformed decimal number "${numStr}"`);
      }

      const value = Number(numStr);
      if (!Number.isFinite(value)) {
        throw new Error(`Numeric literal out of range: "${numStr}"`);
      }
      tokens.push({ type: 'number', value });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%') {
      tokens.push({ type: 'operator', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    throw new Error(`Disallowed character "${ch}" in arithmetic expression.`);
  }

  return tokens;
}

const MAX_EXPRESSION_LENGTH = 256;
const MAX_PARSER_DEPTH = 64;

/**
 * Pure TypeScript recursive-descent arithmetic evaluator supporting +, -, *, /, %,
 * parentheses, unary +/-, and decimal numbers only. Never calls eval or Function.
 */
export function safeEvaluateExpression(expr: string): number {
  if (typeof expr !== 'string') {
    throw new Error('Expression must be a string.');
  }

  const trimmed = expr.trim();
  if (!trimmed) {
    throw new Error('Expression cannot be empty.');
  }
  if (trimmed.length > MAX_EXPRESSION_LENGTH) {
    throw new Error(`Expression exceeds maximum length of ${MAX_EXPRESSION_LENGTH} characters.`);
  }

  const tokens = tokenizeArithmetic(trimmed);
  if (tokens.length === 0) {
    throw new Error('Expression contains no evaluable tokens.');
  }

  let cursor = 0;

  function peek(): Token | undefined {
    return tokens[cursor];
  }

  function consume(): Token {
    const token = tokens[cursor];
    if (!token) {
      throw new Error('Unexpected end of expression.');
    }
    cursor += 1;
    return token;
  }

  function parseExpression(depth: number): number {
    if (depth > MAX_PARSER_DEPTH) {
      throw new Error('Expression exceeds maximum nesting depth.');
    }
    let left = parseTerm(depth + 1);

    while (true) {
      const next = peek();
      if (next?.type === 'operator' && (next.value === '+' || next.value === '-')) {
        consume();
        const right = parseTerm(depth + 1);
        left = next.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }

    return left;
  }

  function parseTerm(depth: number): number {
    if (depth > MAX_PARSER_DEPTH) {
      throw new Error('Expression exceeds maximum nesting depth.');
    }
    let left = parseUnary(depth + 1);

    while (true) {
      const next = peek();
      if (next?.type === 'operator' && (next.value === '*' || next.value === '/' || next.value === '%')) {
        consume();
        const right = parseUnary(depth + 1);
        if (next.value === '*') {
          left = left * right;
        } else if (next.value === '/') {
          if (right === 0) {
            throw new Error('Division by zero is not allowed.');
          }
          left = left / right;
        } else {
          if (right === 0) {
            throw new Error('Modulo by zero is not allowed.');
          }
          left = left % right;
        }
      } else {
        break;
      }
    }

    return left;
  }

  function parseUnary(depth: number): number {
    if (depth > MAX_PARSER_DEPTH) {
      throw new Error('Expression exceeds maximum nesting depth.');
    }
    const next = peek();
    if (next?.type === 'operator' && (next.value === '+' || next.value === '-')) {
      consume();
      const operand = parseUnary(depth + 1);
      return next.value === '-' ? -operand : operand;
    }
    return parsePrimary(depth + 1);
  }

  function parsePrimary(depth: number): number {
    if (depth > MAX_PARSER_DEPTH) {
      throw new Error('Expression exceeds maximum nesting depth.');
    }
    const next = peek();
    if (!next) {
      throw new Error('Unexpected end of expression; expected number or "(".');
    }

    if (next.type === 'number') {
      consume();
      return next.value;
    }

    if (next.type === 'lparen') {
      consume();
      const inner = parseExpression(depth + 1);
      const closing = peek();
      if (closing?.type !== 'rparen') {
        throw new Error('Missing closing parenthesis ")".');
      }
      consume();
      return inner;
    }

    throw new Error(`Unexpected token "${next.type}" in expression.`);
  }

  const result = parseExpression(0);

  if (cursor < tokens.length) {
    throw new Error('Unexpected trailing tokens in arithmetic expression.');
  }

  if (!Number.isFinite(result)) {
    throw new Error('Evaluation resulted in a non-finite number.');
  }

  return result;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
  resetAt: number;
}

export interface RateLimitOptions {
  maxRequests?: number;
  windowMs?: number;
  maxEntries?: number;
  now?: number;
}

const DEFAULT_MAX_REQUESTS = 15;
const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 1000;

const rateLimitStore = new Map<string, number[]>();

/**
 * Bounded in-memory sliding-window rate limiter.
 * Caps total tracked client keys to avoid unbounded heap growth.
 */
export function checkRateLimit(clientId: string, options: RateLimitOptions = {}): RateLimitResult {
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_REQUESTS;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const now = options.now ?? Date.now();

  const normalizedKey = (clientId || 'anonymous').trim().slice(0, 128) || 'anonymous';
  const windowStart = now - windowMs;

  const existing = rateLimitStore.get(normalizedKey) ?? [];
  const activeTimestamps = existing.filter((ts) => ts > windowStart);

  if (!rateLimitStore.has(normalizedKey) && rateLimitStore.size >= maxEntries) {
    // Evict expired entries first
    for (const [key, timestamps] of rateLimitStore.entries()) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= windowStart) {
        rateLimitStore.delete(key);
      }
    }
    // If still at capacity, evict oldest entry in insertion/LRU order
    while (rateLimitStore.size >= maxEntries) {
      const oldestKey = rateLimitStore.keys().next().value;
      if (oldestKey === undefined) break;
      rateLimitStore.delete(oldestKey);
    }
  }

  if (activeTimestamps.length >= maxRequests) {
    const oldestActive = activeTimestamps[0] ?? now;
    const resetAt = oldestActive + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    rateLimitStore.delete(normalizedKey);
    rateLimitStore.set(normalizedKey, activeTimestamps);
    return {
      allowed: false,
      remaining: 0,
      limit: maxRequests,
      retryAfterSeconds,
      resetAt,
    };
  }

  activeTimestamps.push(now);
  // Refresh LRU position
  rateLimitStore.delete(normalizedKey);
  rateLimitStore.set(normalizedKey, activeTimestamps);

  const oldestActive = activeTimestamps[0] ?? now;
  const resetAt = oldestActive + windowMs;

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - activeTimestamps.length),
    limit: maxRequests,
    retryAfterSeconds: 0,
    resetAt,
  };
}

export function resetRateLimiter(): void {
  rateLimitStore.clear();
}

/**
 * Strips script/style blocks and HTML tags safely via a linear pass and normalizes whitespace.
 */
export function stripHtmlToPlainText(rawHtml: string, maxLength = 4000): string {
  const lower = rawHtml.toLowerCase();
  let cleaned = "";
  let i = 0;

  while (i < rawHtml.length) {
    if (lower.startsWith("<script", i) || lower.startsWith("<style", i)) {
      const isScript = lower.startsWith("<script", i);
      const closeTag = isScript ? "</script>" : "</style>";
      const closeIdx = lower.indexOf(closeTag, i);
      i = closeIdx === -1 ? rawHtml.length : closeIdx + closeTag.length;
      cleaned += " ";
      continue;
    }

    const ch = rawHtml[i] ?? "";
    if (ch === "<") {
      const endTag = rawHtml.indexOf(">", i);
      i = endTag === -1 ? rawHtml.length : endTag + 1;
      cleaned += " ";
      continue;
    }

    cleaned += ch;
    i += 1;
  }

  const decoded = cleaned
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\s+/g, " ")
    .trim();

  return decoded.length > maxLength ? `${decoded.slice(0, maxLength)}...` : decoded;
}

/**
 * Redacts potential API keys or bearer tokens from upstream error strings before surfacing to clients.
 */
export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "Unknown error");
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .slice(0, 300);
}
