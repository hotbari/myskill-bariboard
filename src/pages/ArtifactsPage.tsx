import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { api, day, type ArtifactRow } from "../api";
import { IconCopy, IconFolder, IconSearch, Mascot } from "../ui/icons";
import Pager from "../ui/Pager";
import { useToast } from "../ui/Toast";

const PAGE_SIZE = 25;
const COLS = { "--cols": "minmax(140px, 1.2fr) minmax(0, 1.6fr) minmax(110px, 0.9fr) 150px 96px 72px 72px" } as CSSProperties;

type Kind = "all" | "write" | "edit";
const KIND_TABS: [Kind, string][] = [
  ["all", "전체"],
  ["write", "Write 있음"],
  ["edit", "Edit만"],
];

const inKind = (r: ArtifactRow, kind: Kind) => kind === "all" || (kind === "write" ? r.writes > 0 : r.writes === 0 && r.edits > 0);

export default function ArtifactsPage({ version }: { version: number }) {
  const toast = useToast();
  const [entries, setEntries] = useState<ArtifactRow[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [skill, setSkill] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let live = true;
    api.listArtifacts().then((a) => live && setEntries(a), (e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [version]);

  const all = entries ?? [];
  const skills = useMemo(() => [...new Set(all.map((r) => r.invokeName))].sort(), [all]);
  const counts = useMemo(() => Object.fromEntries(KIND_TABS.map(([k]) => [k, all.filter((r) => inKind(r, k)).length])) as Record<Kind, number>, [all]);
  const q = query.trim().toLowerCase();
  const shownRows = all.filter((r) => inKind(r, kind) && (!skill || r.invokeName === skill) && (!q || `${r.fileName} ${r.folder}`.toLowerCase().includes(q)));
  const count = shownRows.length;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;
  const shown = shownRows.slice(first, first + PAGE_SIZE);

  async function reveal(r: ArtifactRow) {
    try {
      await api.revealArtifact(r.path);
    } catch (e) {
      toast.show(`위치를 열지 못했습니다: ${String(e)}`, { kind: "error" });
    }
  }

  async function copy(r: ArtifactRow) {
    try {
      await navigator.clipboard.writeText(r.path);
      toast.show("경로를 복사했습니다");
    } catch {
      toast.show("경로를 복사하지 못했습니다", { kind: "error" });
    }
  }

  const reset = (fn: () => void) => () => {
    fn();
    setPage(1);
  };

  return (
    <section>
      <div className="page-head">
        <h2>결과물</h2>
        {entries && <span className="note">파일 {all.length}개</span>}
      </div>
      <p className="note">스킬을 부른 뒤 60분 안에 쓰거나 고친 파일을 추정한 것입니다. 스킬과 무관한 파일이 섞일 수 있습니다.</p>
      <p className="note">Write는 파일을 새로 쓴 것(기존 파일을 덮어쓴 경우 포함)이고, Edit은 기존 파일의 일부를 고친 것입니다.</p>
      {error && <p className="error">{error}</p>}
      {entries && all.length === 0 && (
        <div className="empty">
          <Mascot mood="sleepy" size={56} />
          <strong>아직 모인 결과물이 없습니다</strong>
          <span>스킬을 쓴 뒤 Claude Code가 파일을 쓰거나 고치면 새로 고침 때 여기에 모입니다.</span>
        </div>
      )}
      {entries && all.length > 0 && (
        <>
          <div className="filter-row">
            <div className="tabs" role="group" aria-label="종류">
              {KIND_TABS.map(([key, label]) => (
                <button key={key} className="tab" aria-pressed={kind === key} onClick={reset(() => setKind(key))}>
                  {label} <span className="tab-count">{counts[key]}</span>
                </button>
              ))}
            </div>
            <div className="search">
              <IconSearch size={16} />
              <input
                type="search"
                aria-label="파일 이름·폴더 검색"
                placeholder="파일 이름·폴더 검색"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
          <div className="toolbar">
            <label>
              스킬{" "}
              <select
                aria-label="스킬"
                value={skill}
                onChange={(e) => {
                  setSkill(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">전체 스킬</option>
                {skills.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {count === 0 ? (
            <div className="empty">
              <Mascot mood="oops" size={56} />
              <strong>조건에 맞는 결과물이 없습니다</strong>
              <span>검색어나 필터를 바꿔 보세요.</span>
            </div>
          ) : (
            <>
              <div className="dtable" style={COLS} role="table" aria-label="결과물" aria-rowcount={count + 1}>
                <div className="dhead" role="row">
                  <div role="columnheader">파일</div>
                  <div role="columnheader">폴더</div>
                  <div role="columnheader">스킬</div>
                  <div role="columnheader">종류</div>
                  <div role="columnheader">마지막</div>
                  <div role="columnheader">상태</div>
                  <div role="columnheader">
                    <span className="sr-only">동작</span>
                  </div>
                </div>
                <div role="rowgroup">
                  {shown.map((r) => (
                    <div key={`${r.invokeName}|${r.path}`} className="drow static" role="row">
                      <div role="cell" className="c-name" title={r.path}>
                        <strong>{r.fileName}</strong>
                      </div>
                      <div role="cell" title={r.folder}>
                        <code>{r.folder}</code>
                      </div>
                      <div role="cell">{r.invokeName}</div>
                      <div role="cell">
                        {r.writes > 0 && <span className="kind kind-write">Write {r.writes}</span>}
                        {r.edits > 0 && <span className="kind kind-edit">Edit {r.edits}</span>}
                      </div>
                      <div role="cell" className="nowrap">
                        {day(r.lastTs)}
                      </div>
                      <div role="cell" className={r.exists ? "nowrap" : "nowrap gone"}>
                        {r.exists ? "있음" : "삭제됨"}
                      </div>
                      <div role="cell" className="c-actions">
                        <button className="icon-act" aria-label={`${r.fileName} 위치 보기`} title="탐색기에서 위치 보기" onClick={() => reveal(r)}>
                          <IconFolder size={18} />
                        </button>
                        <button className="icon-act" aria-label={`${r.fileName} 경로 복사`} title="경로 복사" onClick={() => copy(r)}>
                          <IconCopy size={18} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="table-foot">
                <span className="note">
                  표시 {first + 1}–{first + shown.length} / {count}개
                </span>
                <Pager page={current} total={pages} onPage={setPage} />
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
