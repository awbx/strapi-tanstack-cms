/**
 * A map pin: an OpenStreetMap map (Leaflet, loaded in the browser when the
 * field shows) where a click or a tap places the pin, Enter places it at
 * the map's centre, and latitude/longitude inputs that do the same without
 * the map (keyboard, screen readers, no JavaScript map). "Use my location"
 * asks the browser.
 *
 * Consent: OpenStreetMap's tile servers set no cookies and the map stores
 * nothing in the browser, so the map needs no cookie consent; the tile
 * requests do reach openstreetmap.org (the visitor's IP address), as the
 * privacy page should say. Swap TILE_URL for a self-hosted or commercial
 * tile server under heavy use (OSM's tile usage policy).
 */
import { LocateFixed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useController } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { controlId, useFormRuntime } from '../context'
import { FieldShell } from '../field-shell'
import { NATIVE_INPUT, type FieldProps } from './types'

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
// i18n-ignore: OpenStreetMap's required attribution, a proper name and a link
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

interface Point {
  lat: number
  lng: number
}

const round = (value: number) => Math.round(value * 1e6) / 1e6
const isPoint = (value: unknown): value is Point =>
  !!value && typeof value === 'object' && Number.isFinite((value as Point).lat) && Number.isFinite((value as Point).lng)

export function MapPinField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const t = useT()
  const { idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<import('leaflet').Map | null>(null)
  const marker = useRef<import('leaflet').CircleMarker | null>(null)
  const lib = useRef<typeof import('leaflet') | null>(null)
  const [locating, setLocating] = useState(false)
  const value = isPoint(field.value) ? field.value : undefined
  const ext = schema['x-cms'] ?? {}
  const center = isPoint(ext.center) ? ext.center : { lat: 48.8566, lng: 2.3522 }
  const zoom = typeof ext.zoom === 'number' ? ext.zoom : 12
  const onChange = useRef(field.onChange)
  onChange.current = field.onChange
  const [draft, setDraft] = useState<{ lat: string; lng: string }>({ lat: value ? String(value.lat) : '', lng: value ? String(value.lng) : '' })

  const place = (point: Point | undefined) => {
    onChange.current(point ? { lat: round(point.lat), lng: round(point.lng) } : undefined)
    setDraft(point ? { lat: String(round(point.lat)), lng: String(round(point.lng)) } : { lat: '', lng: '' })
  }

  // The map, once, in the browser.
  useEffect(() => {
    let cancelled = false
    void Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([L]) => {
      if (cancelled || !container.current || map.current) return
      const leaflet = (L as unknown as { default?: typeof import('leaflet') }).default ?? L
      const instance = leaflet.map(container.current, { center: value ?? center, zoom, scrollWheelZoom: false })
      leaflet.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(instance)
      instance.on('click', (event: import('leaflet').LeafletMouseEvent) => place(event.latlng))
      instance.getContainer().addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target === instance.getContainer()) {
          event.preventDefault()
          place(instance.getCenter())
        }
      })
      map.current = instance
      lib.current = leaflet
      if (value) marker.current = leaflet.circleMarker(value, { radius: 9, color: '#1d4ed8', weight: 3, fillOpacity: 0.6 }).addTo(instance)
    })
    return () => {
      cancelled = true
      map.current?.remove()
      map.current = null
      marker.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The pin follows the answer.
  useEffect(() => {
    const instance = map.current
    const leaflet = lib.current
    if (!instance || !leaflet) return
    if (!value) {
      marker.current?.remove()
      marker.current = null
      return
    }
    if (marker.current) marker.current.setLatLng(value)
    else marker.current = leaflet.circleMarker(value, { radius: 9, color: '#1d4ed8', weight: 3, fillOpacity: 0.6 }).addTo(instance)
  }, [value])

  const fromInputs = (next: { lat: string; lng: string }) => {
    setDraft(next)
    const lat = Number(next.lat)
    const lng = Number(next.lng)
    if (next.lat === '' && next.lng === '') onChange.current(undefined)
    else if (next.lat !== '' && next.lng !== '' && Number.isFinite(lat) && Number.isFinite(lng)) {
      onChange.current({ lat, lng })
      map.current?.panTo({ lat, lng })
    }
  }

  return (
    <FieldShell path={path} label={label} description={description} help={help ?? t('formBuilder.mapHelp')} required={required} disabled={disabled} group>
      {(control) => (
        <div className="flex flex-col gap-3">
          <div
            ref={container}
            tabIndex={0}
            role="application"
            aria-label={t('formBuilder.mapLabel', { label })}
            aria-describedby={control.describedBy}
            data-map-pin
            className={cn('relative z-0 h-72 w-full overflow-hidden rounded-xl border border-input bg-muted', disabled && 'pointer-events-none opacity-50')}
          />
          <div className="flex flex-wrap items-end gap-3">
            {(['lat', 'lng'] as const).map((key) => {
              const id = key === 'lat' ? control.id : controlId(idPrefix, `${path}-lng`)
              return (
                <div key={key} className="flex w-40 flex-col gap-1.5">
                  <label htmlFor={id} className="text-sm">
                    {key === 'lat' ? t('formBuilder.latitude') : t('formBuilder.longitude')}
                  </label>
                  <input
                    id={id}
                    ref={key === 'lat' ? field.ref : undefined}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={key === 'lat' ? -90 : -180}
                    max={key === 'lat' ? 90 : 180}
                    aria-invalid={control.invalid || undefined}
                    aria-describedby={control.describedBy}
                    disabled={disabled}
                    value={draft[key]}
                    onChange={(event) => fromInputs({ ...draft, [key]: event.target.value })}
                    onBlur={field.onBlur}
                    className={NATIVE_INPUT}
                  />
                </div>
              )
            })}
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={disabled || locating}
              onClick={() => {
                if (!navigator.geolocation) return
                setLocating(true)
                navigator.geolocation.getCurrentPosition(
                  (position) => {
                    setLocating(false)
                    const point = { lat: position.coords.latitude, lng: position.coords.longitude }
                    place(point)
                    map.current?.setView(point, Math.max(zoom, 15))
                  },
                  () => setLocating(false),
                  { enableHighAccuracy: true, timeout: 10_000 },
                )
              }}
            >
              <LocateFixed aria-hidden className="size-4" />
              {t('formBuilder.myLocation')}
            </Button>
          </div>
        </div>
      )}
    </FieldShell>
  )
}
