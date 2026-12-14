export function blank(text: string): string {
  return text.replace(/[^\n]/g, ' ');
}

export function blankScriptComments(source: string): string {
  let out = '';
  let at = 0;
  while (at < source.length) {
    const char = source[at] ?? '';
    const next = source[at + 1] ?? '';
    if (char === '"' || char === "'" || char === '`') {
      let end = at + 1;
      while (end < source.length && source[end] !== char) end += source[end] === '\\' ? 2 : 1;
      out += source.slice(at, end + 1);
      at = end + 1;
    } else if (char === '/' && next === '/') {
      const end = source.indexOf('\n', at);
      const stop = end === -1 ? source.length : end;
      out += blank(source.slice(at, stop));
      at = stop;
    } else if (char === '/' && next === '*') {
      const end = source.indexOf('*/', at + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += blank(source.slice(at, stop));
      at = stop;
    } else {
      out += char;
      at += 1;
    }
  }
  return out;
}

export function blankStyleComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, blank);
}

export function blankMarkupComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?(?:-->|$)/g, blank)
    .replace(
      /(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi,
      (_, open: string, body: string, close: string) => open + blankScriptComments(body) + close,
    )
    .replace(
      /(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi,
      (_, open: string, body: string, close: string) => open + blankStyleComments(body) + close,
    );
}
