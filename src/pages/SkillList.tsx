import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Search, SearchX, X } from "lucide-react";
import { api, day, SOURCE_LABEL, WHY_NOT, type SkillReport, type SkillRow, type Source, type Status } from "../api";
import { useToast } from "../ui/Toast";

type Period = "30" | "90" | "all";
type SortKey = "name" | "source" | "calls" | "last";
type SortDir = "asc" | "desc";

function sinceFor(period: Period): string | null {
  if (period === "all") return null;
  return new Date(Date.now() - Number(period) * 86_400_000).toISOString();
}

const total = (r: SkillRow) => r.callsUser + r.callsModel;
const rowKey = (r: SkillRow) => `${r.invokeName}|${r.locations[0].path}`;

function compare(a: SkillRow, b: SkillRow, key: SortKey): number {
  switch (key) {
    case "name":
      return a.invokeName.localeCompare(b.invokeName);
    case "source":
      return SOURCE_LABEL[a.source].localeCompare(SOURCE_LABEL[b.source], "ko");
    case "calls":
      return total(a) - total(b);
    case "last":
      return (a.lastUsed ?? "").localeCompare(b.lastUsed ?? "");
  }
}

interface Props {
  status: Status;
  version: number;
  onChanged: () => void;
}

export default function SkillList({ status, version, onChanged }: Props) {
  const toast = useToast();
  const [period, setPeriod] = useState<Period>("all");
  const [zeroOnly, setZeroOnly] = useState(false);
  const [source, setSource] = useState<Source | "all">("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "calls", dir: "desc" });
  const [selected, setSelected] = useState<string | null>(null);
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

  const rows = useMemo(() => {
    if (!report) return [];
    const q = query.trim().toLowerCase();
    const sign = sort.dir === "asc" ? 1 : -1;
    return report.rows
      .filter(
        (r) =>
          (!zeroOnly || total(r) === 0) &&
          (source === "all" || r.source === source) &&
          (!q || r.invokeName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q)),
      )
      .sort((a, b) => sign * compare(a, b, sort.key) || a.invokeName.localeCompare(b.invokeName));
  }, [report, zeroOnly, source, query, sort]);

  async function archive(row: SkillRow, path: string) {
    setError("");
    try {
      const id = await api.archiveSkill(path);
      onChanged();
      toast.show(`${row.invokeName}을(를) 보관했습니다.`, {
        action: {
          label: "실행 취소",
          run: async () => {
            try {
              await api.restoreArchive(id);
              onChanged();
            } catch (e) {
              toast.show(`되돌리지 못했습니다: ${String(e)}`, { kind: "error" });
            }
          },
        },
      });
    } catch (e) {
      toast.show(`보관하지 못했습니다: ${String(e)}`, { kind: "error" });
      setError(String(e));
    }
  }

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" || key === "source" ? "asc" : "desc" }));
  }

  function SortHead({ k, label, num }: { k: SortKey; label: string; num?: boolean }) {
    const active = sort.key === k;
    const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th className={num ? "num" : undefined} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
        <button className="sort" onClick={() => toggleSort(k)}>
          {label}
          <Icon size={14} aria-hidden="true" />
        </button>
      </th>
    );
  }

  if (!report) {
    return error ? (
      <p className="error">{error}</p>
    ) : (
      <div role="status" aria-label="불러오는 중">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton" style={{ margin: "12px 0", width: `${90 - i * 8}%` }} />
        ))}
      </div>
    );
  }

  const maxCalls = Math.max(1, ...report.rows.map(total));
  const detail = rows.find((r) => rowKey(r) === selected) ?? null;

  return (
    <section>
      <div className="page-head">
        <h2>스킬 목록</h2>
        <span className="note">
          {status.firstRecord ? `${day(status.firstRecord)} 이후 기록 기준` : "기록 시작일 없음"} · 스킬 {rows.length}개
        </span>
      </div>
      <div className="toolbar">
        <div className="search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="이름·설명 검색"
            placeholder="이름·설명 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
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
      </div>
      {error && <p className="error">{error}</p>}
      <div className={detail ? "split has-detail" : "split"}>
        {rows.length === 0 ? (
          <div className="empty">
            <SearchX size={28} aria-hidden="true" />
            <strong>조건에 맞는 스킬이 없습니다</strong>
            <span>검색어나 필터를 바꿔 보세요.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SortHead k="name" label="이름" />
                  <SortHead k="source" label="출처" />
                  <SortHead k="calls" label="호출" num />
                  <th className="num">사용자 / Claude</th>
                  <SortHead k="last" label="최근 사용" />
                  <th>위치</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const key = rowKey(r);
                  return (
                    <tr
                      key={key}
                      className="clickable"
                      tabIndex={0}
                      aria-selected={selected === key}
                      onClick={() => setSelected(selected === key ? null : key)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected(selected === key ? null : key);
                        }
                      }}
                    >
                      <td>
                        <strong>{r.invokeName}</strong>
                        {!r.hasFrontmatter && <span className="badge badge-warn">머리말 없음</span>}
                        <div className="desc clamp">{r.description}</div>
                      </td>
                      <td>{SOURCE_LABEL[r.source]}</td>
                      <td className="num">
                        <div>{total(r)}</div>
                        <div className="bar" aria-hidden="true">
                          <div style={{ width: `${(total(r) / maxCalls) * 100}%` }} />
                        </div>
                      </td>
                      <td className="num">
                        {r.callsUser} / {r.callsModel}
                      </td>
                      <td>{day(r.lastUsed)}</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {r.locations.map((l) => (
                          <div key={l.path} className="location">
                            <code title={l.path}>{l.path}</code>
                            <button disabled={!l.archivable} title={l.archivable ? "" : WHY_NOT[r.source]} onClick={() => archive(r, l.path)}>
                              보관
                            </button>
                            {!l.archivable && WHY_NOT[r.source] && <span className="note">{WHY_NOT[r.source]}</span>}
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {detail && (
          <aside className="detail" aria-label={`${detail.invokeName} 상세`}>
            <div className="detail-head">
              <h3>{detail.invokeName}</h3>
              <button className="btn-icon" aria-label="상세 닫기" onClick={() => setSelected(null)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="note">{SOURCE_LABEL[detail.source]}</p>
            <p>{detail.description || "설명이 없습니다."}</p>
            <dl>
              <dt>호출</dt>
              <dd>
                총 {total(detail)}회 (사용자 {detail.callsUser}회, Claude {detail.callsModel}회)
              </dd>
              <dt>최근 사용</dt>
              <dd>{day(detail.lastUsed)}</dd>
              <dt>위치</dt>
              {detail.locations.map((l) => (
                <dd key={l.path}>
                  <code>{l.path}</code>
                </dd>
              ))}
            </dl>
          </aside>
        )}
      </div>
      {report.unknown.length > 0 && (
        <>
          <h3 style={{ marginTop: 24 }}>목록에 없는 스킬</h3>
          <p className="note">호출 기록은 있지만 지금은 찾을 수 없는 스킬입니다.</p>
          <div className="table-wrap">
            <table>
              <tbody>
                {report.unknown.map((u) => (
                  <tr key={u.invokeName}>
                    <td>{u.invokeName}</td>
                    <td className="num">{u.calls}회</td>
                    <td>{day(u.lastUsed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
