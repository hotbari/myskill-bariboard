import { useEffect, useState, type CSSProperties } from "react";
import { IconUndo, Mascot } from "../ui/icons";
import { api, day, type ArchiveEntry } from "../api";
import Pager from "../ui/Pager";
import { useToast } from "../ui/Toast";

const PAGE_SIZE = 25;
const COLS = { "--cols": "minmax(150px, 1fr) minmax(0, 2fr) 96px 48px" } as CSSProperties;

interface Props {
  version: number;
  onChanged: () => void;
}

export default function ArchivePage({ version, onChanged }: Props) {
  const toast = useToast();
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api.listArchives().then((a) => live && setEntries(a), (e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [version]);

  async function restore(entry: ArchiveEntry) {
    setError("");
    try {
      await api.restoreArchive(entry.id);
      onChanged();
      toast.show(`${entry.invokeName} 복원 완료. 원래 위치로 돌아갔습니다.`);
    } catch (e) {
      toast.show(`복원하지 못했습니다: ${String(e)}`, { kind: "error" });
      setError(String(e));
    }
  }

  const count = entries?.length ?? 0;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;
  const shown = (entries ?? []).slice(first, first + PAGE_SIZE);

  return (
    <section>
      <div className="page-head">
        <h2>보관함</h2>
        {entries && <span className="note">보관한 스킬 {count}개</span>}
      </div>
      <p className="note">보관한 스킬은 Claude Code 목록에서 빠지고, 복원하면 원래 위치로 돌아갑니다. 같은 이름의 폴더가 이미 있으면 복원하지 않습니다.</p>
      {error && <p className="error">{error}</p>}
      {entries && count === 0 && (
        <div className="empty">
          <Mascot mood="sleepy" size={56} />
          <strong>보관한 스킬이 없습니다</strong>
          <span>스킬 목록이나 유사 스킬 그룹에서 쓰지 않는 스킬을 보관할 수 있습니다.</span>
        </div>
      )}
      {entries && count > 0 && (
        <>
          <div className="dtable" style={COLS} role="table" aria-label="보관함" aria-rowcount={count + 1}>
            <div className="dhead" role="row">
              <div role="columnheader">이름</div>
              <div role="columnheader">원래 위치</div>
              <div role="columnheader">보관일</div>
              <div role="columnheader">
                <span className="sr-only">복원</span>
              </div>
            </div>
            <div role="rowgroup">
              {shown.map((a) => (
                <div key={a.id} className="drow static" role="row">
                  <div role="cell" className="c-name">
                    <strong>{a.invokeName}</strong>
                  </div>
                  <div role="cell" title={a.originalPath}>
                    <code>{a.originalPath}</code>
                  </div>
                  <div role="cell" className="nowrap">
                    {day(a.archivedAt)}
                  </div>
                  <div role="cell" className="c-actions">
                    <button className="icon-act" aria-label={`${a.invokeName} 복원`} title="원래 위치로 복원" onClick={() => restore(a)}>
                      <IconUndo size={18} />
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
    </section>
  );
}
