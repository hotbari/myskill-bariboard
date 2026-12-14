import { useState, type FormEvent } from "react";
import { IconCircleCheck, IconFolderPlus, IconRefresh, IconTrash, IconTriangleAlert } from "../ui/icons";
import { api, day, type Status } from "../api";
import { useToast } from "../ui/Toast";
import AboutCard from "./AboutCard";

interface Props {
  status: Status;
  busy: boolean;
  onRefresh: () => void;
}

function State({ ok, children }: { ok: boolean; children: string }) {
  const Icon = ok ? IconCircleCheck : IconTriangleAlert;
  return (
    <span className={ok ? "state state-ok" : "state state-warn"}>
      <Icon size={16} />
      {children}
    </span>
  );
}

export default function StatusPage({ status, busy, onRefresh }: Props) {
  const toast = useToast();
  const [dirs, setDirs] = useState<string[]>(status.extraDirs);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const dirty = dirs.join("\n") !== status.extraDirs.join("\n");

  function add(e: FormEvent) {
    e.preventDefault();
    const value = draft.trim();
    if (!value) return;
    if (!dirs.includes(value)) setDirs([...dirs, value]);
    setDraft("");
  }

  async function save() {
    setError("");
    try {
      await api.setExtraDirs(dirs);
      onRefresh();
      toast.show("폴더 설정을 저장했습니다. 새로 고치는 중입니다.");
    } catch (e) {
      toast.show(`저장하지 못했습니다: ${String(e)}`, { kind: "error" });
      setError(String(e));
    }
  }

  return (
    <section>
      <div className="page-head">
        <h2>상태·설정</h2>
        <button disabled={busy} onClick={onRefresh}>
          <IconRefresh size={14} />
          {busy ? "수집 중…" : "새로 고침"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="cards">
        <div className="card">
          <h3>수집</h3>
          <dl>
            <dt>Claude Code 데이터 폴더</dt>
            <dd>
              <code>{status.claudeDir}</code>
            </dd>
            <dt>기록 시작일</dt>
            <dd>{day(status.firstRecord)}</dd>
            <dt>마지막 수집</dt>
            <dd>{status.lastIngest ? new Date(status.lastIngest).toLocaleString() : "-"}</dd>
            <dt>해석하지 못한 기록 줄</dt>
            <dd>
              <State ok={status.parseErrors === 0}>{`${status.parseErrors}건`}</State>
            </dd>
          </dl>
          {status.ingestFailedFiles > 0 && (
            <p className="error">
              세션 기록 파일 {status.ingestFailedFiles}개를 읽지 못했습니다. 그 파일의 호출 횟수가 빠져 있을 수 있습니다. 다른 프로그램이 파일을 쓰고 있지 않은지 확인하고 새로 고침하세요.
            </p>
          )}
          {status.pluginsWarning && <p className="error">플러그인 설치 목록 형식을 읽지 못해 플러그인 스킬을 표시하지 않았습니다.</p>}
        </div>
        <div className="card">
          <h3>판단 요청 연결</h3>
          <dl>
            <dt>Claude Code 딥링크</dt>
            <dd>
              <State ok={status.deepLinkRegistered}>
                {status.deepLinkRegistered ? "등록됨" : "등록 안 됨 (Claude Code를 한 번 실행하면 등록됩니다)"}
              </State>
            </dd>
            <dt>겹침 판단용 스킬</dt>
            <dd>
              <State ok={status.judgeInstalled}>{status.judgeInstalled ? "설치됨" : "설치 안 됨"}</State>
            </dd>
            <dt>의도 분석용 스킬</dt>
            <dd>
              <State ok={status.intentInstalled}>{status.intentInstalled ? "설치됨" : "설치 안 됨"}</State>
            </dd>
          </dl>
        </div>
        <AboutCard />
      </div>
      <h3 style={{ marginTop: 24 }}>추가로 스캔할 프로젝트 폴더</h3>
      <p className="note">세션 기록에 나온 프로젝트는 자동으로 포함됩니다. 그 밖의 폴더만 추가하세요.</p>
      <form className="toolbar" onSubmit={add}>
        <input
          type="text"
          aria-label="추가할 폴더 경로"
          placeholder="C:\Users\...\프로젝트"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          style={{ width: 380 }}
        />
        <button type="submit" disabled={!draft.trim()}>
          <IconFolderPlus size={14} />
          추가
        </button>
      </form>
      {dirs.length === 0 ? (
        <p className="note">추가한 폴더가 없습니다.</p>
      ) : (
        <ul className="dirs" aria-label="추가한 폴더">
          {dirs.map((d) => (
            <li key={d}>
              <code>{d}</code>
              <button className="btn-icon" aria-label={`${d} 삭제`} onClick={() => setDirs(dirs.filter((x) => x !== d))}>
                <IconTrash size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="btn-primary" disabled={busy || !dirty} onClick={save}>
        저장하고 새로 고침
      </button>
    </section>
  );
}
