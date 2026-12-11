import { useCallback, useEffect, useState } from "react";
import { api, type Status } from "./api";
import SkillList from "./pages/SkillList";
import Overlaps from "./pages/Overlaps";
import ArchivePage from "./pages/ArchivePage";
import StatusPage from "./pages/StatusPage";
import "./App.css";

type Tab = "skills" | "overlaps" | "archive" | "status";
const TABS: [Tab, string][] = [
  ["skills", "스킬 목록"],
  ["overlaps", "겹침 묶음"],
  ["archive", "보관함"],
  ["status", "상태·설정"],
];

export default function App() {
  const [tab, setTab] = useState<Tab>("skills");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");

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

  if (error && !status) return <main><p className="error">{error}</p></main>;
  if (!status) return <main><p>세션 기록을 읽는 중입니다. 처음 실행할 때는 시간이 걸릴 수 있습니다…</p></main>;
  if (!status.claudeDirFound) {
    return (
      <main>
        <h2>Claude Code 데이터 폴더를 찾지 못했습니다</h2>
        <p>
          찾은 위치: <code>{status.claudeDir}</code>
        </p>
        <p>Claude Code를 설치하고 한 번 실행한 뒤 다시 열어 주세요.</p>
      </main>
    );
  }

  return (
    <main>
      <nav>
        {TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
        <button disabled={busy} onClick={refresh}>
          {busy ? "수집 중…" : "새로 고침"}
        </button>
      </nav>
      {error && <p className="error">{error}</p>}
      {tab === "skills" && <SkillList status={status} version={version} onChanged={changed} />}
      {tab === "overlaps" && <Overlaps status={status} version={version} onChanged={changed} />}
      {tab === "archive" && <ArchivePage version={version} onChanged={changed} />}
      {tab === "status" && <StatusPage status={status} busy={busy} onRefresh={refresh} />}
    </main>
  );
}
