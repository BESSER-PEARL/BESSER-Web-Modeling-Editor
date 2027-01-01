/**
 * The file name the server chose, from a `Content-Disposition` header, or null when it gives none.
 * `filename*` (RFC 6266) goes first: a name outside ASCII stands only there in full.
 */
export function filenameFromContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const encoded = header.match(/filename\*=UTF-8''([^;\s]+)/i);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1]);
    } catch {
      // Not valid percent-encoding: the plain name is still there.
    }
  }
  for (const pattern of [/filename="([^"]+)"/, /filename=([^;\s]+)/]) {
    const match = header.match(pattern);
    if (match) return match[1];
  }
  return null;
}
