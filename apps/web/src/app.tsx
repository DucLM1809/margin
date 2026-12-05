import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router";
import { LibraryProvider, useLibraryLoad, type LoadFailure } from "./library-context";
import { AppShell } from "./views/app-shell";
import { BookDetailView } from "./views/book-detail";
import { FinishedView } from "./views/finished";
import { ImportView } from "./views/import";
import { LibraryLoadError } from "./views/library-load-error";
import { LibraryView } from "./views/library";
import { NotesAndHighlightsView } from "./views/notes-and-highlights";
import { ReaderView } from "./views/reader";
import { SettingsView } from "./views/settings";
import { SignInView } from "./views/sign-in";
import { SignInLinkView } from "./views/sign-in-link";
import { WelcomeView } from "./views/welcome";

export function App() {
  return (
    <BrowserRouter>
      <LibraryProvider>
        <Routes>
          <Route index element={<Start />} />
          {/* Settings stays reachable from the library error, so it shows the error itself. */}
          <Route path="/settings" element={<SettingsView />} />
          <Route element={<NeedsLibrary />}>
            <Route path="/welcome" element={<WelcomeView />} />
            <Route path="/sign-in" element={<SignInView />} />
            {/* SIGN_IN_LINK_PATH: where the emailed link opens. */}
            <Route path="/sign-in/link" element={<SignInLinkView />} />
            <Route path="/library" element={<LibraryView />} />
            <Route path="/import" element={<ImportView />} />
            <Route path="/notes" element={<NotesAndHighlightsView />} />
            <Route path="/book/:id" element={<BookDetailView />} />
            <Route path="/book/:id/finished" element={<FinishedView />} />
            {/* `/read/:id/search` shows search over the Book, which stays open behind it. */}
            <Route path="/read/:id/*" element={<ReaderView />} />
          </Route>
          <Route path="*" element={<Navigate to="/library" replace />} />
        </Routes>
      </LibraryProvider>
    </BrowserRouter>
  );
}

/**
 * Where a launch lands once the splash leaves: the welcome on the first on this
 * Device, else the library. A failed open says so here, so a successful retry
 * still goes to the welcome when it is owed.
 */
function Start() {
  const load = useLibraryLoad();
  switch (load.status) {
    case "failed":
      return <LibraryFailed failure={load.failure} />;
    case "open":
      return <Navigate to={load.state.needsWelcome ? "/welcome" : "/library"} replace />;
    default: {
      const _exhaustive: never = load;
      return _exhaustive;
    }
  }
}

/** The screens that need the open library; when it failed to open, they say so instead. */
function NeedsLibrary() {
  const load = useLibraryLoad();
  return load.status === "open" ? <Outlet /> : <LibraryFailed failure={load.failure} />;
}

function LibraryFailed({ failure }: { failure: LoadFailure }) {
  return (
    <AppShell>
      <LibraryLoadError failure={failure} level={1} />
    </AppShell>
  );
}
