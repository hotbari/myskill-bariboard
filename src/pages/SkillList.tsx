import { useEffect, useState } from "react";
import { api, day, SOURCE_LABEL, WHY_NOT, type SkillReport, type Source, type Status } from "../api";

type Period = "30" | "90" | "all";

function sinceFor(period: Period): string | null {
  if (period === "all") return null;
  return new Date(Date.now() - Number(period) * 86_400_000).toISOString();
}

interface Props {
  status: Status;
  version: number;
  onChanged: () => void;
}

export default function SkillList({ status, version, onChanged }: Props) {
  const [period, setPeriod] = useState<Period>("all");
  const [zeroOnly, setZeroOnly] = useState(false);
  const [source, setSource] = useState<Source | "all">("all");
  const [report, setReport] = useState<SkillReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api.getReport(sinceFor(period)).then(
      (r) => {
        if (!live) return;
        setReport(r);
        setError("");
      },
      (e) => live && setError(String(e)),
    );
    return () => {
      live = false;
    };
  }, [period, version]);

  async function archive(path: string) {
    setError("");
    try {
      await api.archiveSkill(path);
      onChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  if (!report) return <p>{error || "불러오는 중…"}</p>;

  const rows = report.rows.filter(
    (r) => (!zeroOnly || r.callsUser + r.callsModel === 0) && (source === "all" || r.source === source),
  );

  return (
    <section>
      <div className="toolbar">
        <label>
          기간{" "}
          <select aria-label="기간" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            <option value="30">최근 30일</option>
            <option value="90">최근 90일</option>
            <option value="all">전체</option>
          </select>
        </label>
        <label>
          출처{" "}
          <select aria-label="출처" value={source} onChange={(e) => setSource(e.target.value as Source | "all")}>
            <option value="all">전체</option>
            <option value="personal">개인</option>
            <option value="project">프로젝트</option>
            <option value="plugin">플러그인</option>
            <option value="synced">계정 동기화</option>
          </select>
        </label>
        <label>
          <input type="checkbox" aria-label="선택한 기간 호출 0회만" checked={zeroOnly} onChange={(e) => setZeroOnly(e.target.checked)} /> 선택한 기간 호출 0회만
        </label>
        <span className="note">{status.firstRecord ? `${day(status.firstRecord)} 이후 기록 기준` : "기록 시작일 없음"} · 스킬 {rows.length}개</span>
      </div>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>이름</th>
            <th>출처</th>
            <th>호출</th>
            <th>사용자 / Claude</th>
            <th>최근 사용</th>
            <th>위치</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.invokeName}|${r.locations[0].path}`}>
              <td>
                <strong>{r.invokeName}</strong>
                {!r.hasFrontmatter && <span className="badge">머리말 없음</span>}
                <div className="desc">{r.description}</div>
              </td>
              <td>{SOURCE_LABEL[r.source]}</td>
              <td>{r.callsUser + r.callsModel}</td>
              <td>
                {r.callsUser} / {r.callsModel}
              </td>
              <td>{day(r.lastUsed)}</td>
              <td>
                {r.locations.map((l) => (
                  <div key={l.path} className="location">
                    <code title={l.path}>{l.path}</code>
                    <button disabled={!l.archivable} title={l.archivable ? "" : WHY_NOT[r.source]} onClick={() => archive(l.path)}>
                      보관
                    </button>
                    {!l.archivable && WHY_NOT[r.source] && <span className="note">{WHY_NOT[r.source]}</span>}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {report.unknown.length > 0 && (
        <>
          <h3>목록에 없는 스킬</h3>
          <p className="note">호출 기록은 있지만 지금은 찾을 수 없는 스킬입니다.</p>
          <table>
            <tbody>
              {report.unknown.map((u) => (
                <tr key={u.invokeName}>
                  <td>{u.invokeName}</td>
                  <td>{u.calls}회</td>
                  <td>{day(u.lastUsed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
