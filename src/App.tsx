import { Boxes, Lock, Sparkles, Wrench } from "lucide-react";
import { HashRouter, NavLink, Route, Routes } from "react-router-dom";
import { useAi, useAiActive } from "./ai/settings";
import { ChatWidget } from "./chat/ChatWidget";
import { AiSettingsPage } from "./pages/AiSettingsPage";
import { Home } from "./pages/Home";
import { Sandbox } from "./pages/Sandbox";
import { ToolsPage } from "./pages/ToolsPage";
import { useWorkspace } from "./state/workspace";
import { Credit } from "./ui/Credit";
import { Logo } from "./ui/icons";

function Nav() {
  const presenter = useWorkspace((s) => s.presenter);
  const ai = useAiActive();
  const locked = useAi((s) => s.status === "locked");
  if (presenter) return null;
  return (
    <header className="nav">
      <NavLink to="/" className="brand">
        <Logo /> <span>Data Engineering Lab</span>
      </NavLink>
      <nav>
        <NavLink to="/sandbox" title="Sandbox">
          <Boxes size={16} /> <span className="nav-label">Sandbox</span>
        </NavLink>
        <NavLink to="/tools" title="Tool library">
          <Wrench size={16} /> <span className="nav-label">Tools</span>
        </NavLink>
      </nav>
      <kr-roadmaps current="dataeng" />
      <span className="grow" />
      <NavLink to="/ai" className={`ai-chip${ai ? " on" : ""}${locked ? " locked" : ""}`} title={locked ? "Your saved AI key is locked: enter your passphrase" : ai ? "AI review is on" : "Add an AI key for a tailored review of your design"}>
        {locked ? <Lock size={14} /> : <Sparkles size={14} />} <span className="nav-label">{locked ? "Unlock AI" : ai ? "AI on" : "Add AI"}</span>
      </NavLink>
    </header>
  );
}

export function App() {
  return (
    <HashRouter>
      <div className="app">
        <Nav />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/sandbox" element={<Sandbox />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/ai" element={<AiSettingsPage />} />
          <Route path="*" element={<Home />} />
        </Routes>
        <Credit />
        <ChatWidget />
      </div>
    </HashRouter>
  );
}
