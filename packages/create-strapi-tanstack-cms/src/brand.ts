/**
 * The brand: the site's name (seed data, the wordmark) and its colour, which
 * becomes the primary colour of the site's theme tokens
 * (apps/client/src/styles.css, light and dark) and of the Strapi admin's
 * palette (apps/strapi/src/admin/theme.ts), with WCAG contrast checks.
 */

// ─── Colour ───────────────────────────────────────────────────────────────────

export interface Oklch {
  l: number;
  c: number;
  h: number;
}
type Rgb = [number, number, number];

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#RRGGBB` (lowercase) from `#rgb`, `rgb`, `#rrggbb` or `rrggbb`; undefined when not a hex colour. */
export function normalizeHex(input: string): string | undefined {
  const match = HEX.exec(input.trim());
  if (!match) return undefined;
  const digits = match[1]!.length === 3 ? [...match[1]!].map((d) => d + d).join('') : match[1]!;
  return `#${digits.toLowerCase()}`;
}

function hexToRgb(hex: string): Rgb {
  const value = normalizeHex(hex);
  if (!value) throw new Error(`Not a hex colour: ${hex}`);
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as Rgb;
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** sRGB hex to OKLCH (Björn Ottosson's OKLab). */
export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb;
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.hypot(A, B);
  const h = c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

/** Linear sRGB of an OKLCH colour (may be out of gamut). */
function oklchToLinear({ l, c, h }: Oklch): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLCH to sRGB hex, lowering the chroma until the colour fits sRGB. */
export function oklchToHex(color: Oklch): string {
  let { c } = color;
  let rgb = oklchToLinear({ ...color, c });
  while (!inGamut(rgb) && c > 0) {
    c = Math.max(0, c - 0.002);
    rgb = oklchToLinear({ ...color, c });
  }
  return `#${rgb
    .map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(Math.min(1, Math.max(0, v))))) * 255))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** WCAG 2 relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two hex colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const round = (n: number, digits: number) => Number(n.toFixed(digits));
export const formatOklch = ({ l, c, h }: Oklch) => `oklch(${round(l, 3)} ${round(c, 3)} ${round(h, 1)})`;

// The template's fixed colours the primary sits on or carries (styles.css).
export const PAPER = '#fcfaf6'; // --background, oklch(0.985 0.006 80)
export const LIGHT_TEXT = '#fefbf8'; // --primary-foreground, oklch(0.99 0.005 80)
export const INK = '#12161f'; // --foreground, oklch(0.2 0.02 270)
export const DARK_BACKGROUND = '#0b0d14'; // .dark --background and --primary-foreground, oklch(0.16 0.015 270)
const LIGHT_TEXT_OKLCH = 'oklch(0.99 0.005 80)';
const INK_OKLCH = 'oklch(0.2 0.02 270)';
const DARK_BACKGROUND_OKLCH = 'oklch(0.16 0.015 270)';

export interface Palette {
  /** The site's primary (the brand colour itself) and the text on it. */
  light: { primary: string; primaryHex: string; foreground: string; foregroundHex: string };
  /** The dark theme's primary: the brand's hue and chroma, lighter. */
  dark: { primary: string; primaryHex: string; foreground: string; foregroundHex: string };
  /** WCAG AA problems (4.5:1 for text), for the user to know about. */
  warnings: string[];
  /** The Strapi admin's primary scale (theme.ts), light and dark. */
  admin: { light: Record<string, string>; dark: Record<string, string>; lightFocus: string; darkFocus: string; lightFocusShadow: string };
}

/**
 * The theme's primary colours from a brand colour. The light theme uses the
 * colour as given, with near-white text on it, or ink when white does not
 * reach 4.5:1 while ink does. The dark theme uses the same hue and chroma at
 * a lightness of at least 0.68 (like the template's vermilion, 0.555 -> 0.68),
 * with the dark background as its text.
 */
export function brandPalette(hex: string): Palette {
  const brand = normalizeHex(hex);
  if (!brand) throw new Error(`Not a hex colour: ${hex}`);
  const base = hexToOklch(brand);
  const warnings: string[] = [];
  const ratio = (n: number) => `${n.toFixed(2)}:1`;

  const whiteOn = contrast(brand, LIGHT_TEXT);
  const inkOn = contrast(brand, INK);
  const useInk = whiteOn < 4.5 && inkOn > whiteOn;
  const lightText = useInk ? INK : LIGHT_TEXT;
  const buttonText = Math.max(whiteOn, inkOn);
  if (buttonText < 4.5) warnings.push(`Text on the brand colour (buttons) reaches ${ratio(buttonText)}, under WCAG AA's 4.5:1: pick a darker or lighter colour.`);
  const linkContrast = contrast(brand, PAPER);
  if (linkContrast < 4.5) {
    warnings.push(`The brand colour as text on the page background (links) reaches ${ratio(linkContrast)}, under WCAG AA's 4.5:1: a darker shade reads better.`);
  }

  // In sRGB: a lighter colour holds less chroma, so the dark primary is the clipped one.
  const darkHex = oklchToHex({ l: Math.min(Math.max(base.l + 0.125, 0.68), 0.9), c: base.c, h: base.h });
  const darkColor = hexToOklch(darkHex);
  const darkContrast = contrast(darkHex, DARK_BACKGROUND);
  if (darkContrast < 4.5) warnings.push(`In the dark theme, the primary reaches ${ratio(darkContrast)} against the background, under 4.5:1.`);

  // The admin's scale: the template's lightness steps, the brand's hue, the
  // chroma scaled from the template's vermilion (0.2).
  const chroma = (c: number) => (c * base.c) / 0.2;
  const shade = (l: number, c: number) => oklchToHex({ l, c: chroma(c), h: base.h });
  const darkFg = useInk ? INK : LIGHT_TEXT;
  const admin = {
    light: {
      primary100: shade(0.97, 0.018),
      primary200: shade(0.89, 0.06),
      primary500: shade(Math.min(base.l + 0.1, 0.8), 0.19),
      primary600: brand,
      primary700: oklchToHex({ ...base, l: Math.max(base.l - 0.075, 0.2) }),
      buttonPrimary500: oklchToHex({ ...base, l: Math.max(base.l - 0.035, 0.2) }),
      buttonPrimary600: brand,
      buttonNeutral0: darkFg,
    },
    dark: {
      primary100: shade(0.25, 0.045),
      primary200: shade(0.37, 0.09),
      primary500: shade(0.6, 0.19),
      primary600: oklchToHex({ ...darkColor, l: Math.min(darkColor.l + 0.02, 0.92) }),
      primary700: shade(0.8, 0.12),
      buttonPrimary500: oklchToHex({ ...darkColor, l: Math.min(darkColor.l + 0.06, 0.95) }),
      buttonPrimary600: darkHex,
      buttonNeutral0: DARK_BACKGROUND,
    },
    lightFocus: rgbList(brand),
    darkFocus: rgbList(oklchToHex({ ...darkColor, l: Math.min(darkColor.l + 0.02, 0.92) })),
    lightFocusShadow: rgbList(shade(Math.min(base.l + 0.1, 0.8), 0.19)),
  };

  return {
    light: { primary: formatOklch(base), primaryHex: brand, foreground: useInk ? INK_OKLCH : LIGHT_TEXT_OKLCH, foregroundHex: lightText },
    dark: { primary: formatOklch(darkColor), primaryHex: darkHex, foreground: DARK_BACKGROUND_OKLCH, foregroundHex: DARK_BACKGROUND },
    warnings,
    admin,
  };
}

const rgbList = (hex: string) =>
  hexToRgb(hex)
    .map((v) => Math.round(v * 255))
    .join(', ');

// ─── Files ────────────────────────────────────────────────────────────────────

const PRIMARY_TOKENS = ['--primary', '--ring', '--chart-1', '--sidebar-primary', '--sidebar-ring'];
const FOREGROUND_TOKENS = ['--primary-foreground', '--sidebar-primary-foreground'];

/** Replaces `token: value;` declarations inside one `selector { ... }` block of a stylesheet. */
function setTokens(css: string, selector: string, values: Record<string, string>): string {
  const start = css.search(new RegExp(`^${selector.replace('.', '\\.')} \\{`, 'm'));
  if (start < 0) throw new Error(`styles.css: no "${selector} {" block`);
  const end = css.indexOf('\n}', start);
  let block = css.slice(start, end);
  for (const [token, value] of Object.entries(values)) {
    const pattern = new RegExp(`(^[ \\t]*${token}:)[^;]*;`, 'm');
    if (!pattern.test(block)) throw new Error(`styles.css: no ${token} in "${selector}"`);
    block = block.replace(pattern, `$1 ${value};`);
  }
  return css.slice(0, start) + block + css.slice(end);
}

/** apps/client/src/styles.css with the brand's primary in `:root` and `.dark`. */
export function applyBrandToCss(css: string, palette: Palette): string {
  const tokens = (primary: string, foreground: string) => ({
    ...Object.fromEntries(PRIMARY_TOKENS.map((token) => [token, primary])),
    ...Object.fromEntries(FOREGROUND_TOKENS.map((token) => [token, foreground])),
  });
  let out = setTokens(css, ':root', tokens(palette.light.primary, palette.light.foreground));
  out = setTokens(out, '.dark', tokens(palette.dark.primary, palette.dark.foreground));
  return out;
}

/** apps/strapi/src/admin/theme.ts with the brand's primary scale (light and dark). */
export function applyBrandToAdminTheme(source: string, palette: Palette): string {
  const split = source.indexOf('const dark = {');
  if (split < 0) throw new Error('theme.ts: no "const dark = {"');
  const edit = (part: string, colors: Record<string, string>, focus: string, focusShadow?: string) => {
    let out = part;
    for (const [key, value] of Object.entries(colors)) {
      const pattern = new RegExp(`^([ \\t]*${key}: )'#[0-9a-fA-F]{6}',.*$`, 'm');
      if (!pattern.test(out)) throw new Error(`theme.ts: no ${key}`);
      out = out.replace(pattern, `$1'${value}', // ${formatOklch(hexToOklch(value))}, from the brand colour`);
    }
    out = out.replace(/focus: focusRing\('[\d, ]+'\)/, `focus: focusRing('${focus}')`);
    if (focusShadow) out = out.replace(/(focusShadow: '0px 0px 6px rgba\()[\d, ]+(, 0\.6\)')/, `$1${focusShadow}$2`);
    return out;
  };
  return (
    edit(source.slice(0, split), palette.admin.light, palette.admin.lightFocus, palette.admin.lightFocusShadow) +
    edit(source.slice(split), palette.admin.dark, palette.admin.darkFocus, palette.admin.darkFocus)
  );
}

// ─── Site name ────────────────────────────────────────────────────────────────

/** The template's placeholder brand in the seed data and the wordmark. */
export const PLACEHOLDER_NAME = 'Acme';

/** Every string in `value` with the placeholder brand replaced (`Acme, Inc.` too). */
export function renameDeep<T>(value: T, name: string): T {
  if (typeof value === 'string') return value.replace(/\bAcme, Inc\./g, name.endsWith('.') ? name : `${name}.`).replace(/\bAcme\b/g, name) as T;
  if (Array.isArray(value)) return value.map((item) => renameDeep(item, name)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renameDeep(item, name)])) as T;
  }
  return value;
}

/** A seed file (data/en.json, data/fr.json) with the site's name in its Global entry. */
export function applySiteNameToSeed(json: { global?: Record<string, unknown> } & Record<string, unknown>, name: string) {
  if (!json.global) return json;
  return { ...json, global: { ...renameDeep(json.global, name), metaTitleSuffix: name } };
}

/** The wordmark shown while no logo is set (components/layout/brand-mark.tsx). */
export function applySiteNameToWordmark(source: string, name: string): string {
  const escaped = name.replace(/[&<>{}]/g, (c) => `{'${c}'}`);
  return source.replace(/^(\s*)Acme(<span className="text-primary">\.<\/span>)/m, `$1${escaped}$2`);
}
