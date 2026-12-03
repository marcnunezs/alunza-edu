import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// RNF-MAN-01: inspect runtime imports in the five product workspaces.
const root = fileURLToPath(new URL('../', import.meta.url));
const allowed = {
  'apps/api': ['packages/contracts', 'packages/ai', 'packages/runner'],
  'apps/web': ['packages/contracts'],
  'packages/ai': ['packages/contracts'],
  'packages/runner': ['packages/contracts'],
  'packages/contracts': [],
};
const files = new Map();
for (const workspace of Object.keys(allowed)) {
  const directory = join(root, workspace, 'src');
  for (const entry of readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (
      entry.isFile() &&
      /\.(?:ts|tsx)$/.test(entry.name) &&
      !/\.(?:spec|test|d)\.ts(x)?$/.test(entry.name)
    )
      files.set(join(entry.parentPath, entry.name), workspace);
  }
}
const local = (file) => relative(root, file).split(sep).join('/');
const errors = [];
const edges = new Map();
function runtimeImports(node, names) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    const bindings = clause?.namedBindings;
    const onlyTypes =
      bindings &&
      ts.isNamedImports(bindings) &&
      bindings.elements.length > 0 &&
      bindings.elements.every((part) => part.isTypeOnly) &&
      !clause.name;
    if (!clause?.isTypeOnly && !onlyTypes) names.add(node.moduleSpecifier.text);
  } else if (
    ts.isExportDeclaration(node) &&
    node.moduleSpecifier &&
    !node.isTypeOnly
  ) {
    const allTypes =
      node.exportClause &&
      ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.length > 0 &&
      node.exportClause.elements.every((part) => part.isTypeOnly);
    if (!allTypes) names.add(node.moduleSpecifier.text);
  } else if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) &&
        node.expression.text === 'require')) &&
    node.arguments.length &&
    ts.isStringLiteral(node.arguments[0])
  ) {
    names.add(node.arguments[0].text);
  }
  ts.forEachChild(node, (child) => runtimeImports(child, names));
}
let edgeCount = 0;
for (const [file, workspace] of files) {
  const names = new Set();
  runtimeImports(
    ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
    ),
    names,
  );
  const neighbors = new Set();
  for (const name of names) {
    let base;
    if (name.startsWith('.')) base = resolve(dirname(file), name);
    else if (name.startsWith('@/') && workspace === 'apps/web')
      base = resolve(root, workspace, 'src', name.slice(2));
    else if (name.startsWith('@alunza/'))
      base = resolve(root, 'packages', name.slice(8), 'src/index');
    else continue;
    base = base.replace(/\.js$/, '');
    const target = [
      base,
      base + '.ts',
      base + '.tsx',
      join(base, 'index.ts'),
      join(base, 'index.tsx'),
    ].find((candidate) => files.has(candidate));
    if (!target) {
      // JSON and native executor adapters are outside the TypeScript graph.
      if (!existsSync(base))
        errors.push({ file: local(file), unresolved: name });
      continue;
    }
    const owner = files.get(target);
    if (workspace !== owner && !allowed[workspace].includes(owner))
      errors.push({ file: local(file), forbiddenDependency: local(target) });
    neighbors.add(target);
  }
  edges.set(file, neighbors);
  edgeCount += neighbors.size;
}
const done = new Set();
const active = new Set();
const path = [];
function visit(file) {
  if (done.has(file)) return;
  if (active.has(file)) {
    errors.push({
      cycle: [...path.slice(path.indexOf(file)), file].map(local),
    });
    return;
  }
  path.push(file);
  active.add(file);
  for (const dependency of edges.get(file)) visit(dependency);
  path.pop();
  active.delete(file);
  done.add(file);
}
for (const file of files.keys()) visit(file);
console.log(
  JSON.stringify(
    {
      workspaces: Object.keys(allowed).length,
      files: files.size,
      runtimeEdges: edgeCount,
      errors,
    },
    null,
    2,
  ),
);
process.exitCode = errors.length ? 1 : 0;
