import Highlight from '@tiptap/extension-highlight';
import { TableKit } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyleKit } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';
import { ResizableImage } from './resizable-image.ts';

// What a manuscript can contain. The editor and the PDF sheets (lib/print-sheets.ts) share the list,
// so a document is laid out in the same way on screen and on paper.
export const documentExtensions = [
  StarterKit.configure({ link: { openOnClick: false } }), TextStyleKit, TableKit.configure({ table: { resizable: true } }),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  ResizableImage.configure({ allowBase64: true, resize: { enabled: true, directions: ['top-left', 'top-right', 'bottom-left', 'bottom-right'], minWidth: 40, minHeight: 40, alwaysPreserveAspectRatio: true } }),
  Highlight.configure({ multicolor: true }),
];
