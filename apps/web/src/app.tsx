import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router";
import { LibraryProvider, useLibraryLoad } from "./library-context";
import { AppShell } from "./views/app-shell";
import { ImportView } from "./views/import";
import { LibraryLoadError } from "./views/library-load-error";
import { LibraryView } from "./views/library";
import { ReaderView } from "./views/reader";
import { SettingsView } from "./views/settings";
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
            <Route path="/library" element={<LibraryView />} />
            <Route path="/import" element={<ImportView />} />
            <Route path="/read/:id" element={<ReaderView />} />
          </Route>
          <Route path="*" element={<Navigate to="/library" replace />} />
        </Routes>
      </LibraryProvider>
    </BrowserRouter>
  );
}

/**
 * Where a launch lands once the splash leaves: the welcome on the first on this
 * Device, else the library (which says so when the library failed to open).
 */
function Start() {
  const load = useLibraryLoad();
  const welcome = load.status === "open" && load.library.needsWelcome;
  return <Navigate to={welcome ? "/welcome" : "/library"} replace />;
}

/** The screens that need the open library; when it failed to open, they say so instead. */
function NeedsLibrary() {
  const load = useLibraryLoad();
  return load.status === "open" ? (
    <Outlet />
  ) : (
    <AppShell>
      <LibraryLoadError failure={load.failure} level={1} />
    </AppShell>
  );
}
