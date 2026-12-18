export function sanitizeUntrustedText(raw: string, maxLength = 2000): string {
  if (!raw) return '';
  // Strip invisible zero-width and bidirectional override characters
  const stripped = raw.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
  // Prevent closing delimiter breakout inside prompt context
  const escaped = stripped.replace(/<\/?untrusted_data[^>]*>/gi, '[REDACTED_TAG]');
  if (escaped.length <= maxLength) return escaped;
  return `${escaped.slice(0, maxLength)}...[truncated]`;
}

export function wrapUntrustedData(source: string, content: unknown): string {
  const text =
    typeof content === 'string' ? content : JSON.stringify(content ?? {});
  const safe = sanitizeUntrustedText(text);
  return `<untrusted_data source="${source}">\n${safe}\n</untrusted_data>`;
}
