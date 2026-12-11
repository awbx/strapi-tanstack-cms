import '@tanstack/react-router'

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /** The page alone, without the site's header, footer, banners and cookie banner (a form's embed). */
    bare?: boolean
  }
}
