import * as cheerio from 'cheerio';

export const MAX_HTML_PARSE_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_HTML_NESTING_DEPTH = 256;
export const MAX_HTML_TAG_COUNT = 50_000;

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

/**
 * Replaces unpaired UTF-16 surrogates with U+FFFD to avoid parser edge cases
 * (mitigates parse5 GHSA-wp8c-jm64-5g84).
 */
export function sanitizeUnpairedSurrogates(input: string): string {
  let result = '';
  let changed = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        result += input[i] + input[i + 1];
        i++;
      } else {
        result += '\uFFFD';
        changed = true;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      result += '\uFFFD';
      changed = true;
    } else {
      result += input[i];
    }
  }
  return changed ? result : input;
}

/**
 * O(n) single-pass guard rejecting absurdly large, wide, or deeply nested HTML
 * documents before invoking cheerio/parse5/domutils (mitigates stack-overflow
 * and quadratic CPU advisories).
 */
export function validateHtmlComplexity(html: string): void {
  const bytes = Buffer.byteLength(html, 'utf8');
  if (bytes > MAX_HTML_PARSE_BYTES) {
    throw new Error(`HTML payload (${bytes} bytes) exceeds safe parse limit (${MAX_HTML_PARSE_BYTES} bytes)`);
  }

  let depth = 0;
  let tagCount = 0;
  let i = 0;
  const len = html.length;
  let lowerHtml: string | null = null;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;

    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    const nextChar = html.charCodeAt(lt + 1);
    // Doctype, processing instruction, CDATA
    if (nextChar === 33 /* ! */ || nextChar === 63 /* ? */) {
      const gt = html.indexOf('>', lt + 2);
      i = gt === -1 ? len : gt + 1;
      continue;
    }

    const isClose = nextChar === 47 /* / */;
    let pos = lt + (isClose ? 2 : 1);
    let nameStart = pos;
    while (pos < len) {
      const c = html.charCodeAt(pos);
      const isNameChar =
        (c >= 65 && c <= 90) ||
        (c >= 97 && c <= 122) ||
        (c >= 48 && c <= 57) ||
        c === 45 ||
        c === 58 ||
        c === 95;
      if (!isNameChar) break;
      pos++;
    }
    if (pos === nameStart) {
      i = lt + 1;
      continue;
    }

    const tagName = html.slice(nameStart, pos).toLowerCase();
    // Skip to closing '>' respecting quoted attribute values
    let quote = 0;
    let gt = pos;
    while (gt < len) {
      const c = html.charCodeAt(gt);
      if (quote !== 0) {
        if (c === quote) quote = 0;
      } else if (c === 34 || c === 39) {
        quote = c;
      } else if (c === 62 /* > */) {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    if (isClose) {
      if (depth > 0) depth--;
      i = gt + 1;
      continue;
    }

    tagCount++;
    if (tagCount > MAX_HTML_TAG_COUNT) {
      throw new Error(`HTML tag count exceeds safe parse limit (${MAX_HTML_TAG_COUNT})`);
    }

    const selfClosing = html.charCodeAt(gt - 1) === 47 /* / */ || VOID_TAGS.has(tagName);
    if (!selfClosing) {
      depth++;
      if (depth > MAX_HTML_NESTING_DEPTH) {
        throw new Error(`HTML nesting depth exceeds safe parse limit (${MAX_HTML_NESTING_DEPTH})`);
      }
    }

    // Skip raw text content inside <script> and <style> so '<' in JS/CSS isn't counted as tags
    if (!selfClosing && (tagName === 'script' || tagName === 'style')) {
      const closeToken = `</${tagName}`;
      if (lowerHtml === null) lowerHtml = html.toLowerCase();
      const closeIdx = lowerHtml.indexOf(closeToken, gt + 1);
      if (closeIdx === -1) break;
      i = closeIdx;
      continue;
    }

    i = gt + 1;
  }
}

export function loadSafeHtml(rawHtml: string): cheerio.CheerioAPI {
  validateHtmlComplexity(rawHtml);
  const sanitized = sanitizeUnpairedSurrogates(rawHtml);
  return cheerio.load(sanitized);
}
