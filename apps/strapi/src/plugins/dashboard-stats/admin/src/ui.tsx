/**
 * Building blocks of the stats widgets: data loading, numbers, a daily bar
 * chart and proportion bars. Colours come from the admin theme (the Acme
 * palette, light and dark), never hard-coded.
 */
import * as React from 'react';
import { Box, Flex, Typography } from '@strapi/design-system';
import { Widget, useFetchClient } from '@strapi/strapi/admin';
import { Link as RouterLink } from 'react-router-dom';
import { styled, useTheme } from 'styled-components';

import type { DailySeries, StatsMap } from '../../shared/types';
import { PLUGIN_ID } from '../../shared/widgets';

type Colors = Record<string, string>;
export const useColors = () => (useTheme() as unknown as { colors: Colors }).colors;

/* ------------------------------------------------------------------ data */

type State<T> = { status: 'loading' } | { status: 'ok'; data: T } | { status: 'error' } | { status: 'forbidden' };

export function useStats<K extends keyof StatsMap>(widget: K): State<StatsMap[K]> {
  const { get } = useFetchClient();
  const [state, setState] = React.useState<State<StatsMap[K]>>({ status: 'loading' });
  React.useEffect(() => {
    let alive = true;
    get<{ data: StatsMap[K] }>(`/${PLUGIN_ID}/${widget}`)
      .then((res) => alive && setState({ status: 'ok', data: res.data.data }))
      .catch((error: { status?: number; response?: { status?: number } }) => {
        if (!alive) return;
        const status = error?.status ?? error?.response?.status;
        setState({ status: status === 403 ? 'forbidden' : 'error' });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget]);
  return state;
}

/** Loading, error and no-permission states as Strapi's own widgets show them. */
export function StatsBody<K extends keyof StatsMap>({ widget, children }: { widget: K; children: (data: StatsMap[K]) => React.ReactNode }) {
  const state = useStats(widget);
  if (state.status === 'loading') return <Widget.Loading />;
  if (state.status === 'forbidden') return <Widget.NoPermissions />;
  if (state.status === 'error') return <Widget.Error />;
  return <>{children(state.data)}</>;
}

/* ------------------------------------------------------------ formatting */

const numberFormat = new Intl.NumberFormat(undefined);
export const n = (value: number) => numberFormat.format(value);

export const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

export function bytes(value: number) {
  if (value < 1000) return `${value} B`;
  const units = ['kB', 'MB', 'GB', 'TB'];
  let v = value / 1000;
  let unit = 0;
  while (v >= 1000 && unit < units.length - 1) {
    v /= 1000;
    unit += 1;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[unit]}`;
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });
export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return '';
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return relative.format(seconds, 'second');
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 30) return relative.format(Math.round(seconds / 86400), 'day');
  if (abs < 86400 * 365) return relative.format(Math.round(seconds / (86400 * 30)), 'month');
  return relative.format(Math.round(seconds / (86400 * 365)), 'year');
}

const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const day = (iso: string) => dayFormat.format(new Date(iso));

export function duration(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

/* --------------------------------------------------------------- layout */

/** A big number with its label (and an optional hint under it). */
export function Kpi({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'danger' | 'warning' | 'success' }) {
  return (
    <Flex direction="column" alignItems="flex-start" gap={1} minWidth={0}>
      <Typography variant="sigma" textColor="neutral600">
        {label}
      </Typography>
      <Typography variant="beta" tag="p" fontWeight="bold" textColor={tone ? `${tone}600` : 'neutral800'} lineHeight="1">
        {value}
      </Typography>
      {hint ? (
        <Typography variant="pi" textColor="neutral600">
          {hint}
        </Typography>
      ) : null}
    </Flex>
  );
}

/** A small uppercase section heading inside a widget. */
export function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <Flex justifyContent="space-between" gap={2}>
        <Typography variant="sigma" textColor="neutral600">
          {title}
        </Typography>
        {aside}
      </Flex>
      {children}
    </Flex>
  );
}

/** A row that links into the admin (an entry, a list view). */
export const RowLink = styled(RouterLink)`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spaces[2]};
  min-width: 0;
  padding: ${({ theme }) => `${theme.spaces[1]} ${theme.spaces[2]}`};
  margin: 0 -${({ theme }) => theme.spaces[2]};
  border-radius: ${({ theme }) => theme.borderRadius};
  color: inherit;
  text-decoration: none;

  &:hover {
    background: ${({ theme }) => theme.colors.neutral100};
  }
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: -2px;
  }
`;

/** Inline link text in the primary colour. */
export const TextLink = styled(RouterLink)`
  color: ${({ theme }) => theme.colors.primary600};
  font-size: ${({ theme }) => theme.fontSizes[1]};
  font-weight: ${({ theme }) => theme.fontWeights.semiBold};
  text-decoration: none;
  white-space: nowrap;

  &:hover {
    text-decoration: underline;
  }
`;

export const Ellipsis = styled(Typography)`
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** Space between the widget's blocks; fills the fixed-height widget body. */
export function Stack({ gap = 4, children }: { gap?: number; children: React.ReactNode }) {
  return (
    <Flex direction="column" alignItems="stretch" gap={gap} paddingTop={1}>
      {children}
    </Flex>
  );
}

export const Dot = ({ color, size = 8 }: { color: string; size?: number }) => (
  <Box
    aria-hidden
    style={{ width: size, height: size, borderRadius: size, background: color, flex: 'none' }}
  />
);

/* --------------------------------------------------------------- charts */

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

const DAY = 86400000;

/**
 * Counts per day as thin columns (one per day, 2px apart, anchored to the
 * baseline), with a tooltip per day on hover; screen readers get the
 * total and the busiest day.
 */
export function DailyBars({ series, unit, height = 44 }: { series: DailySeries; unit: string; height?: number }) {
  const colors = useColors();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = React.useState<number | null>(null);
  const { values } = series;
  const max = Math.max(1, ...values);
  const gap = 2;
  const bar = width > 0 ? Math.max(1, (width - gap * (values.length - 1)) / values.length) : 0;
  const from = Date.parse(`${series.from}T00:00:00Z`);
  const dateOf = (i: number) => new Date(from + i * DAY).toISOString();
  const total = values.reduce((a, b) => a + b, 0);
  const peak = values.indexOf(Math.max(...values));
  const label = `${n(total)} ${unit} in the last ${values.length} days${total ? `, most on ${day(dateOf(peak))} (${n(values[peak])})` : ''}`;

  return (
    <Box ref={ref} position="relative" width="100%" onMouseLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} style={{ display: 'block', overflow: 'visible' }}>
          <title>{label}</title>
          <line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke={colors.neutral200} strokeWidth={1} />
          {values.map((value, i) => {
            const x = i * (bar + gap);
            const h = value ? Math.max(3, (value / max) * (height - 4)) : 0;
            const r = Math.min(2, bar / 2, h / 2);
            return (
              <g key={i}>
                {h > 0 && (
                  <path
                    d={`M${x},${height} V${height - h + r} Q${x},${height - h} ${x + r},${height - h} H${x + bar - r} Q${x + bar},${height - h} ${x + bar},${height - h + r} V${height} Z`}
                    fill={active === i ? colors.primary700 : colors.primary600}
                    opacity={active === null || active === i ? 1 : 0.55}
                  />
                )}
                <rect
                  x={x - gap / 2}
                  y={0}
                  width={bar + gap}
                  height={height}
                  fill="transparent"
                  onMouseEnter={() => setActive(i)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {active !== null && width > 0 && (
        <Box
          position="absolute"
          background="neutral900"
          hasRadius
          paddingLeft={2}
          paddingRight={2}
          paddingTop={1}
          paddingBottom={1}
          style={{
            bottom: height + 6,
            left: Math.min(Math.max(0, active * (bar + gap) + bar / 2 - 60), width - 120),
            width: 120,
            pointerEvents: 'none',
            textAlign: 'center',
            zIndex: 2,
          }}
        >
          <Typography variant="pi" textColor="neutral0">
            <strong>{n(values[active])}</strong> {unit} · {day(dateOf(active))}
          </Typography>
        </Box>
      )}
      <Flex justifyContent="space-between" paddingTop={1}>
        <Typography variant="pi" textColor="neutral500">
          {day(dateOf(0))}
        </Typography>
        <Typography variant="pi" textColor="neutral500">
          Today
        </Typography>
      </Flex>
    </Box>
  );
}

export interface Segment {
  label: string;
  value: number;
  color: string;
}

/** Parts of a whole as one horizontal bar (2px gaps, rounded ends). */
export function SegmentBar({ segments, height = 8 }: { segments: Segment[]; height?: number }) {
  const colors = useColors();
  const total = segments.reduce((a, s) => a + s.value, 0);
  const label = segments.map((s) => `${s.label} ${n(s.value)}`).join(', ');
  return (
    <Flex gap="2px" width="100%" role="img" aria-label={label} title={label} style={{ height }}>
      {total === 0 ? (
        <Box style={{ flex: 1, height, borderRadius: height / 2, background: colors.neutral150 }} />
      ) : (
        segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <Box key={s.label} style={{ flex: s.value, minWidth: 3, height, borderRadius: height / 2, background: s.color }} />
          ))
      )}
    </Flex>
  );
}

/** One proportion (0–1) on a track. */
export function Meter({ value, label, color }: { value: number; label: string; color?: string }) {
  const colors = useColors();
  const pct = Math.max(0, Math.min(1, value));
  return (
    <Box
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct * 100)}
      style={{ height: 6, borderRadius: 3, background: colors.neutral150, overflow: 'hidden' }}
    >
      <Box style={{ width: `${pct * 100}%`, minWidth: pct > 0 ? 3 : 0, height: '100%', borderRadius: 3, background: color ?? colors.primary600 }} />
    </Box>
  );
}

/** Legend entries: a dot, a label and the value, in text colours. */
export function Legend({ items }: { items: Segment[] }) {
  return (
    <Flex gap={3} wrap="wrap">
      {items.map((item) => (
        <Flex key={item.label} gap={1}>
          <Dot color={item.color} />
          <Typography variant="pi" textColor="neutral600">
            {item.label} <Typography variant="pi" fontWeight="bold" textColor="neutral800">{n(item.value)}</Typography>
          </Typography>
        </Flex>
      ))}
    </Flex>
  );
}
