#!/bin/sh

set -e

# VITE_STRAPI_URL is baked into the built bundle as the literal "{{VITE_STRAPI_URL}}"
# placeholder. Swap it for the runtime value so the public/browser-facing URL is
# correct without rebuilding the image. (Server-side data fetching uses
# STRAPI_INTERNAL_URL at runtime, see src/lib/strapi/fetcher.ts.)
OUTPUT_DIR="/app/apps/client/.output"
PUBLIC_URL="${VITE_STRAPI_URL:-http://localhost:1337}"

if [ -d "$OUTPUT_DIR" ]; then
	echo "Injecting VITE_STRAPI_URL=$PUBLIC_URL into built assets..."
	# Escape characters that are special to sed's replacement.
	escaped=$(printf '%s' "$PUBLIC_URL" | sed 's/[&/\]/\\&/g')
	find "$OUTPUT_DIR" -type f \( -name "*.js" -o -name "*.mjs" -o -name "*.json" -o -name "*.html" \) \
		-exec sed -i "s/{{VITE_STRAPI_URL}}/$escaped/g" {} +
fi

echo "Starting client on $HOST:$PORT..."
exec node "$OUTPUT_DIR/server/index.mjs"
