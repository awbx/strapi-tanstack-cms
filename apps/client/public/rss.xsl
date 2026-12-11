<?xml version="1.0" encoding="UTF-8"?>
<!--
  How browsers show /rss.xml and /<locale>/rss.xml (their <?xml-stylesheet?>
  line): the feed's articles as a list, with a note on how to subscribe. Feed
  readers read the XML and ignore this file.
-->
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:atom="http://www.w3.org/2005/Atom"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  exclude-result-prefixes="atom dc">
  <xsl:output method="html" encoding="UTF-8" indent="yes" doctype-system="about:legacy-compat"/>
  <xsl:template match="/">
    <html lang="{rss/channel/language}">
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <meta name="robots" content="noindex"/>
        <title><xsl:value-of select="rss/channel/title"/> (RSS feed)</title>
        <style>
          :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
          body { margin: 0 auto; max-width: 48rem; padding: 2.5rem 1.25rem; line-height: 1.5; }
          h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
          p { margin: 0 0 1.5rem; opacity: .75; }
          code { font-size: .85rem; padding: .1rem .35rem; border-radius: .3rem; background: color-mix(in srgb, currentColor 10%, transparent); word-break: break-all; }
          ol { list-style: none; margin: 0; padding: 0; }
          li { padding: 1rem 0; border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent); }
          li h2 { font-size: 1.05rem; margin: 0 0 .25rem; }
          li p { margin: 0; font-size: .9rem; }
          .meta { font-size: .75rem; text-transform: uppercase; letter-spacing: .04em; opacity: .7; margin-bottom: .35rem; }
          a { color: inherit; text-underline-offset: 2px; }
        </style>
      </head>
      <body>
        <h1><xsl:value-of select="rss/channel/title"/></h1>
        <p>
          This is an RSS feed: copy its address, <code><xsl:value-of select="rss/channel/atom:link[@rel='self']/@href"/></code>,
          into a feed reader to follow new articles. <a href="{rss/channel/link}">Read them on the site</a>.
        </p>
        <ol>
          <xsl:for-each select="rss/channel/item">
            <li>
              <div class="meta">
                <xsl:value-of select="substring(pubDate, 6, 11)"/>
                <xsl:if test="category"> · <xsl:value-of select="category"/></xsl:if>
                <xsl:if test="dc:creator"> · <xsl:value-of select="dc:creator"/></xsl:if>
              </div>
              <h2><a href="{link}"><xsl:value-of select="title"/></a></h2>
              <xsl:if test="description"><p><xsl:value-of select="description"/></p></xsl:if>
            </li>
          </xsl:for-each>
        </ol>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
