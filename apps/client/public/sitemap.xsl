<?xml version="1.0" encoding="UTF-8"?>
<!--
  How browsers show /sitemap.xml (its <?xml-stylesheet?> line): a table of
  the URLs, their last change and languages. Search engines read the XML and
  ignore this file.
-->
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:s="http://www.sitemaps.org/schemas/sitemap/0.9"
  xmlns:xhtml="http://www.w3.org/1999/xhtml"
  exclude-result-prefixes="s xhtml">
  <xsl:output method="html" encoding="UTF-8" indent="yes" doctype-system="about:legacy-compat"/>
  <xsl:template match="/">
    <html lang="en">
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <meta name="robots" content="noindex"/>
        <title>XML sitemap</title>
        <style>
          :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
          body { margin: 0 auto; max-width: 72rem; padding: 2.5rem 1.25rem; line-height: 1.5; }
          h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
          p { margin: 0 0 1.5rem; opacity: .75; }
          table { width: 100%; border-collapse: collapse; font-size: .9rem; }
          th, td { text-align: left; padding: .6rem .75rem; border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent); vertical-align: top; }
          th { font-weight: 600; font-size: .75rem; text-transform: uppercase; letter-spacing: .04em; opacity: .7; }
          td.date, td.langs { white-space: nowrap; }
          a { color: inherit; text-underline-offset: 2px; word-break: break-all; }
          .lang { display: inline-block; margin-right: .35rem; padding: 0 .4rem; border-radius: .3rem; font-size: .75rem; background: color-mix(in srgb, currentColor 10%, transparent); text-decoration: none; }
        </style>
      </head>
      <body>
        <h1>XML sitemap</h1>
        <p>
          <xsl:value-of select="count(s:urlset/s:url)"/> URLs. This is the list search engines read; it is shown here as a table.
        </p>
        <table>
          <thead>
            <tr><th>URL</th><th>Last modified</th><th>Languages</th></tr>
          </thead>
          <tbody>
            <xsl:for-each select="s:urlset/s:url">
              <tr>
                <td><a href="{s:loc}"><xsl:value-of select="s:loc"/></a></td>
                <td class="date"><xsl:value-of select="concat(substring(s:lastmod, 1, 10), ' ', substring(s:lastmod, 12, 5))"/></td>
                <td class="langs">
                  <xsl:for-each select="xhtml:link[@hreflang != 'x-default']">
                    <a class="lang" href="{@href}"><xsl:value-of select="@hreflang"/></a>
                  </xsl:for-each>
                </td>
              </tr>
            </xsl:for-each>
          </tbody>
        </table>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
