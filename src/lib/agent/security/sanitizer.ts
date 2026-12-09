/**
 * Sanitization helpers for untrusted external HTML text and upstream error messages.
 */

/**
 * Strips script/style blocks and HTML tags safely via linear scanning and normalizes whitespace.
 */
export function stripHtmlToPlainText(rawHtml: string, maxLength = 4000): string {
  const lower = rawHtml.toLowerCase();
  let cleaned = "";
  let i = 0;

  while (i < rawHtml.length) {
    if (lower.startsWith("<script", i) || lower.startsWith("<style", i)) {
      const closeTag = lower.startsWith("<script", i) ? "</script>" : "</style>";
      const closeIdx = lower.indexOf(closeTag, i);
      i = closeIdx === -1 ? rawHtml.length : closeIdx + closeTag.length;
      cleaned += " ";
      continue;
    }

    const ch = rawHtml.charAt(i);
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
    .replace(/(api[_-]?key|token|secret)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .slice(0, 300);
}
