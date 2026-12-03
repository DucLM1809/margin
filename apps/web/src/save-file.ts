/**
 * Save text as a file on the Device, through the browser's download, so it
 * works with no network.
 */
export function saveTextFile({
  filename,
  text,
  type,
}: {
  filename: string;
  text: string;
  /** Media type, such as `text/markdown`. */
  type: string;
}): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Kept a moment, so the download has started reading it.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
