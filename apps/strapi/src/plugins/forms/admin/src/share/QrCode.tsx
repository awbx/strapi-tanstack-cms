/**
 * A QR code of a URL, drawn in the browser (qrcode-generator), with SVG and
 * PNG downloads. Loaded on demand (React.lazy in SharePanel): the generator
 * stays out of the forms list and the builder.
 */
import * as React from 'react';

import { Button, Flex } from '@strapi/design-system';
import { Download } from '@strapi/icons';
import qrcode from 'qrcode-generator';

import { useT } from '../utils/i18n';

/** The modules of a QR code as one SVG path (one square per dark module). */
export function qrPath(text: string): { size: number; d: string } {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  let d = '';
  for (let row = 0; row < size; row += 1) for (let col = 0; col < size; col += 1) if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
  return { size, d };
}

const MARGIN = 4;
const EXPORT_SIZE = 1024;

function save(url: string, fileName: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
}

export default function QrCode({ text, label, fileName }: { text: string; label: string; fileName: string }) {
  const { t } = useT();
  const { size, d } = React.useMemo(() => qrPath(text), [text]);
  const box = size + MARGIN * 2;
  // Always dark on white, whatever the admin's theme: scanners need the contrast.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" width="${EXPORT_SIZE}" height="${EXPORT_SIZE}" shape-rendering="crispEdges"><rect width="${box}" height="${box}" fill="#fff"/><path transform="translate(${MARGIN} ${MARGIN})" fill="#000" d="${d}"/></svg>`;

  const downloadSvg = () => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    save(url, `${fileName}.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadPng = () => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = EXPORT_SIZE;
      canvas.height = EXPORT_SIZE;
      const context = canvas.getContext('2d');
      context?.drawImage(image, 0, 0, EXPORT_SIZE, EXPORT_SIZE);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const png = URL.createObjectURL(blob);
        save(png, `${fileName}.png`);
        setTimeout(() => URL.revokeObjectURL(png), 1000);
      }, 'image/png');
    };
    image.src = url;
  };

  return (
    <Flex direction="column" alignItems="center" gap={3}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${box} ${box}`} width={176} height={176} shapeRendering="crispEdges" data-testid="share-qr">
        <rect width={box} height={box} fill="#fff" />
        <path transform={`translate(${MARGIN} ${MARGIN})`} fill="#000" d={d} />
      </svg>
      <Flex gap={2}>
        <Button variant="tertiary" size="S" startIcon={<Download />} onClick={downloadSvg}>
          {t('share.downloadAs', '{format} file', { format: 'SVG' })}
        </Button>
        <Button variant="tertiary" size="S" startIcon={<Download />} onClick={downloadPng}>
          {t('share.downloadAs', '{format} file', { format: 'PNG' })}
        </Button>
      </Flex>
    </Flex>
  );
}
