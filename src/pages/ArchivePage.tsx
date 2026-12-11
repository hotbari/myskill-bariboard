import { useEffect, useState } from "react";
import { Archive, Undo2 } from "lucide-react";
import { api, day, type ArchiveEntry } from "../api";
import { useToast } from "../ui/Toast";

interface Props {
  version: number;
  onChanged: () => void;
}

export default function ArchivePage({ version, onChanged }: Props) {
  const toast = useToast();
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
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

  return (
    <section>
      <div className="page-head">
        <h2>보관함</h2>
        {entries && <span className="note">보관한 스킬 {entries.length}개</span>}
      </div>
      <p className="note">보관한 스킬은 Claude Code 목록에서 빠지고, 복원하면 원래 위치로 돌아갑니다. 같은 이름의 폴더가 이미 있으면 복원하지 않습니다.</p>
      {error && <p className="error">{error}</p>}
      {entries && entries.length === 0 && (
        <div className="empty">
          <Archive size={28} aria-hidden="true" />
          <strong>보관한 스킬이 없습니다</strong>
          <span>스킬 목록이나 겹침 묶음에서 쓰지 않는 스킬을 보관할 수 있습니다.</span>
        </div>
      )}
      {entries && entries.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>이름</th>
                <th>원래 위치</th>
                <th>보관일</th>
                <th>
                  <span className="sr-only">복원</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.invokeName}</strong>
                  </td>
                  <td>
                    <code>{a.originalPath}</code>
                  </td>
                  <td>{day(a.archivedAt)}</td>
                  <td>
                    <button onClick={() => restore(a)}>
                      <Undo2 size={14} aria-hidden="true" />
                      복원
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
