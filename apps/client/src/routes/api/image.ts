import { createFileRoute } from '@tanstack/react-router'

/*
 * Uploaded images as AVIF/WebP at a listed width (lib/images/transform.server.ts,
 * README "Images"). One handler per process, its cache on globalThis (the
 * route module may be loaded in more than one chunk).
 */
const KEY = Symbol.for('cms.image-handler')

async function handler(): Promise<(request: Request) => Promise<Response>> {
  const store = globalThis as typeof globalThis & { [KEY]?: Promise<(request: Request) => Promise<Response>> }
  store[KEY] ??= (async () => {
    const [{ createImageHandler, imageSourceSettings }, { variantCacheFromEnv }] = await Promise.all([
      import('@/lib/images/transform.server'),
      import('@/lib/images/variant-cache.server'),
    ])
    const concurrency = Number(process.env.IMAGE_CONCURRENCY) || 2
    const maxQueue = Number(process.env.IMAGE_QUEUE) || 32
    return createImageHandler({ settings: imageSourceSettings(), cache: await variantCacheFromEnv(), concurrency, maxQueue })
  })()
  return store[KEY]
}

async function image({ request }: { request: Request }) {
  return (await handler())(request)
}

export const Route = createFileRoute('/api/image')({
  server: {
    handlers: {
      GET: image,
      HEAD: image,
    },
  },
})
