// Types for the parts of foliate-js (untyped JavaScript) that this package uses.

declare module "foliate-js/vendor/zip.js" {
  export interface ZipEntry {
    filename: string;
    directory: boolean;
    uncompressedSize: number;
    getData<T>(writer: Writer<T>): Promise<T>;
  }
  interface Writer<T> {
    readonly __output?: T;
  }
  export function configure(options: { useWebWorkers: boolean }): void;
  export class BlobReader {
    constructor(blob: Blob);
  }
  export class TextWriter implements Writer<string> {}
  export class BlobWriter implements Writer<Blob> {
    constructor(mimeType?: string);
  }
  export class ZipReader {
    constructor(reader: BlobReader);
    getEntries(): Promise<ZipEntry[]>;
    close(): Promise<void>;
  }
}

declare module "foliate-js/epub.js" {
  export interface EpubLoader {
    loadText(name: string): Promise<string> | null;
    loadBlob(name: string, type?: string): Promise<Blob> | null;
    getSize(name: string): number;
  }

  /** A string, or a map from language tag to string. */
  export type LanguageMap = string | Record<string, string>;

  /** After foliate tidies metadata, a contributor may be just its name. */
  export type Contributor = LanguageMap | { name?: LanguageMap };

  export interface TocItem {
    label?: string;
    href?: string;
    subitems?: TocItem[] | null;
  }

  export interface Section {
    id: string;
    cfi: string;
    linear?: string;
    createDocument(): Promise<Document>;
    /** A blob URL of the section with its resources replaced by blob URLs. */
    load(): Promise<string>;
    unload(): void;
  }

  export interface ManifestItem {
    href: string;
    mediaType: string;
  }

  export class EPUB {
    constructor(loader: EpubLoader);
    init(): Promise<this>;
    metadata: {
      title?: LanguageMap;
      language?: string | string[];
      author?: Contributor | Contributor[];
    };
    rendition: { layout?: string };
    sections: Section[];
    toc?: TocItem[];
    resources: { cover?: ManifestItem | null };
    /** Dispatches a `data` CustomEvent for each resource as it is loaded, to transform it. */
    transformTarget: EventTarget;
    /** Where a CFI points: its section and, once that is loaded, the Range. Throws on a malformed CFI. */
    resolveCFI(cfi: string): { index: number; anchor: (doc: Document) => Range | null };
    resolveHref(href: string): {
      index: number;
      anchor: (doc: Document) => Element | number | null;
    } | null;
    destroy(): void;
  }
}

declare module "foliate-js/epubcfi.js" {
  export function fromRange(range: Range): string;
  export function joinIndir(...parts: string[]): string;
  /** Negative when a comes before b in the Book, positive after, 0 when equal. */
  export function compare(a: string, b: string): number;
}

declare module "foliate-js/overlayer.js" {
  /** One line box of a Range, in its document's viewport (CSS px). */
  export interface OverlayRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  }

  /** An SVG laid over a section, drawing shapes over Ranges in it, each under a key. */
  export class Overlayer {
    constructor(doc: Document);
    readonly element: SVGSVGElement;
    /** Draw over a Range, replacing what is drawn under the key; the newest is on top. */
    add<T>(
      key: string,
      range: Range,
      draw: (rects: OverlayRect[], options: T) => Element,
      options: T,
    ): void;
    remove(key: string): void;
    /** Draw everything again where its Range now lies. */
    redraw(): void;
    /** The key and Range of the topmost drawing at a point in the section's viewport, if any. */
    hitTest(point: { x: number; y: number }): [key: string, range: Range] | [];
  }
}

declare module "foliate-js/paginator.js" {
  import type { EPUB } from "foliate-js/epub.js";
  import type { Overlayer } from "foliate-js/overlayer.js";

  /** The `<foliate-paginator>` element: lays out one section at a time in CSS columns. */
  export class Paginator extends HTMLElement {
    open(book: Pick<EPUB, "sections"> & Partial<Pick<EPUB, "transformTarget">>): void;
    goTo(target: {
      index: number;
      anchor?: number | ((doc: Document) => Range | Element | number | null);
    }): Promise<void>;
    /** Whether the last Screen of the last linear section is showing. */
    readonly atEnd: boolean;
    /** Whether the first Screen of the first linear section is showing. */
    readonly atStart: boolean;
    /** The Screen (or Spread) showing, counted from 1 in its section. */
    readonly page: number;
    /** How many Screens (or Spreads) the section takes, with an empty one at each end. */
    readonly pages: number;
    /** Columns side by side: 2 in a Spread. Undefined until a section is laid out. */
    readonly columnCount: number;
    next(): Promise<void>;
    prev(): Promise<void>;
    /** The section showing: its index in the spine, its document and its Overlayer, once attached. */
    getContents(): { index: number; doc: Document; overlayer?: Overlayer }[];
    /** Stylesheets for each section: one before the book's own CSS, one after. */
    setStyles(styles: [before: string, after: string]): void;
    destroy(): void;
  }

  global {
    interface HTMLElementTagNameMap {
      "foliate-paginator": Paginator;
    }
  }
}
