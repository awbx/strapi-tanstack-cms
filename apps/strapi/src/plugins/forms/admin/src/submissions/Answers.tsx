/**
 * A submission's answers, each drawn for its type: files with download and
 * preview (images inline, fetched only once on screen), the signature as an
 * image, a matrix as a table, a ranking as an ordered list, a map pin as
 * coordinates with a link to the map, a colour swatch, links for URLs and
 * emails, text as typed (line breaks kept).
 */
import * as React from 'react';

import { Box, Flex, IconButton, Link, Typography } from '@strapi/design-system';
import { Download, Eye, File, Image as ImageIcon } from '@strapi/icons';
import { useFetchClient, useNotification } from '@strapi/strapi/admin';

import { API, errorLines, saveBlob, type SubmissionDetail } from '../api';
import { fileSize, mapPoint, matrixRows, pointText, rankingItems } from '../lib/submission';
import { useT } from '../utils/i18n';

export type FileInfo = SubmissionDetail['files'][number];
type Row = SubmissionDetail['summary'][number];

const previewable = (type: string) => type.startsWith('image/') && type !== 'image/svg+xml';

/** True once the element has been on screen (then stays true). */
function useSeen<T extends HTMLElement>(): [React.RefObject<T>, boolean] {
  const ref = React.useRef<T>(null);
  const [seen, setSeen] = React.useState(false);
  React.useEffect(() => {
    const element = ref.current;
    if (!element || seen) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { rootMargin: '200px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  return [ref, seen];
}

/** A file read through the authenticated admin route, as an object URL (revoked on unmount). */
function useFileUrl(file: FileInfo, enabled: boolean) {
  const { get } = useFetchClient();
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    let current: string | null = null;
    get<Blob>(`${API}/files/${file.ref}`, { responseType: 'blob', signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        current = URL.createObjectURL(data);
        setUrl(current);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (current) URL.revokeObjectURL(current);
    };
  }, [file.ref, enabled, get]);
  return url;
}

/** A signature is ink on paper: always on white, or dark ink vanishes in the dark theme. */
const PAPER = { background: '#fff' };

function Thumbnail({ file, alt, signature }: { file: FileInfo; alt: string; signature?: boolean }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const url = useFileUrl(file, seen);
  return (
    <Box
      ref={ref}
      background="neutral100"
      hasRadius
      borderColor="neutral150"
      padding={1}
      width={signature ? '32rem' : '16rem'}
      maxWidth="100%"
      height="12rem"
      display="flex"
      style={{ alignItems: 'center', justifyContent: 'center', ...(signature ? PAPER : {}) }}
    >
      {url ? <img src={url} alt={alt} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }} /> : <ImageIcon aria-hidden width="3.2rem" height="3.2rem" fill="neutral300" />}
    </Box>
  );
}

function FileItem({ file, signature }: { file: FileInfo; signature?: boolean }) {
  const { t } = useT();
  const { get } = useFetchClient();
  const { toggleNotification } = useNotification();
  async function fetchBlob() {
    try {
      const { data } = await get<Blob>(`${API}/files/${file.ref}`, { responseType: 'blob' });
      return data;
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
      return null;
    }
  }
  const download = async () => {
    const blob = await fetchBlob();
    if (blob) saveBlob(blob, file.name);
  };
  const preview = async () => {
    const view = window.open('', '_blank');
    const blob = await fetchBlob();
    if (!blob || !view) {
      view?.close();
      return;
    }
    const url = URL.createObjectURL(blob);
    view.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const image = previewable(file.type);
  return (
    <Flex direction="column" alignItems="flex-start" gap={2}>
      {image && <Thumbnail file={file} alt={signature ? t('detail.signature', 'Signature') : file.name} signature={signature} />}
      <Flex gap={2} background="neutral100" hasRadius paddingLeft={3} paddingRight={1} paddingTop={1} paddingBottom={1} maxWidth="100%">
        <Box color="neutral500" display="flex" aria-hidden flex="none">
          <File />
        </Box>
        <Typography variant="omega" textColor="neutral800" ellipsis title={file.name}>
          {file.name}
        </Typography>
        <Typography variant="pi" textColor="neutral600" style={{ whiteSpace: 'nowrap' }}>
          {fileSize(file.size)}
        </Typography>
        {(image || file.type === 'application/pdf' || file.type.startsWith('text/')) && (
          <IconButton label={t('detail.preview', 'Preview {name}', { name: file.name })} variant="ghost" size="S" onClick={() => void preview()}>
            <Eye />
          </IconButton>
        )}
        <IconButton label={t('detail.download', 'Download {name}', { name: file.name })} variant="ghost" size="S" onClick={() => void download()}>
          <Download />
        </IconButton>
      </Flex>
    </Flex>
  );
}

const Plain = ({ children }: { children: string }) => (
  <Typography tag="p" variant="omega" textColor="neutral800" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
    {children || '-'}
  </Typography>
);

export function Answer({ row, detail }: { row: Row; detail: SubmissionDetail }) {
  const { t } = useT();
  const value = row.path.split('.').reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined), detail.answers);
  switch (row.type) {
    case 'file':
    case 'imageCapture':
    case 'signature': {
      const files = detail.files.filter((file) => file.field === row.path || file.field.startsWith(`${row.path}.`));
      if (files.length === 0) return <Plain>{row.text}</Plain>;
      return (
        <Flex direction="column" alignItems="stretch" gap={3}>
          {files.map((file) => (
            <FileItem key={file.ref} file={file} signature={row.type === 'signature'} />
          ))}
        </Flex>
      );
    }
    case 'matrix': {
      const rows = matrixRows(row.text);
      if (!rows.length) return <Plain>{''}</Plain>;
      return (
        <Box tag="table" width="100%" style={{ borderCollapse: 'collapse' }}>
          <tbody>
            {rows.map((item) => (
              <Box tag="tr" key={item.row} borderColor="neutral150" style={{ borderWidth: '0 0 1px', borderStyle: 'solid' }}>
                <Box tag="th" paddingTop={2} paddingBottom={2} paddingRight={4} style={{ textAlign: 'left', fontWeight: 'normal', width: '50%' }}>
                  <Typography variant="omega" textColor="neutral600">
                    {item.row}
                  </Typography>
                </Box>
                <Box tag="td" paddingTop={2} paddingBottom={2}>
                  <Typography variant="omega" textColor="neutral800">
                    {item.answer || '-'}
                  </Typography>
                </Box>
              </Box>
            ))}
          </tbody>
        </Box>
      );
    }
    case 'ranking': {
      const items = rankingItems(row.text);
      if (!items.length) return <Plain>{''}</Plain>;
      return (
        <Flex tag="ol" direction="column" alignItems="stretch" gap={1} margin={0} padding={0} style={{ listStyle: 'none' }}>
          {items.map((item, index) => (
            <Flex tag="li" key={`${index}-${item}`} gap={2}>
              <Flex justifyContent="center" background="neutral150" hasRadius width="2.4rem" height="2.4rem" flex="none">
                <Typography variant="pi" fontWeight="bold" textColor="neutral700">
                  {index + 1}
                </Typography>
              </Flex>
              <Typography variant="omega" textColor="neutral800">
                {item}
              </Typography>
            </Flex>
          ))}
        </Flex>
      );
    }
    case 'mapPin': {
      const point = mapPoint(value);
      if (!point) return <Plain>{''}</Plain>;
      const href = `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=16/${point.lat}/${point.lng}`;
      return (
        <Flex gap={3} wrap="wrap">
          <Typography variant="omega" textColor="neutral800" fontWeight="semiBold">
            {pointText(point)}
          </Typography>
          <Link href={href} isExternal>
            {t('detail.openMap', 'Open the map')}
          </Link>
        </Flex>
      );
    }
    case 'color':
      return (
        <Flex gap={2}>
          <Box aria-hidden width="1.6rem" height="1.6rem" hasRadius borderColor="neutral200" style={{ background: /^#[0-9a-f]{3,8}$/i.test(String(value)) ? String(value) : 'transparent' }} />
          <Typography variant="omega" textColor="neutral800">
            {row.text}
          </Typography>
        </Flex>
      );
    case 'url':
      return /^https?:\/\//.test(String(value)) ? (
        <Link href={String(value)} isExternal rel="noreferrer noopener nofollow">
          {String(value)}
        </Link>
      ) : (
        <Plain>{row.text}</Plain>
      );
    case 'email':
      return row.text ? <Link href={`mailto:${row.text}`}>{row.text}</Link> : <Plain>{''}</Plain>;
    default:
      return <Plain>{row.text}</Plain>;
  }
}
