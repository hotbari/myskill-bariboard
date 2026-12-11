import { useState } from "react";
import { api, day, type Status } from "../api";

interface Props {
  status: Status;
  busy: boolean;
  onRefresh: () => void;
}

export default function StatusPage({ status, busy, onRefresh }: Props) {
  const [dirs, setDirs] = useState(status.extraDirs.join("\n"));
  const [error, setError] = useState("");

  async function save() {
    setError("");
    try {
      await api.setExtraDirs(dirs.split("\n"));
      onRefresh();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section>
      {error && <p className="error">{error}</p>}
      <table>
        <tbody>
          <tr>
            <td>Claude Code 데이터 폴더</td>
            <td>
              <code>{status.claudeDir}</code>
            </td>
          </tr>
          <tr>
            <td>기록 시작일</td>
            <td>{day(status.firstRecord)}</td>
          </tr>
          <tr>
            <td>마지막 수집</td>
            <td>{status.lastIngest ? new Date(status.lastIngest).toLocaleString() : "-"}</td>
          </tr>
          <tr>
            <td>해석하지 못한 기록 줄</td>
            <td>{status.parseErrors}건</td>
          </tr>
          <tr>
            <td>Claude Code 딥링크</td>
            <td>{status.deepLinkRegistered ? "등록됨" : "등록 안 됨 (Claude Code를 한 번 실행하면 등록됩니다)"}</td>
          </tr>
          <tr>
            <td>분석용 스킬</td>
            <td>{status.judgeInstalled ? "설치됨" : "설치 안 됨"}</td>
          </tr>
        </tbody>
      </table>
      {status.ingestFailedFiles > 0 && (
        <p className="error">세션 기록 파일 {status.ingestFailedFiles}개를 읽지 못했습니다. 그 파일의 호출 횟수가 빠져 있을 수 있습니다. 다른 프로그램이 파일을 쓰고 있지 않은지 확인하고 새로 고침하세요.</p>
      )}
      {status.pluginsWarning && <p className="error">플러그인 설치 목록 형식을 읽지 못해 플러그인 스킬을 표시하지 않았습니다.</p>}
      <h3>추가로 스캔할 프로젝트 폴더</h3>
      <p className="note">한 줄에 폴더 하나. 세션 기록에 나온 프로젝트는 자동으로 포함됩니다.</p>
      <textarea aria-label="추가로 스캔할 프로젝트 폴더" rows={5} value={dirs} onChange={(e) => setDirs(e.target.value)} />
      <div>
        <button disabled={busy} onClick={save}>저장하고 새로 고침</button>{" "}
        <button disabled={busy} onClick={onRefresh}>
          {busy ? "수집 중…" : "새로 고침"}
        </button>
      </div>
    </section>
  );
}
