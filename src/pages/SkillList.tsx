import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { api, day, SOURCE_LABEL, WHY_NOT, type SkillReport, type SkillRow, type Source, type Status } from "../api";
import Pager from "../ui/Pager";
import IntentPanel from "./IntentPanel";
import { IconArchive, IconArrowDown, IconArrowUp, IconEye, IconSearch, IconUpDown, IconX, Mascot } from "../ui/icons";
import { useToast } from "../ui/Toast";

type Period = "30" | "90" | "all";
type SortKey = "name" | "source" | "calls" | "last";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 25;
const UNKNOWN_COLS = { "--cols": "minmax(150px, 1fr) 96px 110px" } as CSSProperties;
const SOURCE_TABS: [Source | "all", string][] = [
  ["all", "전체"],
  ["personal", SOURCE_LABEL.personal],
  ["project", SOURCE_LABEL.project],
  ["plugin", SOURCE_LABEL.plugin],
  ["synced", SOURCE_LABEL.synced],
];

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
  const [page, setPage] = useState(1);
  const [unknownPage, setUnknownPage] = useState(1);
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

  // 조건이 바뀌면 첫 쪽으로 돌아간다.
  useEffect(() => setPage(1), [period, zeroOnly, source, query, sort]);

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

  const counts = useMemo(() => {
    const c: Record<Source | "all", number> = { all: 0, personal: 0, project: 0, plugin: 0, synced: 0 };
    for (const r of report?.rows ?? []) {
      c.all += 1;
      c[r.source] += 1;
    }
    return c;
  }, [report]);

  async function archive(row: SkillRow, path: string) {
    setError("");
    try {
      const id = await api.archiveSkill(path);
      onChanged();
      toast.show(`${row.invokeName} 보관 완료. 보관함에서 복원할 수 있습니다.`, {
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

  /** 행의 보관 아이콘. 위치가 하나일 때만 바로 보관하고, 여러 곳이면 상세에서 고르게 한다. */
  function archiveFromRow(row: SkillRow) {
    if (row.locations.length > 1) {
      setSelected(rowKey(row));
      toast.show(`${row.invokeName}은 위치가 ${row.locations.length}곳입니다. 오른쪽 상세에서 보관할 위치를 고르세요.`, { kind: "info" });
      return;
    }
    const only = row.locations[0];
    if (!only.archivable) {
      toast.show(WHY_NOT[row.source], { kind: "info" });
      return;
    }
    void archive(row, only.path);
  }

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" || key === "source" ? "asc" : "desc" }));
  }

  function SortHead({ k, label, num, cls }: { k: SortKey; label: string; num?: boolean; cls?: string }) {
    const active = sort.key === k;
    const Icon = !active ? IconUpDown : sort.dir === "asc" ? IconArrowUp : IconArrowDown;
    return (
      <div role="columnheader" className={[num ? "num" : "", cls ?? ""].join(" ").trim() || undefined} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
        <button className="sort" onClick={() => toggleSort(k)}>
          {label}
          <Icon size={14} />
        </button>
      </div>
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
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;
  const pageRows = rows.slice(first, first + PAGE_SIZE);
  const detail = rows.find((r) => rowKey(r) === selected) ?? null;
  const unknownPages = Math.max(1, Math.ceil(report.unknown.length / PAGE_SIZE));
  const unknownCurrent = Math.min(unknownPage, unknownPages);
  const unknownFirst = (unknownCurrent - 1) * PAGE_SIZE;
  const unknownShown = report.unknown.slice(unknownFirst, unknownFirst + PAGE_SIZE);

  return (
    <section>
      <div className="page-head">
        <h2>스킬 목록</h2>
        <span className="note">{status.firstRecord ? `${day(status.firstRecord)} 이후 기록 기준` : "기록 시작일 없음"}</span>
      </div>
      <div className="filter-row">
        <div className="tabs" role="group" aria-label="출처">
          {SOURCE_TABS.map(([key, label]) => (
            <button key={key} className="tab" aria-pressed={source === key} onClick={() => setSource(key)}>
              {label} <span className="tab-count">{counts[key]}</span>
            </button>
          ))}
        </div>
        <div className="search">
          <IconSearch size={16} />
          <input type="search" aria-label="이름·설명 검색" placeholder="이름·설명 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>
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
          <input type="checkbox" aria-label="선택한 기간 호출 0회만" checked={zeroOnly} onChange={(e) => setZeroOnly(e.target.checked)} /> 선택한 기간 호출 0회만
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className={detail ? "split has-detail" : "split"}>
        {rows.length === 0 ? (
          <div className="empty">
            <Mascot mood="oops" size={56} />
            <strong>조건에 맞는 스킬이 없습니다</strong>
            <span>검색어나 필터를 바꿔 보세요.</span>
          </div>
        ) : (
          <div className="list-pane">
            <div className={detail ? "dtable no-desc" : "dtable"} role="table" aria-label="스킬 목록" aria-rowcount={rows.length + 1}>
              <div className="dhead" role="row">
                <SortHead k="name" label="이름" />
                <div role="columnheader" className="c-desc">
                  설명
                </div>
                <SortHead k="source" label="출처" cls="c-src" />
                <SortHead k="calls" label="호출" num />
                <div role="columnheader" className="num c-split">
                  사용자 / Claude
                </div>
                <SortHead k="last" label="최근 사용" cls="c-last" />
                <div role="columnheader">
                  <span className="sr-only">동작</span>
                </div>
              </div>
              <div role="rowgroup">
                {pageRows.map((r) => {
                  const key = rowKey(r);
                  const blocked = r.locations.length === 1 && !r.locations[0].archivable;
                  return (
                    <div key={key} className="drow" role="row" data-selected={selected === key} onClick={() => setSelected(selected === key ? null : key)}>
                      <div role="cell" className="c-name">
                        <button
                          className="row-link"
                          aria-pressed={selected === key}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(selected === key ? null : key);
                          }}
                        >
                          {r.invokeName}
                        </button>
                        {!r.hasFrontmatter && <span className="badge badge-warn">머리말 없음</span>}
                      </div>
                      <div role="cell" className="c-desc" title={r.description}>
                        {r.description}
                      </div>
                      <div role="cell" className="nowrap c-src">
                        {SOURCE_LABEL[r.source]}
                      </div>
                      <div role="cell" className="num">
                        <span>{total(r)}</span>
                        <span className="bar" aria-hidden="true">
                          <span style={{ width: `${(total(r) / maxCalls) * 100}%` }} />
                        </span>
                      </div>
                      <div role="cell" className="num c-split">
                        {r.callsUser} / {r.callsModel}
                      </div>
                      <div role="cell" className="nowrap c-last">
                        {day(r.lastUsed)}
                      </div>
                      <div role="cell" className="c-actions">
                        <button
                          className="icon-act"
                          aria-label={`${r.invokeName} 상세 보기`}
                          aria-pressed={selected === key}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(selected === key ? null : key);
                          }}
                        >
                          <IconEye size={18} />
                        </button>
                        <button
                          className="icon-act"
                          aria-label={`${r.invokeName} 보관`}
                          aria-disabled={blocked ? true : undefined}
                          onClick={(e) => {
                            e.stopPropagation();
                            archiveFromRow(r);
                          }}
                        >
                          <IconArchive size={18} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="table-foot">
              <span className="note">
                표시 {first + 1}–{first + pageRows.length} / {rows.length}개
              </span>
              <Pager page={current} total={pages} onPage={setPage} />
            </div>
          </div>
        )}
        {detail && (
          <aside className="detail" aria-label={`${detail.invokeName} 상세`}>
            <div className="detail-head">
              <h3>{detail.invokeName}</h3>
              <button className="btn-icon" aria-label="상세 닫기" onClick={() => setSelected(null)}>
                <IconX size={16} />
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
                <dd key={l.path} className="detail-loc">
                  <code>{l.path}</code>
                  <button
                    aria-label={`${l.path} 보관`}
                    aria-disabled={l.archivable ? undefined : true}
                    onClick={() => (l.archivable ? archive(detail, l.path) : toast.show(WHY_NOT[detail.source], { kind: "info" }))}
                  >
                    보관
                  </button>
                  {!l.archivable && WHY_NOT[detail.source] && <span className="note">{WHY_NOT[detail.source]}</span>}
                </dd>
              ))}
            </dl>
            <IntentPanel key={detail.invokeName} skill={detail.invokeName} status={status} onChanged={onChanged} />
          </aside>
        )}
      </div>
      {report.unknown.length > 0 && (
        <>
          <h3 style={{ marginTop: 24 }}>목록에 없는 스킬</h3>
          <p className="note">호출 기록은 있지만 지금은 찾을 수 없는 스킬입니다.</p>
          <div className="dtable" style={UNKNOWN_COLS} role="table" aria-label="목록에 없는 스킬" aria-rowcount={report.unknown.length + 1}>
            <div className="dhead" role="row">
              <div role="columnheader">이름</div>
              <div role="columnheader" className="num">
                호출
              </div>
              <div role="columnheader">최근 사용</div>
            </div>
            <div role="rowgroup">
              {unknownShown.map((u) => (
                <div key={u.invokeName} className="drow static" role="row">
                  <div role="cell" className="c-name">
                    <strong>{u.invokeName}</strong>
                  </div>
                  <div role="cell" className="num">
                    {u.calls}회
                  </div>
                  <div role="cell" className="nowrap">
                    {day(u.lastUsed)}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="table-foot">
            <span className="note">
              표시 {unknownFirst + 1}–{unknownFirst + unknownShown.length} / {report.unknown.length}개
            </span>
            <Pager page={unknownCurrent} total={unknownPages} onPage={setUnknownPage} />
          </div>
        </>
      )}
    </section>
  );
}
