import { Dexie, type EntityTable } from "dexie";
import type { Book } from "./book";

export interface BookRecord extends Book {
  updatedAt: number;
  deletedAt: number | null;
}

export type MarginDatabase = Dexie & {
  books: EntityTable<BookRecord, "id">;
};

export function openDatabase(name: string): MarginDatabase {
  const db = new Dexie(name) as MarginDatabase;
  db.version(1).stores({
    books: "id, updatedAt",
  });
  return db;
}

/** Book files and covers live in OPFS, one directory per library. */
export async function openFileStore(name: string): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(name, { create: true });
}

export async function removeFileStore(name: string): Promise<void> {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(name, { recursive: true });
}

/** Ask the browser not to evict the library when space runs low. */
export async function keepStorage(): Promise<void> {
  if (!navigator.storage?.persist) return;
  if (await navigator.storage.persisted()) return;
  await navigator.storage.persist();
}
