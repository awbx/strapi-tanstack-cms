/**
 * Takes routes out of TanStack Router's generated route tree
 * (apps/client/src/routeTree.gen.ts) without the generator, which is a
 * dependency of the template: used when the workflow example is removed and
 * nothing is installed yet. The generator writes the same file again on the
 * next `pnpm dev` or `pnpm build`; the tests check this gives its output.
 *
 * The file is regular: one import per route file, a top-level `const` per
 * route (and `...Children` / `...WithChildren` for a route with children),
 * interfaces whose lines name a route by `typeof`, union lines per path and a
 * `'id': { ... }` block per route in the module declaration.
 */

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The route tree without the routes whose files are under `routesDir` (e.g. `./routes/_protected/requests/`). */
export function pruneRouteTree(source: string, routesDir: string): string {
  const importPattern = new RegExp(`^import \\{ Route as (\\w+)Import \\} from '${escape(routesDir)}[^']*'\\n`, 'gm');
  const routes = [...source.matchAll(importPattern)].map((match) => match[1]!);
  if (!routes.length) return source;
  const names = new Set(routes.flatMap((route) => [route, `${route}Import`, `${route}Children`, `${route}WithChildren`]));
  const mentions = new RegExp(`\\b(?:${[...names].map(escape).join('|')})\\b`);

  // Imports, then the top-level statements of the removed routes.
  const lines = source.replace(importPattern, '').split('\n');
  const statements: string[][] = [];
  for (const line of lines) {
    const startsStatement = /^[^\s})\]]/.test(line);
    if (startsStatement || !statements.length) statements.push([line]);
    else statements.at(-1)!.push(line);
  }
  const declared = (statement: string[]) => /^(?:const|interface) (\w+)\b/.exec(statement[0]!)?.[1];
  const kept = statements.filter((statement) => !names.has(declared(statement) ?? ''));

  // The paths and ids of removed routes (`'/requests': typeof ...`), unless a kept route has them too.
  const pathLine = /^\s*'([^']+)': typeof (\w+)/;
  const removedPaths = new Set<string>();
  const keptPaths = new Set<string>();
  for (const line of kept.flat()) {
    const match = pathLine.exec(line);
    if (match) (names.has(match[2]!) ? removedPaths : keptPaths).add(match[1]!);
  }
  for (const path of keptPaths) removedPaths.delete(path);

  const out: string[] = [];
  const body = kept.flat();
  for (let i = 0; i < body.length; i++) {
    const line = body[i]!;
    // A `'/_protected/requests': {` ... `}` block of the module declaration.
    const block = /^(\s+)'[^']+': \{$/.exec(line);
    if (block) {
      const close = body.findIndex((other, j) => j > i && other === `${block[1]}}`);
      const content = body.slice(i, close + 1);
      if (close > i && content.some((other) => mentions.test(other))) {
        i = close;
        continue;
      }
    }
    if (mentions.test(line)) continue;
    const union = /^\s*\| '([^']+)'$/.exec(line);
    if (union && removedPaths.has(union[1]!)) continue;
    out.push(line);
  }
  return out.join('\n');
}
