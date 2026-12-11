/**
 * Acme's palette for the Strapi Design System (light and dark), from the
 * site's tokens in apps/client/src/styles.css: warm paper surfaces, ink navy
 * text, vermilion primary, deep navy secondary, soft peach accent.
 *
 * Each value is the sRGB hex of the oklch() colour in its comment. The light
 * primary600 is the site's own vermilion (oklch(0.555 0.2 33), darkened from
 * 0.6 for white text at WCAG AA, as on the site); the dark theme keeps the
 * site's dark-mode vermilion with ink text on it.
 *
 * Text pairs checked at AA (4.5:1) in both modes: button text on
 * buttonPrimary600/500, primary600 links on neutral0/100, primary600 and
 * primary700 on primary100 (active menu items, badges), neutral0 on
 * primary600 (avatars), neutral600/800 on neutral0/100/150, every *700 on its
 * *100, neutral0 on danger600/success600.
 */

const light = {
  colors: {
    // Vermilion
    primary100: '#fff2eb', // oklch(0.97 0.018 45)
    primary200: '#ffcebf', // oklch(0.89 0.06 38)
    primary500: '#ef5b36', // oklch(0.66 0.19 35)
    primary600: '#ce2e09', // oklch(0.555 0.2 33), the site's --primary
    primary700: '#a8260f', // oklch(0.48 0.17 32)
    buttonPrimary500: '#be260b', // oklch(0.52 0.19 32), hover
    buttonPrimary600: '#ce2e09', // oklch(0.555 0.2 33), the site's --primary
    buttonNeutral0: '#fefbf8', // oklch(0.99 0.005 80), --primary-foreground
    // Warm paper to ink
    neutral0: '#ffffff', // --card
    neutral100: '#fcfaf6', // oklch(0.985 0.006 80), --background
    neutral150: '#f4f0e9', // oklch(0.955 0.01 80), --muted
    neutral200: '#e2ddd5', // oklch(0.9 0.012 80), --border
    neutral300: '#cac3ba', // oklch(0.82 0.014 75)
    neutral400: '#a19a92', // oklch(0.69 0.014 70)
    neutral500: '#71747e', // oklch(0.56 0.016 270)
    neutral600: '#595d69', // oklch(0.48 0.02 270), --muted-foreground
    neutral700: '#393f50', // oklch(0.37 0.03 270)
    neutral800: '#1b1f2b', // oklch(0.24 0.025 270)
    neutral900: '#12161f', // oklch(0.2 0.02 270), --foreground
    neutral1000: '#0b0d14', // oklch(0.16 0.015 270)
    // Deep navy (info)
    secondary100: '#edf0f9', // oklch(0.955 0.012 270)
    secondary200: '#d0d7ec', // oklch(0.88 0.03 270)
    secondary500: '#6479aa', // oklch(0.58 0.08 266)
    secondary600: '#3d4b74', // oklch(0.42 0.07 268)
    secondary700: '#1d253f', // oklch(0.27 0.05 270), --secondary
    // Peach
    alternative100: '#ffede3', // oklch(0.96 0.025 50)
    alternative200: '#fed4bf', // oklch(0.9 0.055 48)
    alternative500: '#e69461', // oklch(0.74 0.12 52)
    alternative600: '#b25630', // oklch(0.56 0.13 42)
    alternative700: '#852917', // oklch(0.42 0.13 33), --accent-foreground
    success100: '#e6fae9', // oklch(0.965 0.03 150)
    success200: '#bbe8c3', // oklch(0.89 0.07 150)
    success500: '#4fa866', // oklch(0.66 0.13 150)
    success600: '#21763c', // oklch(0.5 0.12 150)
    success700: '#195c2e', // oklch(0.42 0.1 150)
    warning100: '#fff4d7', // oklch(0.97 0.04 85)
    warning200: '#fddd9c', // oklch(0.91 0.09 85)
    warning500: '#f4a437', // oklch(0.78 0.15 70)
    warning600: '#c76b00', // oklch(0.62 0.15 58)
    warning700: '#9b4805', // oklch(0.5 0.13 50)
    // Crimson, a cooler red than the vermilion primary
    danger100: '#ffeded', // oklch(0.96 0.02 18)
    danger200: '#fdc8c9', // oklch(0.88 0.06 18)
    danger500: '#ed4857', // oklch(0.64 0.2 20)
    danger600: '#c51b32', // oklch(0.53 0.2 22)
    danger700: '#a21829', // oklch(0.46 0.17 22)
  },
  shadows: {
    filterShadow: '0px 1px 4px rgba(18, 22, 31, 0.08)',
    focus: focusRing('206, 46, 9'),
    focusShadow: '0px 0px 6px rgba(239, 91, 54, 0.6)',
    popupShadow: '0px 2px 15px rgba(18, 22, 31, 0.1)',
    tableShadow: '0px 1px 4px rgba(18, 22, 31, 0.08)',
  },
};

const dark = {
  colors: {
    primary100: '#341912', // oklch(0.25 0.045 35)
    primary200: '#672b1c', // oklch(0.37 0.09 35)
    primary500: '#da4624', // oklch(0.6 0.19 34)
    primary600: '#f96d47', // oklch(0.7 0.18 36)
    primary700: '#ffa37f', // oklch(0.8 0.12 42)
    buttonPrimary500: '#fe825c', // oklch(0.74 0.16 38), hover
    buttonPrimary600: '#f6623d', // oklch(0.68 0.19 35), dark --primary
    buttonNeutral0: '#0b0d14', // oklch(0.16 0.015 270), dark --primary-foreground
    neutral0: '#13161e', // oklch(0.2 0.018 270), dark --card
    neutral100: '#0b0d14', // oklch(0.16 0.015 270), dark --background
    neutral150: '#1e212a', // oklch(0.25 0.018 270), dark --muted
    neutral200: '#2c303b', // oklch(0.31 0.02 270)
    neutral300: '#494d58', // oklch(0.42 0.02 270)
    neutral400: '#828690', // oklch(0.62 0.015 270)
    neutral500: '#a1a4ae', // oklch(0.72 0.015 270), dark --muted-foreground
    neutral600: '#a7abb5', // oklch(0.74 0.015 270)
    neutral700: '#e1ddd7', // oklch(0.9 0.01 80)
    neutral800: '#f5f1ea', // oklch(0.96 0.01 80), dark --foreground
    neutral900: '#f8f5ef', // oklch(0.97 0.008 80)
    neutral1000: '#fefbf8', // oklch(0.99 0.005 80)
    secondary100: '#191e30', // oklch(0.24 0.035 270)
    secondary200: '#2f3c5d', // oklch(0.36 0.06 268)
    secondary500: '#869ed1', // oklch(0.7 0.08 265)
    secondary600: '#9bb1de', // oklch(0.76 0.07 265)
    secondary700: '#cbd8f3', // oklch(0.88 0.04 265)
    alternative100: '#321b13', // oklch(0.25 0.04 40)
    alternative200: '#5c2f1f', // oklch(0.36 0.07 40)
    alternative500: '#eead89', // oklch(0.8 0.09 50)
    alternative600: '#f2bea3', // oklch(0.84 0.07 48)
    alternative700: '#fdddcf', // oklch(0.92 0.04 45), dark --accent-foreground
    success100: '#0e2517', // oklch(0.24 0.04 155)
    success200: '#19482c', // oklch(0.36 0.07 155)
    success500: '#56bd78', // oklch(0.72 0.14 152)
    success600: '#5dc47e', // oklch(0.74 0.14 152)
    success700: '#b0e7be', // oklch(0.88 0.08 152)
    warning100: '#2e1e0a', // oklch(0.25 0.04 70)
    warning200: '#5a3b12', // oklch(0.38 0.07 70)
    warning500: '#f2af48', // oklch(0.8 0.14 75)
    warning600: '#f6b84d', // oklch(0.82 0.14 78)
    warning700: '#fae2b0', // oklch(0.92 0.07 85)
    danger100: '#331415', // oklch(0.24 0.05 20)
    danger200: '#67292b', // oklch(0.37 0.09 20)
    danger500: '#f75c61', // oklch(0.68 0.19 22), dark --destructive
    danger600: '#fa686a', // oklch(0.7 0.18 22)
    danger700: '#ffaaa7', // oklch(0.82 0.1 22)
  },
  shadows: {
    filterShadow: '1px 1px 10px rgba(3, 4, 8, 0.4)',
    focus: focusRing('249, 109, 71'),
    focusShadow: '0px 0px 6px rgba(249, 109, 71, 0.6)',
    popupShadow: '1px 1px 10px rgba(3, 4, 8, 0.4)',
    tableShadow: '1px 1px 10px rgba(3, 4, 8, 0.25)',
  },
};

/** The Design System's 2px inset focus outline, in the given `r, g, b`. */
function focusRing(rgb: string) {
  const c = `rgb(${rgb})`;
  return `inset 2px 0px 0px ${c}, inset 0px 2px 0px ${c}, inset -2px 0px 0px ${c}, inset 0px -2px 0px ${c}`;
}

export const theme = { light, dark };
