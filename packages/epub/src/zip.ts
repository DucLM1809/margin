import type { EpubLoader } from "foliate-js/epub.js";
import { BlobWriter, configure, TextWriter, type ZipReader } from "foliate-js/vendor/zip.js";

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

/** Whether the bytes start like a zip file, as every EPUB does. */
export function hasZipMagic(bytes: ArrayBuffer): boolean {
  const head = new Uint8Array(bytes.slice(0, ZIP_MAGIC.length));
  return ZIP_MAGIC.every((byte, i) => head[i] === byte);
}

/** Lets foliate-js read the entries of an open zip file. */
export async function zipLoader(zip: ZipReader): Promise<EpubLoader> {
  configure({ useWebWorkers: false });
  const entries = new Map((await zip.getEntries()).map((entry) => [entry.filename, entry]));
  return {
    loadText: (name) => entries.get(name)?.getData(new TextWriter()) ?? null,
    loadBlob: (name, type) => entries.get(name)?.getData(new BlobWriter(type)) ?? null,
    getSize: (name) => entries.get(name)?.uncompressedSize ?? 0,
  };
}
