import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { LibraryProvider, useLibrary } from "./library-context";
import { ImportView } from "./views/import";
import { LibraryView } from "./views/library";
import { ReaderView } from "./views/reader";
import { SettingsView } from "./views/settings";
import { WelcomeView } from "./views/welcome";

export function App() {
  return (
    <LibraryProvider>
      <BrowserRouter>
        <Routes>
          <Route index element={<Start />} />
          <Route path="/welcome" element={<WelcomeView />} />
          <Route path="/library" element={<LibraryView />} />
          <Route path="/import" element={<ImportView />} />
          <Route path="/read/:id" element={<ReaderView />} />
          <Route path="/settings" element={<SettingsView />} />
          <Route path="*" element={<Navigate to="/library" replace />} />
        </Routes>
      </BrowserRouter>
    </LibraryProvider>
  );
}

/** Where a launch lands once the splash leaves: the welcome on the first on this Device, else the library. */
function Start() {
  const { needsWelcome } = useLibrary();
  return <Navigate to={needsWelcome ? "/welcome" : "/library"} replace />;
}
