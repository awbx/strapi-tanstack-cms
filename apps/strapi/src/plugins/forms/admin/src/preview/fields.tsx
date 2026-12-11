/**
 * The preview's widgets, one per field type (SPEC.md §9), on the design
 * system. They render the resolved form (texts as strings) and edit a
 * value; nothing is sent anywhere (files and signatures get a stand-in
 * reference, collection fields say where their options come from).
 */
import * as React from 'react';
import { useTheme } from 'styled-components';

import { Box, Button, Checkbox, Field, Flex, MultiSelect, MultiSelectOption, NumberInput, Radio, SingleSelect, SingleSelectOption, Textarea, TextInput, Typography } from '@strapi/design-system';
import { ArrowDown, ArrowUp, Star } from '@strapi/icons';

import { choiceOptions, COUNTRY_CODES, countryName, defaultText, fieldTypeOf, formatAnswer, LANGUAGE_CODES, languageName, safeLinkHref, type ControlElement, type DataFieldType, type JsonSchema } from '@cms/forms';

/** A file reference stand-in (the shape the server's `cms.fileRef` accepts). */
export const PREVIEW_REF = 'preview_file_reference_000000000'.slice(0, 32);

export interface WidgetProps {
  id: string;
  type: DataFieldType;
  schema: JsonSchema;
  control: ControlElement;
  value: unknown;
  onChange: (value: unknown) => void;
  locale: string;
  disabled: boolean;
  error?: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const options = (schema: JsonSchema) => choiceOptions(schema).map((option) => ({ value: option.value, label: typeof option.label === 'string' ? option.label : option.value, image: option.image, alt: typeof option.alt === 'string' ? option.alt : undefined }));
const ext = (schema: JsonSchema) => schema['x-cms'] ?? {};
const label = (value: unknown, fallback = '') => (typeof value === 'string' && value ? value : fallback);

function OtherChoice({ value, onChange, choices, locale, disabled, multiple, otherLabel }: { value: unknown; onChange: (value: unknown) => void; choices: string[]; locale: string; disabled: boolean; multiple?: boolean; otherLabel: string }) {
  const values = multiple ? (Array.isArray(value) ? (value as string[]) : []) : typeof value === 'string' ? [value] : [];
  const other = values.find((item) => !choices.includes(item));
  const [on, setOn] = React.useState(other !== undefined);
  return (
    <Flex direction="column" alignItems="stretch" gap={1}>
      <Checkbox
        disabled={disabled}
        checked={on}
        onCheckedChange={(checked: boolean) => {
          setOn(Boolean(checked));
          if (!checked) onChange(multiple ? values.filter((item) => choices.includes(item)) : undefined);
        }}
      >
        {otherLabel || defaultText('other', locale)}
      </Checkbox>
      {on && (
        <TextInput
          aria-label={otherLabel || defaultText('other', locale)}
          disabled={disabled}
          value={other ?? ''}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            const typed = event.target.value;
            onChange(multiple ? [...values.filter((item) => choices.includes(item)), ...(typed ? [typed] : [])] : typed || undefined);
          }}
        />
      )}
    </Flex>
  );
}

function Stars({ value, onChange, max, disabled, id }: { value: unknown; onChange: (value: unknown) => void; max: number; disabled: boolean; id: string }) {
  const theme = useTheme();
  const current = typeof value === 'number' ? value : 0;
  return (
    <Flex gap={1} role="radiogroup" aria-labelledby={`${id}-label`}>
      {Array.from({ length: max }, (_item, index) => index + 1).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={current === n}
          aria-label={String(n)}
          disabled={disabled}
          onClick={() => onChange(n)}
          style={{ background: 'none', border: 0, cursor: 'pointer', color: n <= current ? theme.colors.warning500 : theme.colors.neutral300, fontSize: 0, padding: 2 }}
        >
          <Star width="24px" height="24px" fill="currentColor" />
        </button>
      ))}
    </Flex>
  );
}

function Scale({ value, onChange, min, max, minLabel, maxLabel, disabled, id }: { value: unknown; onChange: (value: unknown) => void; min: number; max: number; minLabel: string; maxLabel: string; disabled: boolean; id: string }) {
  return (
    <Box>
      <Flex gap={1} wrap="wrap" role="radiogroup" aria-labelledby={`${id}-label`}>
        {Array.from({ length: max - min + 1 }, (_item, index) => min + index).map((n) => (
          <Button key={n} size="S" role="radio" aria-checked={value === n} variant={value === n ? 'default' : 'tertiary'} disabled={disabled} onClick={() => onChange(n)} style={{ minWidth: 36 }}>
            {n}
          </Button>
        ))}
      </Flex>
      {(minLabel || maxLabel) && (
        <Flex justifyContent="space-between" paddingTop={1}>
          <Typography variant="pi" textColor="neutral600">{minLabel}</Typography>
          <Typography variant="pi" textColor="neutral600">{maxLabel}</Typography>
        </Flex>
      )}
    </Box>
  );
}

function SignaturePad({ onChange, disabled, value }: { onChange: (value: unknown) => void; disabled: boolean; value: unknown }) {
  const theme = useTheme();
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * event.currentTarget.width, y: ((event.clientY - box.top) / box.height) * event.currentTarget.height };
  };
  return (
    <Box>
      <canvas
        ref={canvas}
        width={480}
        height={140}
        aria-label="Signature"
        style={{ width: '100%', maxWidth: 480, height: 140, border: `1px dashed ${theme.colors.neutral300}`, borderRadius: 4, touchAction: 'none', background: theme.colors.neutral0 }}
        onPointerDown={(event) => {
          if (disabled) return;
          drawing.current = true;
          const context = event.currentTarget.getContext('2d')!;
          context.strokeStyle = theme.colors.neutral800;
          const { x, y } = point(event);
          context.beginPath();
          context.moveTo(x, y);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const context = event.currentTarget.getContext('2d')!;
          const { x, y } = point(event);
          context.lineWidth = 2;
          context.lineTo(x, y);
          context.stroke();
        }}
        onPointerUp={() => {
          if (drawing.current) onChange(PREVIEW_REF);
          drawing.current = false;
        }}
      />
      {value ? (
        <Button
          variant="tertiary"
          size="S"
          onClick={() => {
            canvas.current?.getContext('2d')?.clearRect(0, 0, 480, 140);
            onChange(undefined);
          }}
        >
          Clear
        </Button>
      ) : null}
    </Box>
  );
}

function MapPin({ schema, value, onChange, disabled }: { schema: JsonSchema; value: unknown; onChange: (value: unknown) => void; disabled: boolean }) {
  const theme = useTheme();
  const center = (ext(schema).center as { lat: number; lng: number } | undefined) ?? { lat: 48.8566, lng: 2.3522 };
  const zoom = Number(ext(schema).zoom ?? 12);
  const span = 360 / 2 ** Math.max(1, zoom - 1);
  const pin = value as { lat: number; lng: number } | undefined;
  const at = (point: { lat: number; lng: number }) => ({ left: `${50 + ((point.lng - center.lng) / span) * 100}%`, top: `${50 - ((point.lat - center.lat) / span) * 100}%` });
  return (
    <Box>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label="Map: click to place the pin"
        onClick={(event) => {
          if (disabled) return;
          const box = event.currentTarget.getBoundingClientRect();
          const lng = center.lng + ((event.clientX - box.left) / box.width - 0.5) * span;
          const lat = center.lat - ((event.clientY - box.top) / box.height - 0.5) * span;
          onChange({ lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 });
        }}
        onKeyDown={(event) => event.key === 'Enter' && !disabled && onChange(center)}
        style={{
          position: 'relative',
          height: 180,
          borderRadius: 4,
          border: `1px solid ${theme.colors.neutral200}`,
          cursor: 'crosshair',
          background: `repeating-linear-gradient(0deg,${theme.colors.neutral100} 0 23px,${theme.colors.neutral200} 23px 24px),repeating-linear-gradient(90deg,transparent 0 23px,${theme.colors.neutral200} 23px 24px)`,
        }}
      >
        {pin && <span aria-hidden style={{ position: 'absolute', transform: 'translate(-50%,-100%)', fontSize: 24, ...at(pin) }}>📍</span>}
      </div>
      <Typography variant="pi" textColor="neutral600">
        {pin ? `${pin.lat}, ${pin.lng}` : 'OpenStreetMap on the site'}
      </Typography>
    </Box>
  );
}

function Ranking({ choices, value, onChange, disabled }: { choices: Array<{ value: string; label: string }>; value: unknown; onChange: (value: unknown) => void; disabled: boolean }) {
  const order = Array.isArray(value) && value.length === choices.length ? (value as string[]) : choices.map((choice) => choice.value);
  const move = (index: number, delta: number) => {
    const next = [...order];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    onChange(next);
  };
  return (
    <Flex tag="ol" direction="column" alignItems="stretch" gap={1} style={{ listStyle: 'none', padding: 0, margin: 0 }}>
      {order.map((item, index) => (
        <Flex tag="li" key={item} gap={2} padding={2} background="neutral100" hasRadius>
          <Typography fontWeight="bold">{index + 1}.</Typography>
          <Box flex="1"><Typography>{choices.find((choice) => choice.value === item)?.label ?? item}</Typography></Box>
          <Button size="S" variant="ghost" aria-label={`Move ${item} up`} disabled={disabled || index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
          <Button size="S" variant="ghost" aria-label={`Move ${item} down`} disabled={disabled || index === order.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
        </Flex>
      ))}
    </Flex>
  );
}

const DURATION = /^PT(?:(\d+)H)?(?:(\d+)M)?$/;

/** The widget of a field type. Labels, help and errors are drawn by the caller. */
export function Widget(props: WidgetProps) {
  const theme = useTheme();
  const { id, type, schema, control, value, onChange, locale, disabled } = props;
  const x = ext(schema);
  const ui = control['x-cms'] ?? {};
  const placeholder = label(ui.placeholder);
  const input = (inputType: string, extra: Record<string, unknown> = {}) => (
    <TextInput id={id} type={inputType} disabled={disabled} placeholder={placeholder} value={text(value)} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value || undefined)} {...extra} />
  );
  const choices = options(type === 'multiSelect' || type === 'checkboxes' || type === 'ranking' || schema.type === 'array' ? schema : schema);
  const otherLabel = label(x.otherLabel, defaultText('other', locale));

  switch (type) {
    case 'shortText':
      return input('text');
    case 'email':
      return input('email', { autoComplete: 'email' });
    case 'url':
      return input('url');
    case 'password':
      return input('password', x.pin ? { inputMode: 'numeric' } : {});
    case 'phone':
      return input('tel', { placeholder: placeholder || '+33 6 12 34 56 78', onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value.replace(/[\s().-]/g, '') || undefined) });
    case 'longText':
      return <Textarea id={id} disabled={disabled} placeholder={placeholder} value={text(value)} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value || undefined)} />;
    case 'richText': {
      const plain = value && typeof value === 'object' ? formatAnswer('richText', schema, value, locale) : '';
      return (
        <Box>
          <Flex gap={1} padding={1} background="neutral100" hasRadius aria-hidden>
            <Typography fontWeight="bold">B</Typography>
            <Typography style={{ fontStyle: 'italic' }}>I</Typography>
            <Typography textColor="primary600">link</Typography>
          </Flex>
          <Textarea
            id={id}
            disabled={disabled}
            value={plain}
            onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => {
              const lines = event.target.value.split('\n');
              onChange(event.target.value ? { type: 'doc', content: lines.map((line) => ({ type: 'paragraph', ...(line ? { content: [{ type: 'text', text: line }] } : {}) })) } : undefined);
            }}
          />
        </Box>
      );
    }
    case 'number':
    case 'currency':
    case 'percentage':
      return (
        <Flex gap={2}>
          <Box flex="1">
            <NumberInput id={id} disabled={disabled} placeholder={placeholder} step={schema.multipleOf} value={typeof value === 'number' ? value : undefined} onValueChange={(next: number | undefined) => onChange(next)} />
          </Box>
          {type === 'currency' && <Typography fontWeight="bold">{String(x.currency ?? 'EUR')}</Typography>}
          {type === 'percentage' && <Typography fontWeight="bold">%</Typography>}
        </Flex>
      );
    case 'slider': {
      const min = schema.minimum ?? 0;
      const max = schema.maximum ?? 100;
      const current = typeof value === 'number' ? value : Number(schema.default ?? min);
      return (
        <Box>
          <Flex gap={2}>
            <input id={id} type="range" min={min} max={max} step={schema.multipleOf ?? 1} disabled={disabled} value={current} onChange={(event) => onChange(Number(event.target.value))} style={{ flex: 1 }} />
            <Typography fontWeight="bold">{current}</Typography>
          </Flex>
          {(x.minLabel || x.maxLabel) && (
            <Flex justifyContent="space-between">
              <Typography variant="pi">{label(x.minLabel)}</Typography>
              <Typography variant="pi">{label(x.maxLabel)}</Typography>
            </Flex>
          )}
        </Box>
      );
    }
    case 'date':
      return input('date');
    case 'time':
      return input('time', { step: 60, value: text(value).slice(0, 5), onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value ? `${event.target.value}:00` : undefined) });
    case 'datetime':
      return input('datetime-local', {
        value: text(value).slice(0, 16),
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value ? new Date(event.target.value).toISOString().replace(/\.\d{3}Z$/, 'Z') : undefined),
      });
    case 'dateRange': {
      const range = (value as { start?: string; end?: string }) ?? {};
      const set = (key: 'start' | 'end', next: string) => onChange({ ...range, [key]: next || undefined });
      return (
        <Flex gap={2}>
          <TextInput aria-label="From" type="date" disabled={disabled} value={range.start ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => set('start', event.target.value)} />
          <Typography>→</Typography>
          <TextInput aria-label="To" type="date" disabled={disabled} value={range.end ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => set('end', event.target.value)} />
        </Flex>
      );
    }
    case 'duration': {
      const match = DURATION.exec(text(value)) ?? [];
      const hours = Number(match[1] ?? 0);
      const minutes = Number(match[2] ?? 0);
      const set = (h: number, m: number) => onChange(h || m ? `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}` : undefined);
      return (
        <Flex gap={2}>
          <NumberInput aria-label="Hours" disabled={disabled} value={hours} onValueChange={(next: number | undefined) => set(next ?? 0, minutes)} />
          <Typography>h</Typography>
          <NumberInput aria-label="Minutes" disabled={disabled} value={minutes} onValueChange={(next: number | undefined) => set(hours, next ?? 0)} />
          <Typography>min</Typography>
        </Flex>
      );
    }
    case 'select':
    case 'collection': {
      if (type === 'collection') {
        const source = (x.source as { collection?: string } | undefined)?.collection ?? '';
        return (
          <Box>
            <SingleSelect id={id} disabled placeholder={placeholder || '—'} value="" onChange={() => undefined}>
              <SingleSelectOption value="">—</SingleSelectOption>
            </SingleSelect>
            <Typography variant="pi" textColor="neutral600">Published “{source}” entries, loaded on the site.</Typography>
          </Box>
        );
      }
      const values = choices.map((choice) => choice.value);
      const current = typeof value === 'string' && values.includes(value) ? value : '';
      return (
        <Flex direction="column" alignItems="stretch" gap={1}>
          <SingleSelect id={id} disabled={disabled} placeholder={placeholder || '—'} value={current} onClear={() => onChange(undefined)} onChange={(next: string | number) => onChange(String(next))}>
            {choices.map((choice) => (
              <SingleSelectOption key={choice.value} value={choice.value}>{choice.label}</SingleSelectOption>
            ))}
          </SingleSelect>
          {x.allowOther ? <OtherChoice value={value} onChange={onChange} choices={values} locale={locale} disabled={disabled} otherLabel={otherLabel} /> : null}
        </Flex>
      );
    }
    case 'multiSelect': {
      const values = choices.map((choice) => choice.value);
      const current = Array.isArray(value) ? (value as string[]) : [];
      return (
        <Flex direction="column" alignItems="stretch" gap={1}>
          <MultiSelect id={id} disabled={disabled} withTags placeholder={placeholder || '—'} value={current.filter((item) => values.includes(item))} onChange={(next: string[]) => onChange([...next, ...current.filter((item) => !values.includes(item))])}>
            {choices.map((choice) => (
              <MultiSelectOption key={choice.value} value={choice.value}>{choice.label}</MultiSelectOption>
            ))}
          </MultiSelect>
          {x.allowOther ? <OtherChoice multiple value={value} onChange={onChange} choices={values} locale={locale} disabled={disabled} otherLabel={otherLabel} /> : null}
        </Flex>
      );
    }
    case 'radio': {
      const values = choices.map((choice) => choice.value);
      return (
        <Flex direction="column" alignItems="stretch" gap={1}>
          <Radio.Group aria-labelledby={`${id}-label`} disabled={disabled} value={typeof value === 'string' && values.includes(value) ? value : ''} onValueChange={(next: string) => onChange(next)}>
            {choices.map((choice) => (
              <Radio.Item key={choice.value} value={choice.value}>{choice.label}</Radio.Item>
            ))}
          </Radio.Group>
          {x.allowOther ? <OtherChoice value={value} onChange={onChange} choices={values} locale={locale} disabled={disabled} otherLabel={otherLabel} /> : null}
        </Flex>
      );
    }
    case 'checkboxes': {
      const values = choices.map((choice) => choice.value);
      const current = Array.isArray(value) ? (value as string[]) : [];
      return (
        <Flex direction="column" alignItems="stretch" gap={1} role="group" aria-labelledby={`${id}-label`}>
          {choices.map((choice) => (
            <Checkbox key={choice.value} disabled={disabled} checked={current.includes(choice.value)} onCheckedChange={(checked: boolean) => onChange(checked ? [...current, choice.value] : current.filter((item) => item !== choice.value))}>
              {choice.label}
            </Checkbox>
          ))}
          {x.allowOther ? <OtherChoice multiple value={value} onChange={onChange} choices={values} locale={locale} disabled={disabled} otherLabel={otherLabel} /> : null}
        </Flex>
      );
    }
    case 'yesNo':
      return (
        <Flex gap={2} role="radiogroup" aria-labelledby={`${id}-label`}>
          {[true, false].map((answer) => (
            <Button key={String(answer)} role="radio" aria-checked={value === answer} variant={value === answer ? 'default' : 'tertiary'} disabled={disabled} onClick={() => onChange(answer)}>
              {answer ? label(x.yesLabel, defaultText('yes', locale)) : label(x.noLabel, defaultText('no', locale))}
            </Button>
          ))}
        </Flex>
      );
    case 'imageChoice': {
      const multiple = schema.type === 'array';
      const current = multiple ? (Array.isArray(value) ? (value as string[]) : []) : [value];
      return (
        <Flex gap={2} wrap="wrap" role={multiple ? 'group' : 'radiogroup'} aria-labelledby={`${id}-label`}>
          {choices.map((choice) => {
            const selected = current.includes(choice.value);
            return (
              <button
                key={choice.value}
                type="button"
                role={multiple ? 'checkbox' : 'radio'}
                aria-checked={selected}
                disabled={disabled}
                onClick={() => onChange(multiple ? (selected ? (current as string[]).filter((item) => item !== choice.value) : [...(current as string[]), choice.value]) : choice.value)}
                style={{ width: 120, padding: 6, borderRadius: 6, border: `2px solid ${selected ? theme.colors.primary600 : theme.colors.neutral200}`, background: theme.colors.neutral0, cursor: 'pointer' }}
              >
                {choice.image ? <img src={choice.image} alt={choice.alt ?? ''} style={{ width: '100%', height: 80, objectFit: 'cover', borderRadius: 4 }} /> : <div style={{ height: 80, background: theme.colors.primary100, borderRadius: 4 }} />}
                <Typography variant="pi">{choice.label}</Typography>
              </button>
            );
          })}
        </Flex>
      );
    }
    case 'rating':
      return <Stars id={id} value={value} onChange={onChange} max={schema.maximum ?? 5} disabled={disabled} />;
    case 'scale':
      return <Scale id={id} value={value} onChange={onChange} min={schema.minimum ?? 1} max={schema.maximum ?? 5} minLabel={label(x.minLabel)} maxLabel={label(x.maxLabel)} disabled={disabled} />;
    case 'matrix': {
      const rows = Object.entries(schema.properties ?? {});
      const columns = rows.length ? options(rows[0][1]) : [];
      const current = (value as Record<string, string>) ?? {};
      return (
        <Box style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th />
                {columns.map((column) => (
                  <th key={column.value} scope="col"><Typography variant="pi">{column.label}</Typography></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([row, rowSchema]) => (
                <tr key={row}>
                  <th scope="row" style={{ textAlign: 'left' }}><Typography variant="omega">{label(rowSchema.title, row)}</Typography></th>
                  {columns.map((column) => (
                    <td key={column.value} style={{ textAlign: 'center', padding: 4 }}>
                      <input type="radio" name={`${id}-${row}`} aria-label={`${label(rowSchema.title, row)}: ${column.label}`} disabled={disabled} checked={current[row] === column.value} onChange={() => onChange({ ...current, [row]: column.value })} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
      );
    }
    case 'ranking':
      return <Ranking choices={choices} value={value} onChange={onChange} disabled={disabled} />;
    case 'fullName': {
      const current = (value as { first?: string; last?: string }) ?? {};
      const fr = locale.startsWith('fr');
      return (
        <Flex gap={2}>
          <TextInput aria-label={fr ? 'Prénom' : 'First name'} placeholder={fr ? 'Prénom' : 'First name'} disabled={disabled} value={current.first ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...current, first: event.target.value || undefined })} />
          <TextInput aria-label={fr ? 'Nom' : 'Last name'} placeholder={fr ? 'Nom' : 'Last name'} disabled={disabled} value={current.last ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...current, last: event.target.value || undefined })} />
        </Flex>
      );
    }
    case 'address': {
      const current = (value as Record<string, string | undefined>) ?? {};
      const fr = locale.startsWith('fr');
      const part = (key: string, en: string, french: string) => (
        <TextInput aria-label={fr ? french : en} placeholder={fr ? french : en} disabled={disabled} value={current[key] ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...current, [key]: event.target.value || undefined })} />
      );
      return (
        <Flex direction="column" alignItems="stretch" gap={2}>
          {part('line1', 'Address', 'Adresse')}
          {part('line2', 'Address line 2', "Complément d'adresse")}
          <Flex gap={2}>
            {part('postalCode', 'Postal code', 'Code postal')}
            {part('city', 'City', 'Ville')}
          </Flex>
          {part('region', 'State / region', 'Région')}
          <SingleSelect aria-label={fr ? 'Pays' : 'Country'} placeholder={fr ? 'Pays' : 'Country'} disabled={disabled} value={current.country ?? ''} onChange={(next: string | number) => onChange({ ...current, country: String(next) })}>
            {COUNTRY_CODES.map((code) => (
              <SingleSelectOption key={code} value={code}>{countryName(code, locale)}</SingleSelectOption>
            ))}
          </SingleSelect>
        </Flex>
      );
    }
    case 'country':
    case 'language': {
      const codes = type === 'country' ? COUNTRY_CODES : LANGUAGE_CODES;
      const name = type === 'country' ? countryName : languageName;
      return (
        <SingleSelect id={id} disabled={disabled} placeholder={placeholder || '—'} value={text(value)} onChange={(next: string | number) => onChange(String(next))}>
          {[...codes]
            .map((code) => ({ code, name: name(code, locale) }))
            .sort((a, b) => a.name.localeCompare(b.name, locale))
            .map(({ code, name: shown }) => (
              <SingleSelectOption key={code} value={code}>{shown}</SingleSelectOption>
            ))}
        </SingleSelect>
      );
    }
    case 'file':
    case 'imageCapture': {
      const accept = Array.isArray(x.accept) ? (x.accept as string[]).join(',') : undefined;
      const max = schema.maxItems ?? 1;
      return (
        <Box>
          <input
            id={id}
            type="file"
            disabled={disabled}
            accept={accept}
            multiple={max > 1}
            {...(type === 'imageCapture' ? { capture: 'environment' } : {})}
            onChange={(event) => onChange(event.target.files?.length ? Array.from(event.target.files).slice(0, max).map(() => PREVIEW_REF) : undefined)}
          />
          <Typography variant="pi" textColor="neutral600" tag="p">
            {accept} · {Math.round(Number(x.maxFileSize ?? 0) / 1024 / 1024) || '?'} MB {max > 1 ? `· ${max}` : ''}
          </Typography>
        </Box>
      );
    }
    case 'signature':
      return <SignaturePad value={value} onChange={onChange} disabled={disabled} />;
    case 'mapPin':
      return <MapPin schema={schema} value={value} onChange={onChange} disabled={disabled} />;
    case 'color':
      return (
        <Flex gap={2}>
          <input id={id} type="color" disabled={disabled} value={text(value) || '#000000'} onChange={(event) => onChange(event.target.value)} />
          <Typography>{text(value)}</Typography>
        </Flex>
      );
    case 'consent': {
      const link = x.link as { href?: string; label?: string } | undefined;
      // Only http(s), mailto and site paths (no javascript: in the admin's own origin).
      const href = safeLinkHref(link?.href);
      return (
        <Flex gap={2} wrap="wrap">
          <Checkbox id={id} disabled={disabled} checked={value === true} onCheckedChange={(checked: boolean) => onChange(checked ? true : undefined)}>
            {label(schema.title)}
          </Checkbox>
          {link && href && (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {label(link.label, href)}
            </a>
          )}
        </Flex>
      );
    }
    case 'calculated':
      return (
        <Box padding={2} background="neutral100" hasRadius>
          <Typography id={id} fontWeight="bold" aria-live="polite">
            {value === undefined || value === null ? '—' : formatAnswer('calculated', schema, value, locale)}
          </Typography>
        </Box>
      );
    case 'hidden':
    case 'repeater':
      return null;
    default:
      return input('text');
  }
}

/** Field types whose own widget shows the label (consent's text is its title). */
export const OWN_LABEL = new Set<DataFieldType>(['consent']);

export const typeOf = (schema: JsonSchema | undefined): DataFieldType => fieldTypeOf(schema) ?? 'shortText';

export { Field };
