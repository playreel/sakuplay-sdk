function parsed(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

export function gameLoaderUrl(gameUrl: string): string {
  const url = new URL(gameUrl);
  url.pathname = new URL('__sakuplay/load', url).pathname;
  return url.href;
}

export function gamePredownloadUrl(gameUrl: string): string {
  const url = new URL(gameUrl);
  url.pathname = new URL('__sakuplay/predownload', url).pathname;
  return url.href;
}

export function isGameLoaderUrl(url: string): boolean {
  return parsed(url)?.pathname.endsWith('/__sakuplay/load') ?? false;
}

export function gameScope(gameOrigin: string, gameId: string): string {
  return `${new URL(gameOrigin).origin}/${gameId}/`;
}

export function isGameUrl(url: string, gameOrigin: string, gameId: string): boolean {
  const target = parsed(url);
  if (!target || (target.protocol !== 'https:' && target.protocol !== 'http:')) return false;
  if (target.username || target.password) return false;
  return `${target.origin}${target.pathname}`.startsWith(gameScope(gameOrigin, gameId));
}

export function isGameMessageSource(url: string, gameOrigin: string, gameId: string): boolean {
  if (isGameUrl(url, gameOrigin, gameId)) return true;
  return parsed(url)?.href === `${new URL(gameOrigin).origin}/`;
}
