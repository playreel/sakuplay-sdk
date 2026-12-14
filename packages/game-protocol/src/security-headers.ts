export function securityHeaders(webOrigin: string): Record<string, string> {
  return {
    'content-security-policy': `default-src 'self'; connect-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors ${webOrigin}`,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  };
}
