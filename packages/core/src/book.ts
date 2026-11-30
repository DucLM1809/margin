/** A Book in the user's library (see CONTEXT.md). Fields grow as Import lands. */
export interface Book {
  id: string;
  title: string;
  author: string | null;
}
