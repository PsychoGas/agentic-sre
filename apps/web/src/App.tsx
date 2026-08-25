import { BrowserRouter, Route, Routes } from "react-router-dom";
import { LandingPage } from "@/landing/LandingPage";
import { ConsolePage } from "@/console/ConsolePage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/console" element={<ConsolePage />} />
      </Routes>
    </BrowserRouter>
  );
}
