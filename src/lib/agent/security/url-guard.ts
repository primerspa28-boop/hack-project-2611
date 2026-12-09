/**
 * SSRF defense utilities validating that external URLs strictly use HTTPS (port 443)
 * and target public, non-reserved internet hosts.
 */

const BLOCKED_EXACT_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "host.docker.internal",
  "gateway.docker.internal",
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
  ".lan",
  ".intranet",
];

/**
 * Returns true if the four IPv4 octets belong to a private, loopback, link-local, or reserved block.
 */
function isPrivateOrReservedIpv4(octets: number[]): boolean {
  const [a = 0, b = 0, c = 0] = octets;

  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

/**
 * Parses a dotted decimal IPv4 literal while rejecting octal leading zeros.
 */
function parseDottedIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const val = Number(part);
    if (val < 0 || val > 255) return null;
    octets.push(val);
  }
  return octets;
}

/**
 * Checks whether an IPv6 literal targets loopback, unique-local, link-local, multicast, or private mapped IPv4.
 */
function isBlockedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;

  const clean = host.split("%")[0] ?? host;
  if (
    clean === "::" ||
    clean === "::1" ||
    clean === "0:0:0:0:0:0:0:0" ||
    clean === "0:0:0:0:0:0:0:1"
  ) {
    return true;
  }

  if (clean.startsWith("::ffff:")) {
    const suffix = clean.slice("::ffff:".length);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(suffix);
    if (hexMatch?.[1] && hexMatch[2]) {
      const high = Number.parseInt(hexMatch[1], 16);
      const low = Number.parseInt(hexMatch[2], 16);
      const octets = [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff];
      return isPrivateOrReservedIpv4(octets);
    }
    return true;
  }

  if (/^f[cd][0-9a-f]{0,2}:/.test(clean)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(clean)) return true;
  if (clean.startsWith("64:ff9b:") || clean.startsWith("100::") || clean.startsWith("2001::")) {
    return true;
  }
  return clean.startsWith("ff");
}

/**
 * Validates that an external URL is strictly HTTPS (port 443) and targets a public host.
 */
export function validateSafeExternalUrl(rawUrl: string): string {
  if (typeof rawUrl !== "string") {
    throw new Error("URL must be a string.");
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error("URL must be non-empty and at most 2048 characters.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid URL syntax.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error(
      `Blocked insecure or unsupported protocol "${parsed.protocol}". Only https: is allowed.`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error("URLs containing embedded credentials are not allowed.");
  }

  if (parsed.port !== "" && parsed.port !== "443") {
    throw new Error(
      `Blocked non-standard port "${parsed.port}". Only standard HTTPS port 443 is allowed.`,
    );
  }

  const normalizedHost = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!normalizedHost) {
    throw new Error("URL hostname is missing.");
  }

  if (BLOCKED_EXACT_HOSTNAMES.has(normalizedHost)) {
    throw new Error(`Blocked internal/restricted hostname "${normalizedHost}".`);
  }

  if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix))) {
    throw new Error(`Blocked private domain suffix in hostname "${normalizedHost}".`);
  }

  if (normalizedHost.startsWith("[") || normalizedHost.includes(":")) {
    if (isBlockedIpv6(normalizedHost)) {
      throw new Error(`Blocked private or loopback IPv6 address "${normalizedHost}".`);
    }
    return parsed.toString();
  }

  if (!normalizedHost.includes(".")) {
    throw new Error(`Blocked non-FQDN or obfuscated hostname "${normalizedHost}".`);
  }

  const ipv4Octets = parseDottedIpv4(normalizedHost);
  if (ipv4Octets && isPrivateOrReservedIpv4(ipv4Octets)) {
    throw new Error(`Blocked private, loopback, or reserved IPv4 address "${normalizedHost}".`);
  }

  return parsed.toString();
}
