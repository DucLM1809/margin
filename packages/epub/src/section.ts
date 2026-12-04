const XHTML_NS = "http://www.w3.org/1999/xhtml";

/**
 * A section document's head, made the first thing in it when it has none, as
 * the reader shows every section (its content policy goes there). Adding one
 * moves the body's CFI step from /2 to /4, so anything that takes CFIs from a
 * section's text must add it too.
 */
export function headOf(doc: Document): Element {
  const root = doc.documentElement;
  const known = doc.head ?? root.querySelector("head");
  if (known) return known;
  const head = doc.createElementNS(XHTML_NS, "head");
  root.prepend(head);
  return head;
}

/** Whether foliate-js would show a document parsed as XHTML as HTML instead: it isn't valid XHTML. */
export function isInvalidXhtml(doc: Document): boolean {
  return doc.querySelector("parsererror") !== null || !doc.documentElement.namespaceURI;
}
