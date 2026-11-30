import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { LibraryProvider } from "./library-context";
import { LibraryScreen } from "./screens/library";

export function App() {
  return (
    <LibraryProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/library" element={<LibraryScreen />} />
          <Route path="*" element={<Navigate to="/library" replace />} />
        </Routes>
      </BrowserRouter>
    </LibraryProvider>
  );
}
