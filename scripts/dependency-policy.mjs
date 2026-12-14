import { default as traverse } from '@babel/traverse';

const runtimeSource = /^(apps|packages)\/[^/]+\/src\//;
const bundledWorkspaceDependencies = new Map([
  [
    '@sakuplay/cli',
    new Set([
      '@sakuplay/api-client',
      '@sakuplay/game-bridge',
      '@sakuplay/game-host',
      '@sakuplay/game-lint',
      '@sakuplay/game-protocol',
      '@sakuplay/game-sdk',
      'htmlparser2',
      'yauzl',
    ]),
  ],
  ['@sakuplay/game-sdk', new Set(['@sakuplay/game-protocol'])],
]);

export function isRuntimeSource(path) {
  return runtimeSource.test(path);
}

export function packageRoot(path) {
  return path.split('/').slice(0, 2).join('/');
}

function packageName(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('node:')) {
    return undefined;
  }
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function runtimeImports(parsed) {
  const found = [];
  const add = (node, source) => {
    if (source?.type === 'StringLiteral') found.push({ start: node.start, end: node.end, source });
  };
  traverse(parsed, {
    ImportDeclaration({ node }) {
      const typeOnly =
        node.importKind === 'type' ||
        (node.specifiers.length > 0 && node.specifiers.every((s) => s.importKind === 'type'));
      if (!typeOnly) add(node, node.source);
    },
    ExportNamedDeclaration({ node }) {
      if (node.source && node.exportKind !== 'type') add(node, node.source);
    },
    ExportAllDeclaration({ node }) {
      if (node.exportKind !== 'type') add(node, node.source);
    },
    CallExpression({ node }) {
      const dynamic = node.callee.type === 'Import';
      const required = node.callee.type === 'Identifier' && node.callee.name === 'require';
      if (dynamic || required) add(node, node.arguments[0]);
    },
    ImportExpression({ node }) {
      add(node, node.source);
    },
  });
  return found;
}

export function findDevDependencyImports(parsed, manifest) {
  if (!manifest) return [];
  const dev = new Set(Object.keys(manifest.devDependencies ?? {}));
  const runtime = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  const bundled = bundledWorkspaceDependencies.get(manifest.name);
  return runtimeImports(parsed).filter(({ source }) => {
    const name = packageName(source.value);
    return name !== undefined && dev.has(name) && !runtime.has(name) && !bundled?.has(name);
  });
}
