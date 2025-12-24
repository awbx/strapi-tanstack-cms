# CMS Sync Tool

Automatic component synchronization tool for Strapi CMS to TanStack Start frontend.

## Overview

This tool parses Strapi's auto-generated TypeScript definitions and generates:
- ✅ Client-side TypeScript types
- ✅ React component stubs
- ✅ Type-safe BlockManager (component registry)
- ✅ Deep population configurations for Strapi API queries

## Usage

### Full Sync

```bash
pnpm run sync
```

Generates all artifacts:
- Types: `client/src/lib/strapi/generated/types.ts`
- Populations: `client/src/lib/strapi/populations.ts`
- Components: `client/src/components/{category}/{name}.tsx`
- BlockManager: `client/src/components/BlockManager.tsx`

### Types Only (Faster for Development)

```bash
pnpm run types-only
```

Generates only TypeScript types - useful when you just need to update type definitions.

### Watch Mode (Planned)

```bash
pnpm run sync --watch
```

Automatically re-sync when Strapi component definitions change.

## Architecture

### Input
- Reads: `strapi/types/generated/components.d.ts`
- Parses TypeScript AST using TypeScript Compiler API
- Extracts component metadata (name, category, attributes, types)

### Processing
1. **TypeScript Parser** (`src/parser/typescript-parser.ts`)
   - Finds interfaces extending `Struct.ComponentSchema`
   - Extracts attributes with full type information
   - Handles media, components, enumerations, rich text

2. **Type Generator** (`src/generators/type-generator.ts`)
   - Maps Strapi types to client types
   - Generates discriminated unions for sections
   - Creates response wrapper types

3. **Component Generator** (`src/generators/component-generator.ts`)
   - Creates React component stubs
   - Never overwrites existing files
   - Includes type-safe props

4. **Registry Generator** (`src/generators/registry-generator.ts`)
   - Generates BlockManager with switch-case registry
   - Type-safe exhaustiveness checking
   - Section-only filtering

5. **Population Generator** (`src/generators/population-generator.ts`)
   - Recursively analyzes component relationships
   - Generates deep population configs
   - Handles media and nested components

### Output
- Client-side files in `client/src/`
- All generated files include timestamp and "DO NOT EDIT" warnings

## Type Mappings

| Strapi Type | Client Type |
|-------------|-------------|
| `Schema.Attribute.String` | `string` |
| `Schema.Attribute.Text` | `string` |
| `Schema.Attribute.RichText` | `StrapiRichText` |
| `Schema.Attribute.Media<'images'>` | `StrapiMedia` |
| `Schema.Attribute.Integer` | `number` |
| `Schema.Attribute.Boolean` | `boolean` |
| `Schema.Attribute.Enumeration<['a', 'b']>` | `'a' \| 'b'` |
| `Schema.Attribute.Component<'x.y', true>` | `ComponentType[]` |
| `Schema.Attribute.Component<'x.y', false>` | `ComponentType` |

## Component Categories

Components are organized by Strapi category:
- **sections/** - Page-level components (appear in BlockManager)
- **elements/** - Reusable building blocks
- **links/** - Link and button components
- **layout/** - Global layout components (navbar, footer)
- **meta/** - Metadata components (SEO)

Only `sections/*` components are included in the BlockManager registry.

## Development

### Setup

```bash
pnpm install
```

### Build

```bash
pnpm run build
```

Compiles TypeScript to `dist/`

### Dev Mode

```bash
pnpm run dev
```

Watch mode - recompiles on changes

## File Structure

```
sync-tool/
├── src/
│   ├── cli.ts                      # CLI entry point
│   ├── types.ts                    # Core type definitions
│   ├── parser/
│   │   └── typescript-parser.ts    # AST parser
│   ├── generators/
│   │   ├── type-generator.ts       # Type generation
│   │   ├── component-generator.ts  # Component stubs
│   │   ├── registry-generator.ts   # BlockManager
│   │   └── population-generator.ts # Population configs
│   └── utils/
│       └── naming.ts               # Naming conventions
├── package.json
├── tsconfig.json
└── README.md
```

## CLI Options

### sync command

```bash
cms-sync sync [options]
```

Options:
- `--dry-run` - Show what would be generated without writing files
- `--watch` - Watch for changes (planned)

### types-only command

```bash
cms-sync types-only
```

Faster alternative when you only need type updates.

## Exit Codes

- `0` - Success
- `1` - Error (parsing failed, file not found, etc.)

## Error Handling

The tool handles:
- ✅ Missing Strapi components file
- ✅ Invalid interface names
- ✅ Unknown type mappings (fallback to `any`)
- ✅ Circular component references (depth limit)

Errors are logged with context and the process exits with code 1.

## Contributing

When modifying the sync tool:

1. Update types in `src/types.ts`
2. Test with real Strapi components
3. Verify generated output compiles
4. Check that existing components aren't overwritten

## License

MIT
