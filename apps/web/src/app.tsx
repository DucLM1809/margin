import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { LibraryProvider } from "./library-context";
import { ImportView } from "./views/import";
import { LibraryView } from "./views/library";
import { ReaderView } from "./views/reader";
import { SettingsView } from "./views/settings";

export function App() {
  return (
    <LibraryProvider>
      <BrowserRouter>
        <Routes>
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
