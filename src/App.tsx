import { useCallback, useEffect, useState } from "react";
import { Archive, Copy, LayoutList, Monitor, Moon, RefreshCw, Settings, Sun, Layers } from "lucide-react";
import { api, type Status } from "./api";
import SkillList from "./pages/SkillList";
import Overlaps from "./pages/Overlaps";
import ArchivePage from "./pages/ArchivePage";
import StatusPage from "./pages/StatusPage";
import { ToastProvider } from "./ui/Toast";
import { useTheme, type ThemeChoice } from "./ui/theme";

type Tab = "skills" | "overlaps" | "archive" | "status";
const TABS: [Tab, string, typeof LayoutList][] = [
  ["skills", "스킬 목록", LayoutList],
  ["overlaps", "겹침 묶음", Layers],
  ["archive", "보관함", Archive],
  ["status", "상태·설정", Settings],
];

const THEME_LABEL: Record<ThemeChoice, string> = { system: "시스템 설정", light: "라이트", dark: "다크" };
const THEME_ICON: Record<ThemeChoice, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };

export default function App() {
  const [tab, setTab] = useState<Tab>("skills");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const theme = useTheme();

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

  if (error && !status) return <div className="splash"><p className="error">{error}</p></div>;
  if (!status) {
    return (
      <div className="splash" role="status">
        <div>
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
  return (
    <ToastProvider>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <Copy size={18} aria-hidden="true" />
            Skill Dashboard
          </div>
          <nav aria-label="화면">
            {TABS.map(([key, label, Icon]) => (
              <button
                key={key}
                className="nav-item"
                aria-current={tab === key ? "page" : undefined}
                onClick={() => setTab(key)}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </button>
            ))}
          </nav>
          <div className="sidebar-spacer" />
          <button disabled={busy} onClick={refresh}>
            <RefreshCw size={16} aria-hidden="true" />
            {busy ? "수집 중…" : "새로 고침"}
          </button>
          <button onClick={theme.next} aria-label={`화면 테마: ${THEME_LABEL[theme.choice]} (눌러서 바꾸기)`}>
            <ThemeIcon size={16} aria-hidden="true" />
            {THEME_LABEL[theme.choice]}
          </button>
        </aside>
        <main className="content">
          {error && <p className="error" role="alert">{error}</p>}
          {tab === "skills" && <SkillList status={status} version={version} onChanged={changed} />}
          {tab === "overlaps" && <Overlaps status={status} version={version} onChanged={changed} />}
          {tab === "archive" && <ArchivePage version={version} onChanged={changed} />}
          {tab === "status" && <StatusPage status={status} busy={busy} onRefresh={refresh} />}
        </main>
      </div>
    </ToastProvider>
  );
}
