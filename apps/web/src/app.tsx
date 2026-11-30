import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { LibraryProvider } from "./library-context";
import { LibraryView } from "./views/library";

export function App() {
  return (
    <LibraryProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/library" element={<LibraryView />} />
          <Route path="*" element={<Navigate to="/library" replace />} />
        </Routes>
      </BrowserRouter>
    </LibraryProvider>
  );
}
