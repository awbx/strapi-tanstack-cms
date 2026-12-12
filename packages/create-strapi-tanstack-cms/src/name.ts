/**
 * npm package names (the generated project's root `package.json` name), after
 * npm's rules for new packages: at most 214 characters, lowercase, URL-safe,
 * no leading dot or underscore, an optional `@scope/`.
 */

const NAME = /^(?:@[a-z0-9-*~][a-z0-9-*._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const RESERVED = new Set(['node_modules', 'favicon.ico']);

/** Why `name` is not a valid npm package name, or undefined when it is. */
export function validateName(name: string): string | undefined {
  if (!name) return 'The name is empty.';
  if (name.length > 214) return 'The name is longer than 214 characters.';
  if (name !== name.trim()) return 'The name starts or ends with a space.';
  if (name !== name.toLowerCase()) return 'The name has capital letters (npm names are lowercase).';
  if (/^[._]/.test(name)) return 'The name starts with a dot or an underscore.';
  if (RESERVED.has(name)) return `"${name}" is a reserved name.`;
  if (!NAME.test(name)) return 'The name may only have lowercase letters, digits, "-", ".", "_" and "~" (and an @scope/).';
  return undefined;
}

/** A valid name made from a directory name: `My Site!` -> `my-site`. */
export function toValidName(input: string): string {
  const name = input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-._~]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '');
  return (name || 'my-site').slice(0, 214);
}
