# `@cms/forms`: the form definition contract

Version 1 (`definition.version: 1`). This is the contract between the
Strapi plugin (`apps/strapi/src/plugins/forms`), the admin builder and the
site renderer (phase 2), and any other frontend that renders a form from the
public API. The package is framework-free TypeScript: the server, the admin
and the site run the same code, so validation is identical everywhere.

Contents: §1 parts · §2 the definition · §3 locales and `resolveForm` ·
§4 `x-cms` keys · §5 conditions and steps · §6 piping · §7 formulas ·
§8 submissions and validation · §9 field types · §10 structure elements ·
§11 public API · §12 admin API · §13 builder helpers · §14 webhooks ·
§15 limits · §16 embedding.

## 1. Parts

| Part | Where | What |
| --- | --- | --- |
| Types, field catalogue | `types.ts`, `fields.ts` | `FormDefinition`, `ResolvedForm`, `createField`, `fieldTypeOf` |
| Locales | `i18n.ts`, `resolve.ts` | `translate`, `pickLocale`, `missingTranslations`, `resolveForm` |
| Definition check | `definition.ts` | `validateDefinition` → `{ ok, errors, warnings }` with JSON pointers |
| Conditions, steps | `conditions.ts` | `evaluateCondition`, `formState`, `stepPath` |
| Formulas | `expression.ts` | `parseFormula`, `evaluateFormula`, `formulaReferences` |
| Piping | `piping.ts` | `pipe`, `pipedReferences` |
| Submissions | `validate.ts` | `validateSubmission`, `computeCalculations`, `submissionError` |
| Schema validation | `ajv.ts`, `interpret.ts` | Ajv 2020-12; where a Content-Security-Policy forbids generated code (no `'unsafe-eval'`, e.g. the Strapi admin) `compile` interprets the schema instead, with Ajv's error shape (`canGenerateCode`) |
| Answers as text | `format.ts` | `formatAnswer`, `summarizeAnswers`, `searchText` |
| Builder | `builder.ts` | pure editing helpers that keep the schema and UI schema in sync (§13) |

## 2. The definition

What is stored, versioned (each publish of a changed definition is a new,
immutable version) and edited in the builder's JSON tab:

```json
{
  "version": 1,
  "defaultLocale": "en",
  "locales": ["en", "fr"],
  "schema": {
    "type": "object",
    "properties": {
      "name": { "type": "string", "maxLength": 200, "title": { "en": "Name", "fr": "Nom" }, "x-cms": { "type": "shortText" } },
      "email": { "type": "string", "format": "email", "maxLength": 254, "title": "Email", "x-cms": { "type": "email" } }
    },
    "required": ["name", "email"]
  },
  "uischema": {
    "type": "VerticalLayout",
    "elements": [
      { "type": "Control", "scope": "#/properties/name" },
      { "type": "Control", "scope": "#/properties/email", "x-cms": { "help": { "en": "We reply here.", "fr": "Nous répondons ici." } } }
    ]
  },
  "settings": { "submitLabel": { "en": "Send", "fr": "Envoyer" }, "progress": "steps", "resume": true }
}
```

- `schema` is JSON Schema 2020-12 of the answers: `type: "object"`, one
  property per field, keyed by the field name (`^[A-Za-z][A-Za-z0-9_]*$`,
  the answers' key; option values and names are identical in every locale).
  The order of `properties` is the order of the fields.
- `uischema` is a JSON Forms UI schema: `VerticalLayout` / `HorizontalLayout`
  / `Group` (a section, fieldset), `Categorization` + `Category` (steps),
  `Control` (a field, `scope: "#/properties/<name>"`), `Label` (text and
  structure elements, §10), `rule` (SHOW / HIDE / ENABLE / DISABLE, §5).
- Every human text is a `Translatable`: a plain string (every locale) or a
  map `{ "en": "…", "fr": "…" }`. Texts are: `title`, `description`, option
  titles (`oneOf[].title`), UI `label` / `text`, `x-cms` texts (`help`,
  `placeholder`, `messages.*`, `otherLabel`, `minLabel`, `maxLabel`,
  `yesLabel`, `noLabel`, `addLabel`, `removeLabel`, `alt`, `link.label`),
  and the `settings` labels.
- Choice options are `oneOf: [{ "const": "<value>", "title": <Translatable> }]`
  (`x-cms.image` / `x-cms.alt` per option for `imageChoice`).
- Composites are `$ref`s to built-in `$defs` (`cms.fullName`, `cms.address`,
  `cms.country`, `cms.language`, `cms.dateRange`, `cms.geoPoint`,
  `cms.fileRef`, `cms.richText`), added by `ensureDefs` / `resolveForm`.
- A repeater is `type: "array"` of `type: "object"` items with their own
  `properties`; its Control carries `options.detail` (the item's layout).
  Repeaters do not nest.

`validateDefinition(value)` reports what makes a definition unusable
(errors: invalid schema, patterns, unknown types, calculation loops…) or
doubtful (warnings: missing translations, a formula or `{{piping}}` naming no
field, a field shown nowhere or twice…), each with a JSON pointer into the definition
(`/schema/properties/email/format`). The admin route `POST
/forms/forms/validate` returns it as is.

## 3. Locales and `resolveForm`

`resolveForm(definition, locale)` returns a `ResolvedForm`:
`{ version, locale, defaultLocale, locales, schema, uischema, settings }`
with every `Translatable` replaced by a string. This is what the public API
serves (`form` in §11) and what renderers and `validateSubmission` take.

- Locale: the requested one if the form has it, else its language
  (`fr-CA` → `fr`), else `defaultLocale` (`pickLocale`).
- Text: the locale's value, else its language's, else the default
  locale's, else the first non-empty one (`translate`).
- `schema.$schema` is set to the 2020-12 dialect, built-in `$defs` are
  added (their titles resolved), and objects without
  `additionalProperties` refuse unknown properties.
- `settings` gets defaults: submit / next / previous labels in the locale,
  `progress: "steps"`, `resume: true`.
- `x-cms` keys stay: renderers that do not know them ignore them.

`missingTranslations(definition)` lists the texts missing in a locale (the
builder's language switcher flags them).

## 4. `x-cms` keys

Extensions live under `x-cms` so standard tools (Ajv, JSON Forms renderers)
ignore them and a form degrades to its standard parts.

On a schema property (a field), `SchemaExtension` in `types.ts`:

| Key | Fields | Meaning |
| --- | --- | --- |
| `type` | all | The field type (§9). Without it the type is inferred from standard keywords (`fieldTypeOf`). |
| `messages` | all | `{ <ajv keyword>: Translatable }` replacing the built-in error message (`required`, `pattern`, `minLength`, `maxLength`, `minimum`, `maximum`, `multipleOf`, `minItems`, `maxItems`, `format`, `fileType`, `fileSize`, `minDate`, `maxDate`, `dateRange`…), resolved for the form's locale like every text. `pattern` is ECMAScript with the `u` flag (Ajv's `unicodeRegExp`) on the server, the site and the admin, and is not anchored: write `^…$` to match the whole answer. |
| `minDate`, `maxDate` | date, datetime, dateRange | Earliest / latest day answered (both ends of a range): `YYYY-MM-DD`, or `today`, `today+N`, `today-N` (days from the day of the check, UTC on the server). Checked by `validateSubmission` (keywords `minDate` / `maxDate`); `resolveDateLimit` gives the day. |
| `allowOther`, `otherLabel` | select, multiSelect, radio, checkboxes | A free "Other…" answer (schema becomes `anyOf: [{ oneOf }, { type: string }]`). |
| `searchable` | select, multiSelect, collection, country, language | A search box over the options. |
| `image`, `alt` | `oneOf` option of imageChoice | The option's picture. |
| `currency` | currency | ISO 4217 code (default EUR). |
| `defaultCountry` | phone | Preselected country code (ISO 3166-1 alpha-2). Answers are E.164. |
| `pin` | password | Digits only (4–8). |
| `nps`, `minLabel`, `maxLabel` | scale, slider, rating | 0–10 NPS preset; end labels. |
| `yesLabel`, `noLabel` | yesNo | Button labels. |
| `formula`, `display` | calculated | §7; `number` \| `currency` \| `percentage` \| `text`. |
| `accept`, `maxFileSize` | file, imageCapture, signature | Accepted MIME types (`image/*` allowed; SVG, HTML, scripts and executables never) and the largest file in bytes. |
| `source` | collection | `{ collection, filters? }`: a key of the server's allow-list (`events`, `articles`, `categories`, `pages`) and equality filters on whitelisted fields (`events`: `category` slug, `eventStatus`, `isFeatured`; `articles`: `category`). |
| `prefill` | any (hidden mostly) | `{ "param": "utm_source" }` (URL query) or `{ "profile": "email" \| "firstname" \| "lastname" \| "fullName" \| "phone" \| "username" \| "company" \| "language" }` (signed-in visitor). The renderer fills it; the server validates it like any answer. |
| `center`, `zoom` | mapPin | Initial OpenStreetMap view. |
| `link` | consent | `{ href, label }` shown with the consent text (the field's title). `href`: an `https:`, `http:` or `mailto:` URL, or a path on the site (`/privacy`); anything else (`javascript:`, `data:`, `//host`) is refused by `validateDefinition` (`safeLinkHref`). |
| `addLabel`, `removeLabel` | repeater | Button labels. |
| `marks` | richText | Allowed marks (default bold, italic, link). |

On a UI element, `UIExtension`:

| Key | On | Meaning |
| --- | --- | --- |
| `widget` | Label, Group, Control | Structure kind (`heading`, `paragraph`, `image`, `divider`, `captcha`), or a presentation override of a field. |
| `id` | any (steps always) | Stable id: target of skip logic, the builder's handle. |
| `placeholder`, `help` | Control | Placeholder; help under the field (`description` shows above). |
| `requiredWhen` | Control | Condition (§5): the field is required while it holds. |
| `next` | Category | Skip logic: `[{ "when": <condition>, "goto": "<step id>" \| "submit" }]`. |
| `level` | heading | 2–4. |
| `src`, `alt` | image | Picture and alternative text. |

Unknown `x-cms` keys are kept and ignored (forward compatible).

## 5. Conditions and steps

Conditions are JSON Forms rule conditions, evaluated by `evaluateCondition`
the same way in the browser and on the server:

```json
{ "scope": "#/properties/service", "schema": { "const": "web" } }
{ "type": "AND", "conditions": [ … ] }            // also "OR"
{ "type": "LEAF", "scope": "#/properties/x", "expectedValue": true }   // deprecated form, accepted
```

- A schema condition holds when the value at `scope` validates against
  `schema` (Ajv). `failWhenUndefined: true` makes an absent value fail (JSON
  Forms tests `undefined`, which passes most schemas).
- Inside a repeater, scopes are relative to the item.
- A malformed condition is false.
- The builder writes them with `condition(field, operator, value)`:
  `equals`, `notEquals`, `in`, `contains`, `greaterThan`, `lessThan`,
  `answered`, `notAnswered`, `isTrue`, `isFalse`; `allOf(…)`, `anyOf(…)`.
  `describeCondition` reads them back.

Where they act:

- `rule: { "effect": "SHOW" | "HIDE", "condition": … }` on any element: a
  hidden element's fields are not shown, not required, and their answers
  are dropped by the server (and the site before sending).
- `ENABLE` / `DISABLE`: shown but read-only; the answer is kept.
- `x-cms.requiredWhen` on a Control: required while it holds (only when
  visible).
- Steps: a root `Categorization` makes the form multi-step; each `Category`
  is a step (with `x-cms.id`). "Next" follows the step's `x-cms.next` rules
  (first match; only forward jumps; `"submit"` ends the form), else the
  following step; steps hidden by their rule are passed over. Fields of
  steps off the visitor's path are dropped like hidden ones (`stepPath`).
- `formState(schema, uischema, answers)` returns what all of this decides:
  `visible`, `enabled`, `required` field paths and the step path.

## 6. Piping

`{{name}}` in any text (labels, paragraphs, the success message, emails) is
replaced by the answer to `name`, formatted as text in the locale (choice
labels, country names, dates, currency):

```
Thanks {{name.first}}!            a part of a composite
Hello {{nickname | there}}        a fallback when empty
{{attendees}} attendees           a repeater pipes its number of items
\{{ not a reference }}            a literal "{{"
```

`pipe(text, resolvedForm, answers)` returns plain text: renderers escape
it, never inject it as HTML. Calculated values pipe once computed.

## 7. Formulas (`calculated` fields)

A small expression language, parsed to an AST and interpreted: no `eval`,
no `Function`, no property access beyond answer paths, a whitelist of
functions, bounded size (2000 characters, 1000 tokens, depth 48). The
server recomputes every calculated field: a value sent for one is ignored.

```
price * quantity + (express ? 25 : 0)
round(sum(attendees.ticket) * 1.2, 2)
if(country == "FR", "Bonjour", "Hello") + " " + name.first
(service == "web" ? pages * 350 : hours * 120) * (urgent ? 1.25 : 1)
```

- Literals: numbers, `"strings"` / `'strings'`, `true`, `false`, `null`.
- References: field names and paths (`name.first`, `attendees.ticket`: a
  path through a repeater gives the list of values).
- Operators: `+ - * / %`, `== != < <= > >=`, `&& || !` (also `and`, `or`,
  `not`), `cond ? a : b`, parentheses. `+` concatenates when either side is
  text. Division by zero and non-finite results give `null`.
- Functions: `sum`, `avg`, `min`, `max`, `count`, `round(x, digits?)`,
  `floor`, `ceil`, `abs`, `pow`, `if(test, then, else?)`,
  `coalesce(a, b, …)`, `number`, `text`, `concat`, `len`, `lower`,
  `upper`, `trim`, `contains(list or text, value)`, `year(date)`, `today()`.
- An empty or missing answer is `null`; arithmetic treats `null` as 0.
- Calculations may use other calculated fields (computed in order until
  stable; a cycle is a definition error).

## 8. Submissions and validation

The answers object is keyed by field name (§9 lists each type's answer).
`validateSubmission(resolvedForm, answers, { step? })` →
`{ ok, data, errors, hidden, steps, files, collections, passwords }`:

1. Limits: a plain object, at most 256 KB of JSON, 16 levels deep, 5000
   array items, strings without their own `maxLength` at most 10 000
   characters, no `__proto__` / `constructor` / `prototype` keys.
2. Clean-up: strings trimmed, empty answers dropped, values sent for
   calculated fields dropped.
3. Until nothing changes: calculations computed, conditions evaluated,
   answers of hidden fields and of steps off the path dropped.
4. Ajv (2020-12, ajv-formats), the schema's `required` replaced by "visible
   and (required by the schema or by `requiredWhen`)"; unknown fields are
   errors.
5. Own checks: date ranges in order, consent given.
6. Listed for the server: file references (`files`: path, field, refs,
   accept, maxFileSize), collection answers (`collections`), password paths
   (stored hashed).

`data` is what is stored. `errors` are `{ path: string[], message, name:
"ValidationError", keyword }` with messages in the form's locale (or the
field's `x-cms.messages`). With `step`, only that step's fields are checked
(the site's "Next" button).

The server then checks files (each ref an unused upload of this form and
field, accepted type and size, the submission's total), collection answers
(a published entry of the allowed source), and stores the version the
submission was validated against.

## 9. Field types

Each entry: the answer, the field's schema property, and its Control, as
`createField(type, { label: { en: "Label", fr: "Libellé" }, … })` makes
them (generated from the code). Texts are shown unresolved.

### `shortText`

Answer: `"Ada"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","maxLength":200,"x-cms":{"type":"shortText"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `longText`

Answer: `"Line one\nline two"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","maxLength":5000,"x-cms":{"type":"longText"}}
```

Control: `{"type":"Control","scope":"#/properties/field","options":{"multi":true}}`

### `richText`

Answer: `{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Hi"}]}]}`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.richText","x-cms":{"type":"richText"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `email`

Answer: `"ada@example.com"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","format":"email","maxLength":254,"x-cms":{"type":"email"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `phone`

Answer: `"+33612345678"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","pattern":"^\\+[1-9][0-9]{6,14}$","maxLength":16,"x-cms":{"type":"phone"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `url`

Answer: `"https://example.com"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","format":"uri","pattern":"^https?://","maxLength":2000,"x-cms":{"type":"url"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `password`

Answer: `"correct horse" (stored as scrypt$…)`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","minLength":8,"maxLength":200,"writeOnly":true,"x-cms":{"type":"password"}}
```

Control: `{"type":"Control","scope":"#/properties/field","options":{"format":"password"}}`

### `number`

Answer: `42`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"number","x-cms":{"type":"number"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `currency`

Answer: `19.99`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"number","minimum":0,"multipleOf":0.01,"x-cms":{"type":"currency","currency":"EUR"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `slider`

Answer: `30`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"number","minimum":0,"maximum":100,"multipleOf":1,"default":0,"x-cms":{"type":"slider"}}
```

Control: `{"type":"Control","scope":"#/properties/field","options":{"slider":true}}`

### `percentage`

Answer: `75`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"number","minimum":0,"maximum":100,"x-cms":{"type":"percentage"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `date`

Answer: `"2026-12-31"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","format":"date","x-cms":{"type":"date"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `time`

Answer: `"14:30:00"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","format":"time","x-cms":{"type":"time"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `datetime`

Answer: `"2026-12-31T14:30:00Z"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","format":"date-time","x-cms":{"type":"datetime"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `dateRange`

Answer: `{"start":"2026-12-01","end":"2026-12-03"}`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.dateRange","x-cms":{"type":"dateRange"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `duration`

Answer: `"PT1H30M"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","format":"duration","maxLength":40,"x-cms":{"type":"duration"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `select`

Answer: `"a" (or free text with allowOther)`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","anyOf":[{"oneOf":[{"const":"a","title":{"en":"A","fr":"A"}},{"const":"b","title":{"en":"B","fr":"B"}}]},{"type":"string","minLength":1,"maxLength":200}],"x-cms":{"type":"select","allowOther":true}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `multiSelect`

Answer: `["option1","option2"]`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"array","uniqueItems":true,"items":{"type":"string","oneOf":[{"const":"option1","title":{"en":"Option 1","fr":"Option 1"}},{"const":"option2","title":{"en":"Option 2","fr":"Option 2"}}]},"x-cms":{"type":"multiSelect"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `radio`

Answer: `"option1"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","oneOf":[{"const":"option1","title":{"en":"Option 1","fr":"Option 1"}},{"const":"option2","title":{"en":"Option 2","fr":"Option 2"}}],"x-cms":{"type":"radio"}}
```

Control: `{"type":"Control","scope":"#/properties/field","options":{"format":"radio"}}`

### `checkboxes`

Answer: `["option1"]`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"array","uniqueItems":true,"items":{"type":"string","oneOf":[{"const":"option1","title":{"en":"Option 1","fr":"Option 1"}},{"const":"option2","title":{"en":"Option 2","fr":"Option 2"}}]},"x-cms":{"type":"checkboxes"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `yesNo`

Answer: `true`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"boolean","x-cms":{"type":"yesNo"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `collection`

Answer: `"<documentId>"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","maxLength":100,"x-cms":{"type":"collection","source":{"collection":"events","filters":{"category":"workshops"}},"searchable":true}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `imageChoice`

Answer: `"red"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","oneOf":[{"const":"red","title":{"en":"Red"},"x-cms":{"image":"/uploads/red.png","alt":{"en":"A red car"}}}],"x-cms":{"type":"imageChoice"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `rating`

Answer: `4`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"integer","minimum":1,"maximum":5,"x-cms":{"type":"rating"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `scale`

Answer: `9`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"integer","minimum":1,"maximum":5,"x-cms":{"type":"scale"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `matrix`

Answer: `{"speed":"2"}`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"object","additionalProperties":false,"properties":{"speed":{"type":"string","title":{"en":"Speed"},"oneOf":[{"const":"1","title":{"en":"Poor"}},{"const":"2","title":{"en":"Good"}}]}},"x-cms":{"type":"matrix"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `ranking`

Answer: `["quality","price"]`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"array","uniqueItems":true,"minItems":2,"maxItems":2,"items":{"type":"string","oneOf":[{"const":"price","title":{"en":"Price"}},{"const":"quality","title":{"en":"Quality"}}]},"x-cms":{"type":"ranking"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `fullName`

Answer: `{"first":"Ada","last":"Lovelace"}`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.fullName","x-cms":{"type":"fullName"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `address`

Answer: `{"line1":"1 rue X","city":"Paris","postalCode":"75001","country":"FR"}`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.address","x-cms":{"type":"address"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `country`

Answer: `"MA"`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.country","x-cms":{"type":"country","searchable":true}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `language`

Answer: `"fr"`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.language","x-cms":{"type":"language","searchable":true}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `file`

Answer: `["<ref>"]`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"array","items":{"$ref":"#/$defs/cms.fileRef"},"maxItems":1,"x-cms":{"type":"file","accept":["application/pdf","image/jpeg","image/png"],"maxFileSize":10485760}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `imageCapture`

Answer: `["<ref>"]`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"array","items":{"$ref":"#/$defs/cms.fileRef"},"maxItems":1,"x-cms":{"type":"imageCapture","accept":["image/jpeg","image/png","image/webp","image/heic"],"maxFileSize":10485760}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `signature`

Answer: `"<ref>" (a PNG upload)`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.fileRef","x-cms":{"type":"signature","accept":["image/png"],"maxFileSize":524288}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `mapPin`

Answer: `{"lat":48.85,"lng":2.35}`

```json
{"title":{"en":"Label","fr":"Libellé"},"$ref":"#/$defs/cms.geoPoint","x-cms":{"type":"mapPin","center":{"lat":48.8566,"lng":2.3522},"zoom":12}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `color`

Answer: `"#1a2b3c"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","pattern":"^#[0-9a-fA-F]{6}$","x-cms":{"type":"color"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `consent`

Answer: `true`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"boolean","x-cms":{"type":"consent"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `hidden`

Answer: `"newsletter"`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"string","maxLength":1000,"x-cms":{"type":"hidden","prefill":{"param":"utm_source"}}}
```

No Control (not shown).

### `calculated`

Answer: `(computed by the server)`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"number","readOnly":true,"x-cms":{"type":"calculated","formula":"price * quantity","display":"currency"}}
```

Control: `{"type":"Control","scope":"#/properties/field"}`

### `repeater`

Answer: `[{"name":"Bob"}]`

```json
{"title":{"en":"Label","fr":"Libellé"},"type":"array","maxItems":20,"items":{"type":"object","additionalProperties":false,"properties":{},"required":[]},"x-cms":{"type":"repeater","addLabel":{"en":"Add","fr":"Ajouter"},"removeLabel":{"en":"Remove","fr":"Retirer"}}}
```

Control: `{"type":"Control","scope":"#/properties/field","options":{"detail":{"type":"VerticalLayout","elements":[]}}}`

`file` and `imageCapture` answers are always arrays of upload references
(`maxItems: 1` for a single file): upload first (§11), then put the `ref`s
in the answers. A reference cannot be used to read the file back.

## 10. Structure elements and steps

Structure elements carry no answer. Created with `addElement(definition,
type, { text, level, src, alt, parent, index })`:

- `heading`: `{"type":"Label","text":{"en":"Text","fr":"Texte"},"x-cms":{"widget":"heading","level":2}}`
- `paragraph`: `{"type":"Label","text":{"en":"Text","fr":"Texte"},"x-cms":{"widget":"paragraph"}}`
- `image`: `{"type":"Label","x-cms":{"widget":"image","src":""}}`
- `divider`: `{"type":"Label","x-cms":{"widget":"divider"}}`
- `captcha`: `{"type":"Label","x-cms":{"widget":"captcha"}}`
- `section`: `{"type":"Group","label":{"en":"Text","fr":"Texte"},"elements":[]}`
- `step`: a `Category` of the root `Categorization`
  (`{"type":"Category","label":…,"elements":[],"x-cms":{"id":"…"}}`), added
  with `addStep`; `setStepNext` sets its skip logic.

`captcha` marks where the Turnstile widget goes when the server has a
Turnstile key (`spam.turnstile` in §11): the renderer shows it and sends
`turnstileToken`.

## 11. Public API

Strapi plugin `forms`, `auth: false` (the form's access mode decides);
request and response zod schemas in `@cms/strapi-schemas/forms`, typed for
the site by `pnpm cms-types`. Errors are Strapi's format with a
machine-readable `error.details.code` (`FORM_ERROR_CODES`): `NOT_FOUND`,
`AUTH_REQUIRED`, `CLOSED`, `SCHEDULED`, `FULL`, `DUPLICATE`, `VALIDATION`,
`FILE_TYPE`, `FILE_TOO_LARGE`, `RATE_LIMITED`, `CAPTCHA`, `START_REQUIRED`,
`UPLOAD_QUOTA`; field errors in
`error.details.errors` (`path` relative to `answers`).

Access: `public`; `signed-in` (a site user's Bearer token, else 401
`AUTH_REQUIRED`); `unlisted` (`?token=` / `token` from the form's secret
link, else 404, never revealed). Drafts and unknown slugs: 404. Unlisted and
signed-in answers are `Cache-Control: private, no-store`; public forms may be
cached by the site (purged on publish). A page whose URL carries the token
should send `Referrer-Policy: no-referrer` (the site does). Every request counts against a
per-IP limit (`FORMS_RATE_LIMIT_ATTEMPTS_MAX` per 10 minutes, per replica).

### `GET /api/forms/:slug?locale=&token=`

```json
{ "data": {
  "documentId": "…", "slug": "quote-request", "version": 3,
  "locale": "fr", "locales": ["en", "fr"],
  "title": "Demander un devis", "description": "…",
  "access": "public", "noindex": false,
  "availability": "open",
  "opensAt": null, "closesAt": null, "closedMessage": "Ce formulaire est fermé.",
  "form": { "version": 1, "locale": "fr", "defaultLocale": "en", "locales": ["en","fr"], "schema": { … }, "uischema": { … }, "settings": { … } },
  "success": { "type": "message", "message": "Merci {{name.first}} …" },
  "spam": { "honeypotField": "website", "minFillMs": 3000, "turnstile": false },
  "files": { "maxFileBytes": 10485760, "maxSubmissionBytes": 26214400 }
} }
```

`availability`: `open`, `scheduled` (before `opensAt`), `closed` (after
`closesAt`, or closed by an editor), `full` (capacity reached): show
`closedMessage` instead of the form. `success` is `message` (piped text),
`redirect` (`url`: a path on the site or an http(s) URL) or `another`
(`message` and `anotherLabel`: a "submit another" button). `noindex`:
unlisted forms are never indexed nor in the sitemap.

### `GET /api/forms/:slug/options/:field?locale=&q=&token=`

Options of a `collection` field: `{ "data": [{ "value": "<documentId>",
"label": "…" }] }`, published entries of the source in the locale, at most
200, searched in the label with `q`. 404 for a field that is not a
collection field.

### `POST /api/forms/:slug/files` (multipart)

Fields `file` (one file), `field` (the file field's path: `cv`,
`attendees.photo`), `token` (unlisted), `uploadToken` (the ticket of
`POST .../start`, required: 403 `START_REQUIRED` without a valid one, for
this form and this visitor's IP; ask a new one when it expires). Answers
201 `{ "data": { "ref", "name", "size", "type" } }`; `type` is read from the
content (MIME sniffing), not the browser's claim, and `name` carries that
type's extension (`cv` → `cv.pdf`). Refused (400 `FILE_TYPE`): executables
(PE, ELF, Mach-O, Java, WebAssembly, archives containing them), scripts,
SVG / HTML / XML markup anywhere in a text file, Office and OpenDocument
files with macros, unknown binary types, names whose extension names
another type or one that runs (`cv.pdf.hta`, `run.bat`, `photo.png.html`,
`.docm`), types the field does not accept. Larger than the field's
`maxFileSize` or `FORMS_MAX_FILE_MB`: 413 `FILE_TOO_LARGE` (bodies over the
limit are refused before parsing). Unused uploads (no submission yet) are
capped per IP, per form and in all (429 `UPLOAD_QUOTA`, `retryAfter`). Files
go to private storage (never the Media Library); an upload no submission
uses within 2 hours is deleted.

### `POST /api/forms/:slug/start`

`{ "token"? }` → `{ "data": { "ok": true, "uploadToken"?, "uploadTokenExpiresAt"? } }`.
Call once when a visitor starts filling (first interaction): the completion
rate in the statistics. While the form is open the answer carries the
ticket file uploads need (2 hours, this visitor's IP); call again for a new
one when it expires or an upload answers `START_REQUIRED`.

### `POST /api/forms/:slug/submissions`

```json
{ "answers": { … }, "locale": "fr", "version": 3, "token": "…",
  "website": "", "elapsedMs": 8200, "sourcePage": "/fr/forms/quote-request",
  "turnstileToken": "…" }
```

201 `{ "data": { "id": "<submission documentId>", "success": <success
action, piped with the answers> } }`. `website` is the honeypot (keep it
empty and hidden), `elapsedMs` the time since the form appeared,
`sourcePage` the page path it was on (standalone page, embedding page or
embed). Order of checks: availability (403 `CLOSED`/`SCHEDULED`, 409
`FULL`), validation (400 `VALIDATION`), files and collection answers (400),
Turnstile when configured (400 `CAPTCHA`), per-IP limit per form (429
`RATE_LIMITED`, `Retry-After`), spam signals (stored as spam, answered
201 like any other, never notified), duplicates (409 `DUPLICATE`; `user`
mode without a session: 401; enforced by a unique key in the database, so
concurrent requests cannot both pass), capacity (an atomic reservation: 409
`FULL`). JSON bodies over `FORMS_MAX_BODY_KB` are refused before parsing
(413).

## 12. Admin API

Admin JWT; prefix `/forms` (Strapi admin routes of the plugin). Each route
needs a plugin permission (Settings > Administration panel > Roles >
Plugins > Forms): `plugin::forms.forms.manage`,
`plugin::forms.submissions.read`, `plugin::forms.submissions.manage`,
`plugin::forms.submissions.export`, `plugin::forms.submissions.delete`.
On top, a form whose `allowedRoles` is set is visible only to those roles
(and super admins): every route naming a form, a submission or a file
answers 404 otherwise. Reads of a submission and of submission lists,
exports, file downloads and changes of `notifications` / `webhooks` (the
new destinations in the label) are written to the audit log.

Where submissions go needs more than `forms.manage`: a body with
`notifications` or `webhooks` (create, update) also needs
`submissions.read` (else 403), so a role cannot route answers it may not
read to itself; a copy made without it has neither. Webhook URLs and
secrets are only shown to users with both (`{ id, host, enabled }`
otherwise), and the delivery log needs both too.

| Route | Permission | |
| --- | --- | --- |
| `GET /forms/forms` | read or manage | Forms the user may see: `id, documentId, name, slug, formStatus, access, version, hasChanges, availability, submissionCount, maxSubmissions, updatedAt, nextSchedule` (`{ action, publishAt } \| null`: the soonest pending schedule) |
| `POST /forms/forms` | manage | Create: `{ name, slug, definition, …settings }` → 201 the form |
| `POST /forms/forms/validate` | manage | `{ definition }` → `{ ok, errors, warnings }` (§2) |
| `GET /forms/forms/:id` | read or manage | The form with its settings and draft `definition`; `accessToken` for managers; webhook URLs and secrets for managers who may read submissions; `schedules` and `failedSchedules` (below) |
| `PUT /forms/forms/:id` | manage | Any of the settings, `definition` (draft: the site keeps the published version), `formStatus: "closed" \| "published"` (close / reopen), `regenerateToken: true` (new unlisted link) |
| `DELETE /forms/forms/:id` | manage | With its versions, submissions, files and deliveries |
| `POST /forms/forms/:id/publish` | manage | Publishes the draft: a new version when it changed (`newVersion`), else reopens |
| `POST /forms/forms/:id/schedule` | manage | `{ publishAt, action? }` → `{ schedules, failedSchedules }` (Schedules, below) |
| `DELETE /forms/forms/:id/schedule/:scheduleId` | manage | Cancels a pending schedule or dismisses a failed one → `{ schedules, failedSchedules }` |
| `POST /forms/forms/:id/duplicate` | manage | A draft copy (`<slug>-copy`), new webhook secrets |
| `GET /forms/forms/:id/versions` | read or manage | `[{ id, version, publishedBy, createdAt }]`, newest first |
| `GET /forms/forms/:id/versions/:version` | read or manage | `{ version, definition }` (render old submissions with their version) |
| `GET /forms/forms/:id/stats?days=30` | read or manage | `{ from, to, submissions: [{ day, count }], starts: [{ day, count }], totals: { submissions, spam, starts, completionRate, allTime, byStatus } }` |
| `GET /forms/forms/:id/submissions` | submissions.read | List (below) |
| `GET /forms/forms/:id/submissions/export?format=csv\|xlsx&…filters` | submissions.export | Streamed file of what the filters select (no pagination) |
| `POST /forms/forms/:id/submissions/bulk` | submissions.manage (delete: submissions.delete) | `{ ids: [documentId], action: "status" \| "assign" \| "delete", submissionStatus?, assignee? }` → `{ count }` |
| `GET /forms/forms/:id/deliveries?page=` | manage + submissions.read | Webhook delivery log |
| `POST /forms/forms/:id/deliveries/:deliveryId/retry` | manage + submissions.read | Try a failed or pending delivery now |
| `GET /forms/submissions/:id` | submissions.read | One submission (marks a `new` one `read` for users who may update); password answers are `"set"`, never the stored hash |
| `PUT /forms/submissions/:id` | submissions.manage | `{ submissionStatus?, assignee? (admin user id, null unassigns; must see the form), note? (appended) }` |
| `DELETE /forms/submissions/:id` | submissions.delete | With its files and deliveries |
| `GET /forms/files/:ref` | submissions.read | Streams the file as an attachment (`nosniff`, sandboxed CSP, no cache) |

### Schedules

A publish, close or reopen planned for a time. Every answer is wrapped in
`data` like the other admin routes: `POST` and `DELETE` answer
`{ "data": { "schedules": Schedule[], "failedSchedules": FailedSchedule[] } }`
(the form's lists after the change); `GET /forms/forms/:id` has both lists
beside the form's fields.

```ts
// POST /forms/forms/:id/schedule
{ publishAt: string; action?: 'publish' | 'close' | 'open' } // ISO 8601 with Z or an offset; action defaults to publish

Schedule = {
  id: string;
  action: 'publish' | 'close' | 'open';
  publishAt: string;          // ISO 8601, UTC
  createdAt: string;
  createdBy: { id: number | null; name: string } | null; // name: "Ada Admin (ada@example.com)"
  draftChangedSince: boolean; // publish: the draft differs from the snapshot; close/open: false
}
FailedSchedule = { id: string; action: 'publish' | 'close' | 'open'; publishAt: string; error: string; failedAt: string | null }
```

- `schedules`: pending ones (a run in progress included), soonest first.
  `failedSchedules`: the last 10 that gave up, newest first; they stay until
  dismissed (`DELETE`) or the form is deleted.
- `publish` validates the current draft exactly as `POST …/publish` (400
  `DEFINITION`, same errors), stores a snapshot of it and its hash: that
  snapshot goes live, whatever the draft becomes (`draftChangedSince`). One
  pending publish per form: a new one replaces it. When it runs: a new
  version if the snapshot differs from the live one (`publishedBy`:
  `system (scheduled by <admin>)`), the form `published` (a closed form
  reopens, as with the button), `hasChanges` true if the draft moved on.
- `close` sets `formStatus: closed`; `open` sets `formStatus: published`
  and also clears an `opensAt` still ahead and a `closesAt` already past (so
  the form takes answers). Both need a form that is published, or has a
  pending publish at or before that time (else 400 `NOT_PUBLISHED`); they
  add up with each other and with a publish.
- 400 (path `publishAt`): `PAST` (not after now), `TOO_FAR` (more than 365
  days ahead); a malformed body (unknown key, bad action, a date without
  offset) is a 400 with the field paths. `DELETE`: 404 for an unknown id,
  another form's schedule or one already done; 409 `RUNNING` while it runs.
- Runs: a Strapi cron job every minute (`server.cron.enabled`,
  `CRON_ENABLED=false` stops it; also 5 s after boot) on every replica. Each
  due schedule is claimed with one conditional UPDATE (`scheduleState`
  `pending` → `running`): one replica runs it, on Postgres and SQLite. It
  goes through the services of the manual actions (version, site purge) and
  writes an audit entry with actor `system` and the scheduling admin in the
  label (`publish`, or `update` with `changedFields` for close / open).
  A failed run is retried 1, 5 and 15 minutes later (4 runs in all), then
  `failed` with the error (and an audit entry). A run left `running` by a
  process that died is taken again after 10 minutes, as a failed run.
  Scheduling and cancelling are audited (`update`, `changedFields:
  ["schedule"]`).
- Storage: `plugin::forms.form-schedule` (private: no Content Manager,
  GraphQL or cache purge), times in UTC; deleting a form deletes its
  schedules.
- The publish-schedule homepage widget (`GET /publish-schedule/upcoming`)
  lists them too, for admins with a forms permission who may see the form:
  `id: "form-schedule:<id>"`, `contentType: "plugin::forms.form"`,
  `typeLabel: "Form"`, the form's name as `title`, `url:
  "/plugins/forms/forms/<id>"`.

Form settings (`PUT`/`POST` body, all optional on update): `name`, `slug`,
`title` / `description` / `closedMessage` (Translatable), `access`
(`public` \| `signed-in` \| `unlisted`), `opensAt` / `closesAt` (ISO),
`maxSubmissions`, `success` (`{ type: message \| redirect \| another,
message?, url?, anotherLabel? }`), `notifications` (`{ staff: [{ to?:
[emails], toField?: "<select or radio field>", toMap?: { "<option value>":
[emails] }, when?: <condition> }], confirmation: { enabled, emailField?,
subject?, body?, includeAnswers?, includeFreeText? } }`), `webhooks`
(`[{ id?, url, secret?, enabled? }]`: a missing secret is generated),
`duplicates` (`none` \| `user` \|
`email`) and `duplicateField`, `allowedRoles` (admin role ids; null: every
role with the permission), `retentionDays` (null: `FORMS_RETENTION_DAYS`;
0: keep), `definition`.

Notification rules (400 with `notifications.…` paths otherwise):

- Staff addresses (`to` and every `toMap` list) must be active admin users
  who hold `submissions.read` (or are super admins) and may see the form
  (its `allowedRoles` as saved): `GET /forms/forms/:id/assignees` lists
  them. They are checked again when sending: someone who lost access gets
  nothing.
- `toField` routes by an answer only through a top-level `select` or
  `radio` field: the chosen option's `toMap` addresses, or, without
  `toMap`, the option value itself when every option is an address. The
  visitor picks an option, never types the address (`toFieldTrusted`, an
  earlier opt-in to an email field, is ignored and dropped on save). A
  free-text field (email, text) is
  refused; such a route saved earlier sends nothing.
- Routes whose `when` holds get the answer summary and an admin link.
- The confirmation goes to `emailField` (default: the first email field) in
  the language the visitor used. Its subject and body pipe, and
  `includeAnswers` lists, only checked answers (choices that are options,
  numbers, dates, ratings, consents, countries, languages, numeric
  calculations) unless `includeFreeText` is true. Risk of `includeFreeText`:
  anyone can make the site send their own text (links, spam, phishing) to
  any address they type. Turning confirmations on needs Turnstile
  (400 `CAPTCHA_REQUIRED`; the deployer can lift it with
  `FORMS_CONFIRMATION_WITHOUT_CAPTCHA`); without it nothing is sent
  (`notified.confirmation: "skipped"`). At most one confirmation per address
  and form per hour (`"limited"`).

Webhook URLs: `https` on port 443 to a public host (no IP literal or local
name of a private network); in development (`NODE_ENV=development`) or with
`FORMS_WEBHOOK_ALLOW_PRIVATE=true`, http, any port and private addresses
too.

Submissions list query: `page`, `pageSize` (≤ 100), `submissionStatus`
(`new` \| `read` \| `archived` \| `spam` \| `pending_payment` \| `all`;
default: all but spam), `assignee` (id \| `me` \| `none`), `version`,
`language`, `from` / `to` (dates), `q` (words searched in every answer and
the email), `sort` (`createdAt:desc` \| `createdAt:asc` \| `updatedAt:desc` \|
`submissionStatus:asc`), `answers[<field path>]=<value>` (equality on an
answer; scanned over the newest 5000 matches, `meta.truncated` says when it
stopped). The same query runs on Postgres and SQLite. Items: `{ id,
submissionStatus, version, language, email, createdAt, updatedAt, assignee,
preview: [{ label, text }] }`; the detail adds `form`, `sourcePage`, `user`,
`notes`, `notified`, `answers`, `summary: [{ path, label, type, text }]`,
`files: [{ ref, field, name, type, size }]`.

Exports: one column per field of the current version (repeaters as one
cell, passwords left out) plus `Other answers` (JSON of fields of older
versions); every cell starting with `= + - @`, a tab or a carriage return is
prefixed with `'` (formula injection). Rows are read in batches and
streamed.

`pending_payment` is reserved for paid forms (not in v1).

## 13. Builder helpers

Pure functions over a `FormDefinition` (never mutating it), throwing
`BuilderError` on impossible edits; the visual builder and the JSON tab
stay in sync because both edit the same definition:

- `createDefinition({ locales, defaultLocale })`, `setLocales`.
- `addField(def, type, { name?, label, parent?, index?, required?, …FieldOptions })`
  → `{ definition, path, name, elementPath }`: the schema property, the
  `required` entry and the Control at the place given.
- `addElement(def, structureType, options)`, `addStep`, `removeStep`,
  `setStepNext`.
- `moveElement(def, from, { parent, index })`, `removeElement`, `deleteField` (removes the
  property, `required` and its Controls, and returns the references to it;
  `removeReferences: true` also drops the rules and skip logic that test it;
  `findReferences` lists conditions, formulas and piping that use a field),
  `renameField` (rewrites scopes, conditions, formulas and piping),
  `changeFieldType`.
- `setText`, `setFieldText` (one locale of a text), `setOptions`,
  `getOptions`, `setMatrix`, `setRequired`, `setRequiredWhen`, `setRule`,
  `updateFieldSchema`, `updateElementExtension`.
- `condition`, `allOf`, `anyOf`, `describeCondition` (§5).
- Paths: `ElementPath` (indexes from the UI schema root), `listFields`,
  `elementAt`, `schemaAt`, `stepsOf`, `walkUi`.

## 14. Webhooks

On each accepted submission, one POST per enabled webhook, queued and
retried (exponential backoff, 8 attempts, about 4 hours), logged per
delivery:

```
POST <url>
content-type: application/json
x-cms-event: submission.created
x-cms-delivery: <delivery id>        (deduplicate on it)
x-cms-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>

{ "event": "submission.created",
  "form": { "documentId", "slug", "name", "version" },
  "submission": { "id", "createdAt", "locale", "sourcePage", "answers", "files": [{ "ref", "field", "name", "type", "size" }] },
  "deliveryId": 42 }
```

Verify the signature on the raw body and reject timestamps older than 5
minutes. A 2xx answer delivers; anything else (or no answer within
`FORMS_WEBHOOK_TIMEOUT_MS`) is retried. Redirects are not followed.
`answers` never carries password answers.

Each call resolves the host once and is refused when any address is
loopback, private (10/8, 172.16/12, 192.168/16, fc00::/7), link-local
(169.254/16 with cloud metadata, fe80::/10), CGNAT (100.64/10), multicast
or reserved (IPv4-mapped IPv6 checked as IPv4); the connection goes to the
addresses checked, so a DNS answer cannot change between the check and the
call. The delivery log keeps generic errors (`Refused: the address is not
public`, `Connection failed`, `No answer in time`, `HTTP <status>`).

## 15. Limits

| What | Limit |
| --- | --- |
| Definition | 1 MB of JSON, 300 fields, 1000 options per field, patterns ≤ 500 characters |
| Answers | 256 KB of JSON (`FORMS_MAX_BODY_KB` for the request), depth 16, 5000 array items, 10 000 characters per string without its own limit |
| Formula | 2000 characters, 1000 tokens, depth 48 |
| Files | `FORMS_MAX_FILE_MB` (10) per file, or the field's `maxFileSize` if lower; `FORMS_MAX_SUBMISSION_FILES_MB` (25) per submission |
| Unused uploads | per IP `FORMS_UPLOAD_IP_MB` (50) and 200 files, per form `FORMS_UPLOAD_FORM_MB` (500), in all `FORMS_UPLOAD_TOTAL_MB` (2000); deleted after 2 hours |
| Confirmation emails | one per address and form per hour |
| Collection options | 200 per request |

## 16. Embedding

The site serves every published form three ways: its standalone page, a
`sections.form` block in any page, and an embed for other sites. The
admin's Share panel writes the URLs and snippets below; the site must
serve exactly these (the admin does not know any other form).

`<site>` is the site's origin (`CLIENT_URL`), `<slug>` the form's slug.
The default locale has no prefix, other locales are prefixed like every
page of the site. Unlisted forms add `?token=<token>` (the form's
`accessToken`) to every URL; signed-in forms need the visitor's session on
the site (an embed on another site shows the sign-in prompt).

| What | URL |
| --- | --- |
| Standalone page | `<site>/forms/<slug>`, `<site>/<locale>/forms/<slug>` |
| Embed page (iframe) | `<site>/forms/<slug>/embed`, `<site>/<locale>/forms/<slug>/embed` |
| Embed script | `<site>/forms/embed.js` (one script for every form and locale) |

### Iframe snippet

```html
<iframe src="<site>/forms/<slug>/embed" title="<form title>" width="100%" height="800" style="border:0;max-width:100%" loading="lazy"></iframe>
```

The embed page renders only the form (no header, footer, cookie banner or
navigation), on a transparent background, `noindex`, and may be framed by
any origin (`Content-Security-Policy: frame-ancestors *`, no
`X-Frame-Options`); it is not in the sitemap. `sourcePage` of its
submissions is the embedding page's URL when the embed knows it (the
`source` query parameter, below), else `document.referrer`, else the
embed page's path. A redirect success action opens in the top window
(`target="_top"`).

### Script snippet

```html
<script src="<site>/forms/embed.js" data-form="<slug>" async></script>
<!-- other locale, unlisted form: -->
<script src="<site>/forms/embed.js" data-form="<slug>" data-locale="fr" data-token="<token>" async></script>
```

`embed.js` (plain JavaScript, no dependencies, cacheable) finds its own
`<script>` element (`document.currentScript`, else the last
`script[data-form]` not yet handled, so `async` works) and:

1. Inserts an `<iframe>` right after it (or into the element matched by
   `data-target="<css selector>"` when given) whose `src` is the embed URL
   for `data-form`, `data-locale` (default locale when absent) and
   `data-token`, plus `source=<embedding page origin + path>`
   (URL-encoded, no query string). The iframe has `title` (the form's
   title once known, else "Form"), `width="100%"`, `style="border:0;width:100%"`,
   `loading="lazy"`, and an initial height of 600 px.
2. Keeps the iframe at the form's height: the embed page posts
   `{ type: "cms-form:height", slug, height }` (`height` in CSS pixels)
   to `window.parent` on load and whenever its height changes
   (ResizeObserver); the script accepts it only from the site's origin and
   from that iframe's `contentWindow`.
3. Scrolls the iframe into view when the embed posts
   `{ type: "cms-form:step", slug, step }` (multi-step forms, a new step).
4. Re-dispatches `{ type: "cms-form:submitted", slug, id }` (posted by the
   embed after a successful submission, `id` the submission's documentId)
   as a `CustomEvent("cms-form:submitted", { detail: { slug, id } })` on the
   `<script>` element and on `window`, so the host page can react.

Several snippets on one page work independently. Messages are only sent to
`window.parent` with the target origin `"*"` and carry no answers.
