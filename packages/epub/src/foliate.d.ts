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
}
