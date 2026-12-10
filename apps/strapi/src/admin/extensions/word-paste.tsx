import { useEffect } from 'react';
import { useNotification } from '@strapi/strapi/admin';
import { defineRichTextComponent } from '@notum-cz/strapi-plugin-tiptap-editor/strapi-admin';
import { cleanWordHtml } from '@cms/shared/rich-text-paste';

/*
 * Paste from Word, LibreOffice and Google Docs into the rich-text editor:
 * the clipboard HTML goes through cleanWordHtml (@cms/shared/rich-text-paste)
 * before ProseMirror reads it. Real lists instead of Word's marker
 * paragraphs, numbered headings out of their list, no empty paragraphs, no
 * table of contents. Other pastes are left as they are.
 *
 * Hooked through the editor plugin's own extension point: a registered
 * rich-text component may bring its own Tiptap extension (`extension()`),
 * and the plugin adds every registered component's extension to every
 * editor. This one is a plain Extension with `transformPastedHTML`, not a
 * node. No preset enables it as a component, so it never shows in the
 * "Insert component" menu; it still runs in every rich-text field.
 */

const DROPPED_IMAGES_EVENT = 'cms:rich-text-paste:dropped-images';

export const wordPaste = defineRichTextComponent({
  name: 'wordPaste',
  label: 'Paste from Word',
  attributes: {},
  extension: ({ Extension }) =>
    Extension.create({
      name: 'wordPaste',
      transformPastedHTML(html: string) {
        // The field's preset decides which heading levels exist (H2-H4 in
        // `body`): Word's Heading 1 lands on the first one.
        const heading = this.editor.extensionManager.extensions.find((ext: { name: string }) => ext.name === 'heading');
        const headingLevels = (heading?.options as { levels?: number[] } | undefined)?.levels;
        const { html: cleaned, droppedImages } = cleanWordHtml(html, { headingLevels });
        if (droppedImages > 0) {
          window.dispatchEvent(new CustomEvent(DROPPED_IMAGES_EVENT, { detail: { droppedImages } }));
        }
        return cleaned;
      },
    }),
});

/**
 * Tells the editor which images were left out of a paste (Word's images are
 * files on the author's disk or embedded data, which neither the editor nor
 * the site keep). Mounted in the content manager's edit view, where the
 * rich-text fields are; renders nothing.
 */
export function DroppedImagesNotice() {
  const { toggleNotification } = useNotification();
  useEffect(() => {
    const notify = (event: Event) => {
      const count = (event as CustomEvent<{ droppedImages: number }>).detail.droppedImages;
      toggleNotification({
        type: 'warning',
        title: count === 1 ? 'An image was not pasted.' : `${count} images were not pasted.`,
        message: `Images from Word or other documents can't be copied with the text: upload ${count === 1 ? 'it' : 'them'} to the media library and insert ${count === 1 ? 'it' : 'them'} with the image button.`,
        timeout: 10_000,
      });
    };
    window.addEventListener(DROPPED_IMAGES_EVENT, notify);
    return () => window.removeEventListener(DROPPED_IMAGES_EVENT, notify);
  }, [toggleNotification]);
  return null;
}
