import { Routes, Route, Navigate } from "react-router-dom";

import Nav from "./components/Nav"
import SingPage from "./sing/SingPage";

import "@picocss/pico/css/pico.min.css";
import "@picocss/pico/css/pico.colors.css";
import "./App.css";

function App() {
  return (
    <>
      <Nav />
      <Routes>
        <Route path="/sing" element={<SingPage />} />
        <Route path="*" element={<Navigate to="/sing" replace />} />
      </Routes>
    </>
  )
}

export default App;
