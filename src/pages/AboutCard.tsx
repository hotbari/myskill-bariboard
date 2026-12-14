import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { loadEula, loadNotices } from "../legal";

export const PUBLISHER = "bari";

type Doc = "eula" | "notices";
const TITLE: Record<Doc, string> = { eula: "사용권", notices: "오픈소스 고지" };

interface Props {
  loaders?: Record<Doc, () => Promise<string>>;
}

export default function AboutCard({ loaders = { eula: loadEula, notices: loadNotices } }: Props) {
  const [version, setVersion] = useState<string | null>(null);
  const [open, setOpen] = useState<Doc | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const ticket = useRef(0);

  useEffect(() => {
    let live = true;
    api.appVersion().then(
      (v) => live && setVersion(v),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  function show(doc: Doc) {
    const mine = ++ticket.current;
    setOpen(doc);
    setText(null);
    setFailed(false);
    loaders[doc]().then(
      (t) => {
        if (ticket.current === mine) setText(t);
      },
      () => {
        if (ticket.current === mine) setFailed(true);
      },
    );
  }

  function close() {
    ticket.current++;
    setOpen(null);
  }

  return (
    <div className="card card-wide">
      <h3>앱 정보</h3>
      <dl>
        <dt>버전</dt>
        <dd>{version ?? "-"}</dd>
        <dt>게시자</dt>
        <dd>{PUBLISHER}</dd>
      </dl>
      <div className="card-actions">
        <button onClick={() => show("eula")}>사용권 보기</button>
        <button onClick={() => show("notices")}>오픈소스 고지 보기</button>
      </div>
      {open && (
        <section className="legal" aria-label={TITLE[open]}>
          <div className="legal-head">
            <h4>{TITLE[open]}</h4>
            <button onClick={close}>닫기</button>
          </div>
          {failed ? (
            <p className="error" role="alert">
              문서를 불러오지 못했습니다. 다시 눌러 주세요.
            </p>
          ) : text === null ? (
            <p className="note" role="status">
              불러오는 중…
            </p>
          ) : (
            <pre className="legal-text" tabIndex={0}>
              {text}
            </pre>
          )}
        </section>
      )}
    </div>
  );
}
