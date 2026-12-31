# Margin

A local-first reader for DRM-free EPUBs and text PDFs that people already own. Books live on the device; only metadata, reading positions and annotations move between devices.

## Library

**Book**:
One DRM-free file in the user's library, identified across devices by the hash of its file: either a reflowable EPUB 2 or 3, or a PDF with a text layer, shown with its own fixed layout.
_Avoid_: Title, ebook, file

**Unsupported Book**:
A Book of a kind this version of Margin can't open (a later version's kind), known only through Sync: listed with its title, author and Generated cover, it can be made a Favorite, marked Finished and Removed here, and opening it says "Update Margin to open this Book".
_Avoid_: Unknown book, locked book

**Book status**:
Where the reader is with a Book: New until the first Page turn past the opening Screen, then Reading, and Finished only when the user marks it so. Across Devices the latest change to it wins, Finished carrying when it was marked; a Favorite changed on another Device never undoes it, nor it a Favorite.
_Avoid_: Done, complete, read

**Favorite**:
A Book the user has marked with the heart on its cover, so the Favorites filter can find it; marking it again or clearing it changes nothing else about the Book. Across Devices the latest change wins.
_Avoid_: Star, like, pin

**Import**:
Bringing an EPUB or PDF file into the library on this device, ending with a Book or a failure. A PDF fails when most of its pages have no text (a scan) or when it is locked with a password; pages without text in an accepted PDF have no Search or Highlights.
_Avoid_: Upload, add (as a noun)

**Remove**:
Taking a Book off this Device: its file is deleted, but its Highlights, Notes, Bookmarks and Reading position are kept, and importing the same file again brings the Book back with them.
_Avoid_: Delete

**Not on this Device**:
A Book whose record is here but whose file is not, because it was Removed here or imported only on another Device; it can't be read until its file is imported here. This sits beside Book status, not within it.
_Avoid_: Missing, cloud, ghost, unavailable

**Book on Device**:
A Device of the Account holding a Book's file: importing the Book there makes it so, and Removing it there or signing that Device out ends it. A Book Not on this Device that another Device holds is listed On your other Devices; one on no Device leaves the library, its Highlights staying in Notes.
_Avoid_: Copy, replica

**Generated cover**:
A typographic cover (colour, hand-lettered title and, when the EPUB names one, the author) made for an EPUB Book with no cover image, a PDF Book whose first Page can't be drawn, or any Book Not on this Device, since no cover image syncs; otherwise a PDF Book's cover is its first Page.
_Avoid_: Placeholder cover

## Reading

**Page**:
A fixed position in a Book, the same on every device and at every setting: in an EPUB, every 1,024 characters of text; in a PDF, one of its pages, numbered from 1 in file order whatever its printed label.
_Avoid_: Printed page, publisher page, page label

**Screen**:
The text visible in the reader right now; how many Pages it spans depends on text size, typeface, spacing and margins.
_Avoid_: Page (for what is on screen), view

**Page turn**:
Moving the reader forward or back by one Screen.
_Avoid_: Page flip

**Page-turn style**:
How a Page turn looks: Curl (the page peels like paper, following the finger on touch; in a Spread the right Screen turns over onto the left), Fade, or None. Curl shows as Fade in a PDF Book, and when the system asks for reduced motion.

**Zoom**:
How much larger than fitted to the Screen a PDF Book's Pages show. It belongs to the open Book, returns to fit on each Page turn, and is neither a Reading setting nor synced.
_Avoid_: Text size, scale, magnification

**Spread**:
Two Screens shown side by side as facing pages on wide displays.

**Reading position**:
Where the user is in a Book, stored as a CFI in an EPUB or a PDF location in a PDF; the latest one wins across devices, and of two recorded in the same millisecond, the one from the larger Device id, so every Device settles the tie the same way.
_Avoid_: Progress (for the location itself), last page

**CFI**:
EPUB Canonical Fragment Identifier: a stable pointer to a location or range inside an EPUB Book.

**PDF location**:
A stable pointer inside a PDF Book: a Page and a character offset in that Page's text; a range is two of them.
_Avoid_: CFI (for a PDF)

**Reading settings**:
The user's theme, typeface, text size, line spacing, margins and page-turn style, applied to every Book. Theme, typeface and page-turn style are one set across Devices; text size, line spacing and margins belong to each Device.
_Avoid_: Book settings, preferences

**Search match**:
Text found by searching in a Book, marked on the Screen after jumping to it; it is never saved and clears on the next Page turn.
_Avoid_: Highlight, result (for the marked text)

**Bookmark**:
A saved Reading position the user marked deliberately, shown with its Page and a snippet. Deleted on any Device, it is deleted on every one.

## Annotations

**Highlight**:
A saved text range in a Book with a colour: Yellow, Green or Pink. Highlights may overlap and never merge; deleting one deletes its Note. Across Devices its colour and its Note each keep the latest change, and a deletion wins over any change to it, whenever made: a deleted Highlight never comes back. It keeps the Page and chapter it was made at, so it shows them on a Device where its Book is Not on this Device.
_Avoid_: Annotation, mark, butter/sage/blush (those are design token names only)

**Note**:
Free text attached to a Highlight; a Highlight has at most one Note, and a Note has no existence without one. Writing a Note on text that isn't highlighted yet makes a Yellow Highlight for it.
_Avoid_: Comment, annotation

**Featured note**:
The Note shown large when a Book is Finished: the longest Note in the Book (of equally long ones, the most recently updated), or the most recent Highlight when the Book has no Notes.

**Export**:
Saving Highlights and their Notes, for one Book or for all Books, as a Markdown file the user keeps.
_Avoid_: Backup, download

## Sync

**Account**:
The user's identity for Sync, signed in with a link sent to their email; Margin works fully without one. Deleting it erases Margin's copy of everything that syncs and signs out every Device, each keeping its own records; the address can then sign in to a new, empty Account.
_Avoid_: Profile, login (as a noun)

**Device**:
One phone, tablet or computer running Margin (each browser on it is a Device of its own); once signed in to the Account, it takes part in Sync. Signing out takes it off the Account; signing in again joins it as a new Device. Another Device can sign it out too: it learns on its next request to the API, and keeps everything on it. Highlights and Bookmarks Sync brought from an earlier Account stay on it. Joining another Account doesn't send them there, nor does changing or deleting one afterwards: that stays on this Device. Once the Device is back on the earlier Account and has synced, changes to them sync again.

**Sync**:
Moving Book metadata, Reading positions, Bookmarks, Highlights, Collections and settings between the user's Devices; the EPUB file itself never leaves the Device. The "Keep devices in step" switch pauses it on one Device: changes made there wait, and go once it is on again.
_Avoid_: Backup, cloud library
