export function extensionOf(path: string): string {
  return path.slice(path.lastIndexOf('.') + 1).toLowerCase();
}

export function isMarkup(path: string): boolean {
  return ['html', 'htm'].includes(extensionOf(path));
}

export function isScript(path: string): boolean {
  return ['js', 'mjs', 'cjs'].includes(extensionOf(path));
}

export function isStyle(path: string): boolean {
  return extensionOf(path) === 'css';
}

export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) {
    line += 1;
  }
  return line;
}
