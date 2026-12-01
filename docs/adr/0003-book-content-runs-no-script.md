# Book content renders with scripts off, and the reader takes input outside it

Margin renders each section of a Book in an iframe sandboxed with `allow-same-origin` only, so book content can never run script, and injects a Content Security Policy (`default-src 'none'`, with images, fonts, media and styles allowed only from `blob:` and `data:`) as the first element of every section's head, so it can never reach the network. foliate-js, our EPUB engine, sets `allow-scripts` on its iframes by default to work around WebKit bug 218086 (event listeners inside a sandboxed iframe without `allow-scripts` never fire), and leaves blocking scripts to CSP. We patch that one attribute (`patches/foliate-js@1.0.1.patch`) instead, because a sandbox that allows same-origin script is no sandbox (NFR-13), and we take all reader input — taps, clicks, swipes, keys — on elements in the app's own document laid over the iframe, so the WebKit bug can't break Page turns. The same patch drops foliate-js's rule that forces one column in portrait, since the Spread follows the reader's width alone.

## Consequences

- Nothing inside a section receives pointer events, so text selection (needed for Highlights in Phase 2) has to be designed around the overlay: for example, by passing a long press through to the iframe in browsers that deliver its events, or by selecting from the overlay with `caretPositionFromPoint`.
- Upgrading foliate-js means re-applying the patch; `pnpm install` fails loudly if it no longer applies.
