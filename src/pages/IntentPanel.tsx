import { useEffect, useState } from "react";
import { api, type IntentAnalysis, type Status } from "../api";
import Steps from "../ui/Steps";

const SHARE_LABEL = { high: "많음", medium: "보통", low: "적음" } as const;
const GAP_LABEL = { out_of_scope: "설명 밖에서 쓰임", unused_trigger: "설명엔 있으나 안 쓰임", ambiguous: "설명이 모호함" } as const;
const STATUS_LABEL: Record<IntentAnalysis["status"], string> = { pending: "대기 중", done: "완료", invalid: "형식 오류", expired: "시간이 지나 취소됨" };

interface Props {
  skill: string;
  status: Status;
  onChanged: () => void;
}

export default function IntentPanel({ skill, status, onChanged }: Props) {
  const [items, setItems] = useState<IntentAnalysis[]>([]);
  const [consent, setConsent] = useState(false);
  const [manual, setManual] = useState("");
  const [commandCopyFailed, setCommandCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [draftCopyFailed, setDraftCopyFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const latest = items.find((a) => a.skill === skill);
  const pending = latest?.status === "pending";

  useEffect(() => {
    let live = true;
    api.pollIntentAnalyses().then((a) => live && setItems(a), (e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [skill]);

  useEffect(() => {
    if (!pending) return;
    let live = true;
    const timer = setInterval(
      () =>
        api.pollIntentAnalyses().then(
          (a) => live && setItems(a),
          (e) => live && setError(String(e)),
        ),
      2000,
    );
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [pending]);

  async function request() {
    setBusy(true);
    setError("");
    setManual("");
    setCommandCopyFailed(false);
    try {
      const start = await api.requestIntentAnalysis(skill);
      if (!start.opened) setManual(start.command);
      setItems(await api.pollIntentAnalyses());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function ask() {
    if (status.intentInstalled) await request();
    else setConsent(true);
  }

  async function accept() {
    setConsent(false);
    setBusy(true);
    try {
      await api.installIntent();
      onChanged();
      await request();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(requestId: string) {
    setError("");
    try {
      await api.cancelJudgement(requestId);
      setItems(await api.pollIntentAnalyses());
    } catch (e) {
      setError(String(e));
    }
  }

  async function copyCommand() {
    setCommandCopyFailed(false);
    try {
      await navigator.clipboard.writeText(manual);
    } catch {
      setCommandCopyFailed(true);
    }
  }

  async function copyDraft(text: string) {
    setCopied(false);
    setDraftCopyFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setDraftCopyFailed(true);
    }
  }

  const result = latest?.status === "done" ? latest.result : null;

  return (
    <section className="intent" aria-label="의도·개선 분석">
      <h4 className="intent-title">의도·개선 분석</h4>
      <p className="note">사용자의 Claude Code가 이 스킬을 부를 때 한 말과 설명문을 비교해 설명문 개선안을 냅니다. 앱은 SKILL.md를 고치지 않습니다.</p>
      <div className="intent-actions">
        <button disabled={pending || busy} onClick={ask}>
          Claude Code로 분석 요청
        </button>
        {latest && (
          <span className="badge" role="status">
            {STATUS_LABEL[latest.status]}
          </span>
        )}
        {pending && latest && <button onClick={() => cancel(latest.requestId)}>요청 취소</button>}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {consent && (
        <div className="panel">
          <p>
            분석을 받으려면 분석용 스킬 하나를 <code>{status.claudeDir}\skills\skill-dashboard-intent</code> 에 설치해야 합니다. 이 스킬은 사용자가 직접 실행할 때만 동작하며, 결과 파일 하나만 씁니다.
          </p>
          <button disabled={busy} onClick={accept}>설치하고 계속</button> <button onClick={() => setConsent(false)}>취소</button>
        </div>
      )}
      {manual && (
        <div className="panel">
          <p>Claude Code를 자동으로 열지 못했습니다. 아래 폴더에서 Claude Code를 열고 명령을 직접 입력해 주세요.</p>
          <p>
            폴더: <code>%APPDATA%\SkillDashboard\workspace</code>
          </p>
          <input readOnly aria-label="분석 요청 명령" value={manual} onFocus={(e) => e.target.select()} /> <button onClick={copyCommand}>명령 복사</button>
          {commandCopyFailed && (
            <p className="error" role="alert">
              명령을 복사하지 못했습니다. 위 명령을 직접 선택해 복사하세요.
            </p>
          )}
        </div>
      )}
      {latest && latest.status !== "expired" && <Steps stage={pending ? 2 : 3} />}
      {pending && <p className="note">열린 Claude Code 창에서 Enter를 누르면 분석이 시작됩니다.</p>}
      {latest?.status === "invalid" && (
        <p className="error" role="alert">
          결과 형식이 맞지 않습니다: <code>%APPDATA%\SkillDashboard\workspace\results\{latest.requestId}.json</code>
        </p>
      )}
      {latest?.status === "expired" && <p className="note">24시간 안에 결과가 오지 않아 요청을 취소했습니다. 다시 요청해 주세요.</p>}
      {result && latest && (
        <div className="intent-result">
          <p className="note">
            발화를 읽을 수 있었던 호출 {latest.readCalls}/{latest.totalCalls}
            {latest.readCalls === 0 && " · 대화 기록이 남아 있지 않아 설명문 중심으로 분석했습니다."}
          </p>
          <p>{result.summary}</p>
          {result.intents.length > 0 && (
            <>
              <h5>의도</h5>
              <ul className="intent-list">
                {result.intents.map((i, idx) => (
                  <li key={`${idx}-${i.name}`}>
                    <strong>{i.name}</strong> <span className="badge">{SHARE_LABEL[i.share]}</span>
                    <div className="note">{i.description}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.gaps.length > 0 && (
            <>
              <h5>설명문과 쓰임의 어긋남</h5>
              <ul className="intent-list">
                {result.gaps.map((g, idx) => (
                  <li key={idx}>
                    <span className="badge badge-warn">{GAP_LABEL[g.kind]}</span>
                    <div>{g.note}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h5>고친 설명문 초안</h5>
          <p className="suggestion">{result.suggestion.description}</p>
          <button onClick={() => copyDraft(result.suggestion.description)}>설명문 복사</button>
          {copied && (
            <span className="note" role="status">
              {" "}
              복사했습니다.
            </span>
          )}
          {draftCopyFailed && (
            <p className="error" role="alert">
              초안을 복사하지 못했습니다. 위 글을 직접 선택해 복사하세요.
            </p>
          )}
          {result.suggestion.triggers.length > 0 && (
            <>
              <h5>발동 조건 문구 제안</h5>
              <div className="tile-tags">
                {result.suggestion.triggers.map((t, idx) => (
                  <span key={`${idx}-${t}`} className="tag">
                    {t}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
