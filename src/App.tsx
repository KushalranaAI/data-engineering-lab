import { Activity, Boxes, Database, Lock, Moon, Route as RouteIcon, Sparkles, Sun, Wrench } from "lucide-react";
import { useEffect } from "react";
import { HashRouter, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useAi, useAiActive } from "./ai/settings";
import { ChatWidget } from "./chat/ChatWidget";
import { AiSettingsPage } from "./pages/AiSettingsPage";
import { Home } from "./pages/Home";
import { LearnPage, LessonPage, SimsPage } from "./pages/LearnPages";
import { SqlPage } from "./pages/SqlPage";
import { FAMILY, roadmapById } from "./design/roadmaps.js";
import { LESSONS, lessonBySlug } from "./lessons";
import { loadProgress } from "./progress";
import { Sandbox } from "./pages/Sandbox";
import { ToolsPage } from "./pages/ToolsPage";
import { useWorkspace } from "./state/workspace";
import { toggleTheme, useTheme } from "./theme";
import { Credit } from "./ui/Credit";
import { Logo } from "./ui/icons";

const PATH = roadmapById("dataeng")!.name;
const PAGES: Record<string, string> = { learn: "Lessons", sandbox: "Sandbox", sql: "SQL practice", sims: "Simulations", tools: "Tool library", ai: "AI settings" };

function Nav() {
  const presenter = useWorkspace((s) => s.presenter);
  const ai = useAiActive();
  const locked = useAi((s) => s.status === "locked");
  const dark = useTheme() === "dark";
  const [, section, slug] = useLocation().pathname.split("/"); // also re-reads progress on every navigation, so the path switcher stays current
  const page = (section === "learn" && lessonBySlug(slug)?.title) || PAGES[section];
  useEffect(() => {
    document.title = page ? `${page} · ${FAMILY.name} ${PATH}` : `${FAMILY.name} · ${PATH}`;
  }, [page]);
  if (presenter) return null;
  const done = loadProgress().lessonsDone ?? [];
  const next = LESSONS.find((l) => !done.includes(l.slug));
  return (
    <header className="nav">
      <NavLink to="/" className="brand">
        <Logo /> <span>{FAMILY.name} <small>{PATH}</small></span>
      </NavLink>
      <nav>
        <NavLink to="/learn" title="Lessons">
          <RouteIcon size={16} /> <span className="nav-label">Lessons</span>
        </NavLink>
        <NavLink to="/sandbox" title="Sandbox">
          <Boxes size={16} /> <span className="nav-label">Sandbox</span>
        </NavLink>
        <NavLink to="/sql" title="SQL practice">
          <Database size={16} /> <span className="nav-label">SQL</span>
        </NavLink>
        <NavLink to="/sims" title="Simulations">
          <Activity size={16} /> <span className="nav-label">Simulations</span>
        </NavLink>
        <NavLink to="/tools" title="Tool library">
          <Wrench size={16} /> <span className="nav-label">Tools</span>
        </NavLink>
      </nav>
      <kr-roadmaps
        current="dataeng"
        done={LESSONS.filter((l) => done.includes(l.slug)).length}
        total={LESSONS.length}
        resume-href={next ? `#/learn/${next.slug}` : undefined}
        resume-label={next ? `Chapter ${next.chapter}: ${next.title}` : undefined}
      />
      <kr-lantern world="dataeng" />
      <span className="grow" />
      <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} title="Theme">
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <NavLink to="/ai" className={`ai-chip${ai ? " on" : ""}${locked ? " locked" : ""}`} title={locked ? "Your saved AI key is locked: enter your passphrase" : ai ? "AI review is on" : "Add an AI key for a tailored review of your design"}>
        {locked ? <Lock size={14} /> : <Sparkles size={14} />} <span className="nav-label">{locked ? "Unlock AI" : "AI settings"}</span>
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
          <Route path="/learn" element={<LearnPage />} />
          <Route path="/learn/:slug" element={<LessonPage />} />
          <Route path="/sql" element={<SqlPage />} />
          <Route path="/sims" element={<SimsPage />} />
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
