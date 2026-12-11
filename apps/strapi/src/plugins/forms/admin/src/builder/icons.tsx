/**
 * The field type icons: the Content-Type Builder's attribute symbols
 * (@strapi/icons/symbols), so a "short text" looks like a CTB text field.
 */
import * as React from 'react';

import { Box } from '@strapi/design-system';
import {
  BlocksField,
  BooleanField,
  ComponentField,
  DateField,
  DynamicZoneField,
  EmailField,
  EnumerationField,
  JsonField,
  MarkdownField,
  MediaField,
  NumberField,
  PasswordField,
  RelationField,
  TextField,
  UidField,
} from '@strapi/icons/symbols';
import { styled } from 'styled-components';

import type { PaletteType } from '../lib/palette';

type Symbol = React.ComponentType<React.SVGProps<SVGSVGElement>>;

const ICONS: Record<PaletteType, Symbol> = {
  shortText: TextField,
  longText: TextField,
  richText: MarkdownField,
  email: EmailField,
  phone: TextField,
  url: TextField,
  password: PasswordField,
  number: NumberField,
  currency: NumberField,
  slider: NumberField,
  percentage: NumberField,
  date: DateField,
  time: DateField,
  datetime: DateField,
  dateRange: DateField,
  duration: DateField,
  select: EnumerationField,
  multiSelect: EnumerationField,
  radio: EnumerationField,
  checkboxes: EnumerationField,
  yesNo: BooleanField,
  collection: RelationField,
  imageChoice: MediaField,
  rating: NumberField,
  scale: NumberField,
  matrix: JsonField,
  ranking: EnumerationField,
  fullName: ComponentField,
  address: ComponentField,
  country: EnumerationField,
  language: EnumerationField,
  mapPin: JsonField,
  file: MediaField,
  imageCapture: MediaField,
  signature: MediaField,
  color: TextField,
  consent: BooleanField,
  hidden: UidField,
  calculated: NumberField,
  repeater: ComponentField,
  heading: BlocksField,
  paragraph: BlocksField,
  image: MediaField,
  divider: BlocksField,
  captcha: PasswordField,
  section: ComponentField,
  step: DynamicZoneField,
};

const IconBox = styled(Box)`
  svg {
    width: 100%;
    height: 100%;
  }
`;

/** The type's symbol, 3.2rem like the CTB's attribute icons (2.4rem in the palette). */
export const TypeIcon = React.memo(function TypeIcon({ type, size = '3.2rem' }: { type: PaletteType; size?: string }) {
  const Icon = ICONS[type] ?? TextField;
  return (
    <IconBox width={size} height={size} shrink={0} aria-hidden>
      <Icon />
    </IconBox>
  );
});
