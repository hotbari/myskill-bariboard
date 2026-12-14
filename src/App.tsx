import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Status } from "./api";
import SkillList from "./pages/SkillList";
import Overlaps from "./pages/Overlaps";
import ArchivePage from "./pages/ArchivePage";
import ArtifactsPage from "./pages/ArtifactsPage";
import StatusPage from "./pages/StatusPage";
import BrandMascot from "./ui/BrandMascot";
import { IconArchive, IconFile, IconLayers, IconList, IconMonitor, IconMoon, IconRefresh, IconSliders, IconSun } from "./ui/icons";
import { ToastProvider } from "./ui/Toast";
import { useTheme, type ThemeChoice } from "./ui/theme";

type Tab = "skills" | "overlaps" | "artifacts" | "archive" | "status";
const TABS: [Tab, string, typeof IconList][] = [
  ["skills", "스킬 목록", IconList],
  ["overlaps", "유사 스킬 그룹", IconLayers],
  ["artifacts", "결과물", IconFile],
  ["archive", "보관함", IconArchive],
  ["status", "상태·설정", IconSliders],
];

const THEME_LABEL: Record<ThemeChoice, string> = { system: "시스템 설정", light: "라이트", dark: "다크" };
const THEME_ICON: Record<ThemeChoice, typeof IconSun> = { system: IconMonitor, light: IconSun, dark: IconMoon };

export default function App() {
  const [tab, setTab] = useState<Tab>("skills");
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const theme = useTheme();
  const menuTabRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      setStatus(await api.refresh());
      setVersion((v) => v + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const changed = useCallback(async () => {
    try {
      setStatus(await api.getStatus());
      setVersion((v) => v + 1);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // 메뉴판을 열면 첫 항목으로, 닫으면 MENU 탭으로 포커스를 옮긴다.
  useEffect(() => {
    if (menuOpen) firstItemRef.current?.focus();
    else if (wasOpen.current) menuTabRef.current?.focus();
    wasOpen.current = menuOpen;
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const go = (next: Tab) => {
    setTab(next);
    setMenuOpen(false);
  };

  if (error && !status) return <div className="splash"><p className="error">{error}</p></div>;
  if (!status) {
    return (
      <div className="splash" role="status">
        <div>
          <BrandMascot size={56} />
          <h2>세션 기록을 읽는 중입니다</h2>
          <p className="note">처음 실행할 때는 시간이 걸릴 수 있습니다…</p>
        </div>
      </div>
    );
  }
  if (!status.claudeDirFound) {
    return (
      <div className="splash">
        <div>
          <h2>Claude Code 데이터 폴더를 찾지 못했습니다</h2>
          <p>
            찾은 위치: <code>{status.claudeDir}</code>
          </p>
          <p>Claude Code를 설치하고 한 번 실행한 뒤 다시 열어 주세요.</p>
        </div>
      </div>
    );
  }

  const ThemeIcon = THEME_ICON[theme.choice];
  const themeName = `화면 테마: ${THEME_LABEL[theme.choice]} (눌러서 바꾸기)`;
  return (
    <ToastProvider>
      <div className="app" data-menu={menuOpen ? "open" : "closed"}>
        <nav className="board" aria-label="화면 메뉴" inert={!menuOpen}>
          <div className="board-brand">
            <BrandMascot size={36} />
            <span>Skill Dashboard</span>
          </div>
          <ul className="board-list">
            {TABS.map(([key, label, Icon], i) => (
              <li key={key} data-current={tab === key ? "true" : undefined}>
                <span className="ticks" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <button
                  ref={i === 0 ? firstItemRef : undefined}
                  className="board-item"
                  aria-current={tab === key ? "page" : undefined}
                  onClick={() => go(key)}
                >
                  <Icon size={18} />
                  {label}
                </button>
              </li>
            ))}
          </ul>
          <div className="board-foot">
            <button className="board-item" disabled={busy} onClick={refresh}>
              <IconRefresh size={18} />
              {busy ? "수집 중…" : "새로 고침"}
            </button>
            <button className="board-item" onClick={theme.next} aria-label={themeName}>
              <ThemeIcon size={18} />
              {THEME_LABEL[theme.choice]}
            </button>
          </div>
        </nav>
        <button className="scrim" tabIndex={-1} aria-label="메뉴 닫기" hidden={!menuOpen} onClick={() => setMenuOpen(false)} />
        <div className="stage" inert={menuOpen}>
          <aside className="rail">
            <div className="rail-brand" title="Skill Dashboard">
              <BrandMascot size={32} />
            </div>
            <nav aria-label="화면" className="rail-nav">
              {TABS.map(([key, label, Icon]) => (
                <button
                  key={key}
                  className="rail-item"
                  aria-label={label}
                  title={label}
                  aria-current={tab === key ? "page" : undefined}
                  onClick={() => go(key)}
                >
                  <Icon size={20} />
                </button>
              ))}
            </nav>
            <div className="rail-spacer" />
            <button className="rail-item" aria-label={busy ? "수집 중" : "새로 고침"} title="새로 고침" disabled={busy} onClick={refresh}>
              <IconRefresh size={20} />
            </button>
            <button className="rail-item" aria-label={themeName} title={THEME_LABEL[theme.choice]} onClick={theme.next}>
              <ThemeIcon size={20} />
            </button>
          </aside>
          <button ref={menuTabRef} className="menu-tab" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <span aria-hidden="true">MENU</span>
            <span className="sr-only">메뉴 열기</span>
          </button>
          <main className="content">
            {error && <p className="error" role="alert">{error}</p>}
            {tab === "skills" && <SkillList status={status} version={version} onChanged={changed} />}
            {tab === "overlaps" && <Overlaps status={status} version={version} onChanged={changed} />}
            {tab === "artifacts" && <ArtifactsPage version={version} />}
            {tab === "archive" && <ArchivePage version={version} onChanged={changed} />}
            {tab === "status" && <StatusPage status={status} busy={busy} onRefresh={refresh} />}
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
