/**
 * Live preview of a definition, as a visitor sees it: resolved for a
 * locale (`resolveForm`), conditions, steps with skip logic, calculations
 * and piping from @cms/forms (the same code as the site and the server),
 * validation with `validateSubmission`. Desktop or mobile width. Nothing is
 * sent: "Submit" checks the answers and shows what would be stored.
 */
import * as React from 'react';

import { Alert, Box, Button, Divider, Field, Flex, ProgressBar, Typography } from '@strapi/design-system';

import {
  pipe,
  resolveForm,
  schemaAt,
  scopeToPath,
  settle,
  stepPath,
  validateSubmission,
  type ControlElement,
  type FieldError,
  type FormDefinition,
  type LabelElement,
  type ResolvedForm,
  type UISchemaElement,
} from '@cms/forms';

import { useT } from '../utils/i18n';
import { OWN_LABEL, typeOf, Widget } from './fields';

type Answers = Record<string, unknown>;

function getAt(data: unknown, path: string[]): unknown {
  return path.reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined), data);
}

function setAt(data: Answers, path: string[], value: unknown): Answers {
  const next = structuredClone(data);
  let at: Record<string, unknown> = next;
  path.slice(0, -1).forEach((key, index) => {
    const following = path[index + 1];
    if (at[key] === undefined || at[key] === null || typeof at[key] !== 'object') at[key] = /^\d+$/.test(following) ? [] : {};
    at = at[key] as Record<string, unknown>;
  });
  const last = path[path.length - 1];
  if (value === undefined) delete at[last];
  else at[last] = value;
  return next;
}

interface Context {
  form: ResolvedForm;
  data: Answers;
  visible: (path: string) => boolean;
  enabled: (path: string) => boolean;
  required: (path: string) => boolean;
  errors: Map<string, string>;
  setValue: (path: string[], value: unknown) => void;
  text: (value: unknown) => string;
}

function Element({ element, prefix, fieldPrefix, ctx }: { element: UISchemaElement; prefix: string[]; fieldPrefix: string[]; ctx: Context }) {
  const { t } = useT();
  const { form } = ctx;
  if (element.type === 'Label') {
    const label = element as LabelElement;
    const widget = label['x-cms']?.widget ?? 'paragraph';
    const content = ctx.text(label.text);
    switch (widget) {
      case 'heading': {
        const level = Math.min(4, Math.max(2, Number(label['x-cms']?.level ?? 2)));
        return <Typography tag={`h${level}` as 'h2'} variant={level === 2 ? 'beta' : level === 3 ? 'delta' : 'epsilon'}>{content}</Typography>;
      }
      case 'image': {
        const src = label['x-cms']?.src;
        return src ? <img src={String(src)} alt={ctx.text(label['x-cms']?.alt)} style={{ maxWidth: '100%', borderRadius: 4 }} /> : <Box padding={6} background="neutral150" hasRadius><Typography textColor="neutral600">{t('preview.noImage', 'Image')}</Typography></Box>;
      }
      case 'divider':
        return <Divider />;
      case 'captcha':
        return (
          <Box padding={3} background="neutral100" hasRadius borderStyle="dashed" borderWidth="1px" borderColor="neutral300">
            <Typography variant="pi" textColor="neutral600">{t('preview.captcha', 'CAPTCHA (Turnstile) — shown on the site when it is configured')}</Typography>
          </Box>
        );
      default:
        return <Typography tag="p" style={{ whiteSpace: 'pre-wrap' }}>{content}</Typography>;
    }
  }
  if (element.type === 'Group' || element.type === 'VerticalLayout' || element.type === 'HorizontalLayout') {
    const children = (element.elements ?? []).map((child, index) => <Element key={index} element={child} prefix={prefix} fieldPrefix={fieldPrefix} ctx={ctx} />);
    if (element.type === 'HorizontalLayout') return <Flex gap={4} alignItems="flex-start">{children.map((child, index) => <Box key={index} flex="1">{child}</Box>)}</Flex>;
    if (element.type === 'Group') {
      return (
        <Box tag="fieldset" padding={4} hasRadius borderColor="neutral200" borderStyle="solid" borderWidth="1px" style={{ margin: 0 }}>
          {element.label ? <Typography tag="legend" variant="delta" style={{ padding: '0 4px' }}>{ctx.text(element.label)}</Typography> : null}
          <Flex direction="column" alignItems="stretch" gap={4}>{children}</Flex>
        </Box>
      );
    }
    return <Flex direction="column" alignItems="stretch" gap={4}>{children}</Flex>;
  }
  if (element.type !== 'Control') return null;
  const control = element as ControlElement;
  const own = scopeToPath(control.scope);
  if (!own) return null;
  const path = [...prefix, ...own];
  const key = path.join('.');
  const fieldPath = [...fieldPrefix, ...own];
  const schema = schemaAt(form.schema, fieldPath);
  if (!schema) return null;
  // A control hidden by its own rule or a parent's: the field state knows (it includes the parents).
  if (!ctx.visible(key)) return null;
  const type = typeOf(schema);
  if (type === 'hidden') return null;
  const id = `preview-${key.replace(/\./g, '-')}`;
  const required = ctx.required(key);
  const disabled = !ctx.enabled(key) || type === 'calculated';
  const error = ctx.errors.get(key);
  const label = ctx.text(schema.title) || own[own.length - 1];
  const help = ctx.text(control['x-cms']?.help);
  const description = ctx.text(schema.description);

  if (type === 'repeater') {
    const items = Array.isArray(getAt(ctx.data, path)) ? (getAt(ctx.data, path) as unknown[]) : [];
    const detail = (control.options as { detail?: UISchemaElement } | undefined)?.detail;
    const max = schema.maxItems ?? 20;
    return (
      <Box tag="fieldset" padding={4} hasRadius borderColor={error ? 'danger600' : 'neutral200'} borderStyle="solid" borderWidth="1px" style={{ margin: 0 }}>
        <Typography tag="legend" variant="delta" id={`${id}-label`} style={{ padding: '0 4px' }}>{label}{required ? ' *' : ''}</Typography>
        {description && <Typography tag="p" variant="pi" textColor="neutral600">{description}</Typography>}
        <Flex direction="column" alignItems="stretch" gap={3}>
          {items.map((_item, index) => (
            <Box key={index} padding={3} background="neutral100" hasRadius>
              <Flex justifyContent="space-between" paddingBottom={2}>
                <Typography variant="sigma">#{index + 1}</Typography>
                <Button variant="danger-light" size="S" disabled={disabled} onClick={() => ctx.setValue(path, items.filter((_entry, at) => at !== index))}>
                  {ctx.text(schema['x-cms']?.removeLabel) || t('preview.remove', 'Remove')}
                </Button>
              </Flex>
              {detail && <Element element={detail} prefix={[...path, String(index)]} fieldPrefix={fieldPath} ctx={ctx} />}
            </Box>
          ))}
          <Box>
            <Button variant="secondary" size="S" disabled={disabled || items.length >= max} onClick={() => ctx.setValue(path, [...items, {}])}>
              {ctx.text(schema['x-cms']?.addLabel) || t('preview.add', 'Add')}
            </Button>
          </Box>
          {error && <Typography variant="pi" textColor="danger600" role="alert">{error}</Typography>}
        </Flex>
      </Box>
    );
  }

  return (
    <Field.Root id={id} name={key} error={error} hint={help || undefined} required={required}>
      {!OWN_LABEL.has(type) && <Field.Label id={`${id}-label`}>{label}</Field.Label>}
      {description && <Typography tag="p" variant="pi" textColor="neutral600">{description}</Typography>}
      <Widget id={id} type={type} schema={schema} control={control} value={getAt(ctx.data, path)} onChange={(value) => ctx.setValue(path, value)} locale={form.locale} disabled={disabled} error={error} />
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

export interface PreviewProps {
  definition: FormDefinition;
  locale: string;
  device: 'desktop' | 'mobile';
  title?: string;
}

export function Preview({ definition, locale, device, title }: PreviewProps) {
  const { t } = useT();
  const form = React.useMemo(() => {
    try {
      return resolveForm(definition, locale);
    } catch {
      return null;
    }
  }, [definition, locale]);
  const [answers, setAnswers] = React.useState<Answers>({});
  const [errors, setErrors] = React.useState<FieldError[]>([]);
  const [stepIndex, setStepIndex] = React.useState(0);
  const [done, setDone] = React.useState<Answers | null>(null);

  // Prefill from URL parameters is shown with the hidden fields; defaults apply.
  const settled = React.useMemo(() => {
    if (!form) return null;
    try {
      return settle(structuredClone(answers), form);
    } catch {
      return null;
    }
  }, [answers, form]);

  if (!form || !settled) return <Alert variant="danger" title={t('preview.broken', 'The form cannot be shown')}>{t('preview.brokenHint', 'Fix the errors listed in the JSON tab.')}</Alert>;

  const data = settled.data;
  const state = settled.state;
  const errorMap = new Map(errors.map((error) => [error.path.join('.'), error.message]));
  const ctx: Context = {
    form,
    data,
    visible: (path) => state.fields.get(path)?.visible ?? !settled.hidden.has(path),
    enabled: (path) => state.fields.get(path)?.enabled ?? true,
    required: (path) => state.fields.get(path)?.required ?? false,
    errors: errorMap,
    setValue: (path, value) => {
      setAnswers((current) => setAt(current, path, value));
      setErrors((current) => current.filter((error) => error.path.join('.') !== path.join('.')));
    },
    text: (value) => (typeof value === 'string' && value ? pipe(value, form, data) : ''),
  };

  const steps = form.uischema.type === 'Categorization' ? form.uischema.elements : [];
  const path = steps.length ? stepPath(form.uischema, data) : [];
  const current = steps.length ? (path[Math.min(stepIndex, path.length - 1)] ?? 0) : -1;
  const position = Math.min(stepIndex, Math.max(0, path.length - 1));
  const isLast = !steps.length || position >= path.length - 1;

  const check = (step?: number) => {
    const result = validateSubmission(form, answers, step === undefined ? {} : { step });
    setErrors(result.errors);
    return result;
  };
  const next = () => {
    if (check(current).ok) {
      setErrors([]);
      setStepIndex(position + 1);
    }
  };
  const submit = () => {
    const result = check();
    if (result.ok) setDone(result.data);
  };
  const reset = () => {
    setAnswers({});
    setErrors([]);
    setStepIndex(0);
    setDone(null);
  };

  const width = device === 'mobile' ? 375 : '100%';
  const body = steps.length ? steps[current] : form.uischema;

  return (
    <Box
      background="neutral0"
      padding={device === 'mobile' ? 4 : 6}
      hasRadius
      shadow="tableShadow"
      borderColor={device === 'mobile' ? 'neutral800' : undefined}
      borderStyle={device === 'mobile' ? 'solid' : undefined}
      borderWidth={device === 'mobile' ? '8px' : undefined}
      style={{ width, maxWidth: '100%', margin: '0 auto', borderRadius: device === 'mobile' ? 24 : undefined }}
      lang={form.locale}
      data-testid="form-preview"
    >
      {title && <Typography tag="h1" variant="alpha" style={{ display: 'block', marginBottom: 16 }}>{title}</Typography>}
      {done ? (
        <Flex direction="column" alignItems="stretch" gap={3}>
          <Alert variant="success" title={t('preview.valid', 'These answers are valid')} closeLabel={t('preview.close', 'Close')} onClose={reset}>
            {t('preview.validHint', 'Nothing was sent. This is what the server would store:')}
          </Alert>
          <Box tag="pre" padding={3} background="neutral100" hasRadius style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{JSON.stringify(done, null, 2)}</Box>
          <Button variant="secondary" onClick={reset}>{t('preview.again', 'Start again')}</Button>
        </Flex>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (isLast) submit();
            else next();
          }}
        >
          <Flex direction="column" alignItems="stretch" gap={4}>
            {steps.length > 0 && form.settings.progress !== 'none' && (
              <Box>
                <Typography variant="sigma" textColor="neutral600">
                  {t('preview.step', 'Step {n} of {total}', { n: position + 1, total: path.length })}
                  {steps[current]?.label ? ` · ${ctx.text(steps[current].label)}` : ''}
                </Typography>
                {form.settings.progress === 'bar' ? (
                  <ProgressBar value={((position + 1) / Math.max(1, path.length)) * 100} />
                ) : (
                  <Flex gap={1} paddingTop={1}>
                    {path.map((step, index) => (
                      <Box key={step} flex="1" height="4px" background={index <= position ? 'primary600' : 'neutral200'} hasRadius />
                    ))}
                  </Flex>
                )}
              </Box>
            )}
            {body && <Element element={steps.length ? ({ type: 'VerticalLayout', elements: (body as { elements: UISchemaElement[] }).elements } as UISchemaElement) : body} prefix={[]} fieldPrefix={[]} ctx={ctx} />}
            {errors.some((error) => error.path.length === 0) && <Alert variant="danger" title="">{errors.filter((error) => error.path.length === 0).map((error) => error.message).join(' ')}</Alert>}
            <Flex gap={2} justifyContent="space-between">
              {steps.length > 0 && position > 0 ? (
                <Button variant="tertiary" onClick={() => setStepIndex(position - 1)}>{form.settings.previousLabel}</Button>
              ) : (
                <span />
              )}
              <Button type="submit">{isLast ? form.settings.submitLabel : form.settings.nextLabel}</Button>
            </Flex>
          </Flex>
        </form>
      )}
    </Box>
  );
}
