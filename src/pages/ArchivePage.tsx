import { useEffect, useState } from "react";
import { api, day, type ArchiveEntry } from "../api";

interface Props {
  version: number;
  onChanged: () => void;
}

export default function ArchivePage({ version, onChanged }: Props) {
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api.listArchives().then((a) => live && setEntries(a), (e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [version]);

  async function restore(id: string) {
    setError("");
    try {
      await api.restoreArchive(id);
      onChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section>
      {error && <p className="error">{error}</p>}
      {entries.length === 0 && <p>보관한 스킬이 없습니다.</p>}
      <table>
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
                <button onClick={() => restore(a.id)}>복원</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
