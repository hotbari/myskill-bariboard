import { useEffect, useState } from "react";
import { IconCheck, IconX, Mascot } from "../ui/icons";
import { api, WHY_NOT, type Judgement, type OverlapGroup, type SkillReport, type Status, type Verdict } from "../api";
import { useToast } from "../ui/Toast";

const VERDICT_LABEL: Record<Verdict, string> = { keep: "유지", archive: "보관 권고", merge: "통합 권고" };
const STATUS_LABEL: Record<Judgement["status"], string> = { pending: "대기 중", done: "완료", invalid: "형식 오류" };

interface Props {
  status: Status;
  version: number;
  onChanged: () => void;
}

const STEPS = ["요청 보냄", "Claude Code에서 Enter", "결과 확인"];

function Steps({ stage }: { stage: 1 | 2 | 3 }) {
  return (
    <ol className="steps" aria-label="판단 진행 단계">
      {STEPS.map((label, i) => (
        <li key={label} className={i + 1 < stage ? "done" : i + 1 === stage ? "now" : ""} aria-current={i + 1 === stage ? "step" : undefined}>
          <span className="dot">{i + 1 < stage ? <IconCheck size={12} /> : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

export default function Overlaps({ status, version, onChanged }: Props) {
  const toast = useToast();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [groups, setGroups] = useState<OverlapGroup[]>([]);
  const [report, setReport] = useState<SkillReport | null>(null);
  const [judgements, setJudgements] = useState<Judgement[]>([]);
  const [consentFor, setConsentFor] = useState<string[] | null>(null);
  const [manual, setManual] = useState("");
  const [error, setError] = useState("");
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api.getOverlaps().then((g) => live && setGroups(g), (e) => live && setError(String(e)));
    api.getReport(null).then((r) => live && setReport(r), (e) => live && setError(String(e)));
    api.pollJudgements().then((j) => live && setJudgements(j), (e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [version]);

  const waiting = judgements.some((j) => j.status === "pending");
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const timer = setInterval(
      () =>
        api.pollJudgements().then(
          (j) => live && setJudgements(j),
          (e) => live && setError(String(e)),
        ),
      2000,
    );
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [waiting]);

  async function request(names: string[]) {
    setError("");
    setManual("");
    setCopyFailed(false);
    try {
      const start = await api.requestJudgement(names);
      if (!start.opened) setManual(start.command);
      setJudgements(await api.pollJudgements());
    } catch (e) {
      setError(String(e));
    }
  }

  async function copy() {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(manual);
    } catch {
      setCopyFailed(true);
    }
  }

  async function ask(names: string[]) {
    if (status.judgeInstalled) await request(names);
    else setConsentFor(names);
  }

  async function consent() {
    const names = consentFor;
    setConsentFor(null);
    if (!names) return;
    try {
      await api.installJudge();
      onChanged();
      await request(names);
    } catch (e) {
      setError(String(e));
    }
  }

  async function archive(name: string, path: string) {
    setError("");
    try {
      const id = await api.archiveSkill(path);
      onChanged();
      toast.show(`${name} 보관 완료. 보관함에서 복원할 수 있습니다.`, {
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

  async function cancel(requestId: string) {
    setError("");
    try {
      await api.cancelJudgement(requestId);
      setJudgements(await api.pollJudgements());
    } catch (e) {
      setError(String(e));
    }
  }

  const latestFor = (members: string[]) => judgements.find((j) => j.skills.join("|") === members.join("|"));
  const opened = groups.find((g) => g.members.join("|") === openKey) ?? null;
  const rowsOf = (name: string) => report?.rows.filter((r) => r.invokeName === name) ?? [];

  return (
    <section>
      <div className="page-head">
        <h2>겹침 묶음</h2>
        <span className="note">묶음 {groups.length}개</span>
      </div>
      {error && <p className="error">{error}</p>}
      {consentFor && (
        <div className="panel">
          <p>
            판단을 받으려면 분석용 스킬 하나를 <code>{status.claudeDir}\skills\skill-dashboard-judge</code> 에 설치해야 합니다. 이 스킬은 사용자가
            직접 실행할 때만 동작하며, 결과 파일 하나만 씁니다.
          </p>
          <button onClick={consent}>설치하고 계속</button> <button onClick={() => setConsentFor(null)}>취소</button>
        </div>
      )}
      {manual && (
        <div className="panel">
          <p>
            Claude Code를 자동으로 열지 못했습니다. Claude Code를 한 번 실행해 메시지를 보내면 이후부터 자동으로 열립니다. 지금은 아래 폴더에서
            Claude Code를 열고 명령을 직접 입력해 주세요.
          </p>
          <p>
            폴더: <code>%APPDATA%\SkillDashboard\workspace</code>
          </p>
          <input readOnly value={manual} onFocus={(e) => e.target.select()} />{" "}
          <button onClick={copy}>명령 복사</button>
          {copyFailed && <p className="error">복사하지 못했습니다. 위 명령을 직접 선택해 복사하세요.</p>}
        </div>
      )}
      {groups.length === 0 && (
        <div className="empty">
          <Mascot mood="sleepy" size={56} />
          <strong>설명이 겹치는 스킬 묶음이 없습니다</strong>
          <span>스킬 설명이 비슷한 것끼리 묶어서 여기에 보여 줍니다.</span>
        </div>
      )}
      {!opened && groups.length > 0 && (
        <div className="tiles">
          {groups.map((g) => {
            const j = latestFor(g.members);
            const key = g.members.join("|");
            return (
              <button key={key} className="tile" onClick={() => setOpenKey(key)}>
                <span className="tile-head">
                  <strong>유사도 {Math.round(g.maxSimilarity * 100)}%</strong>
                  {j && <span className="badge">{STATUS_LABEL[j.status]}</span>}
                </span>
                <span className="tile-tags">
                  {g.members.slice(0, 4).map((m) => (
                    <span key={m} className="tag">
                      {m}
                    </span>
                  ))}
                  {g.members.length > 4 && <span className="tag">+{g.members.length - 4}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {opened && (() => {
        const g = opened;
        const j = latestFor(g.members);
        return (
          <>
            <div className="crumbs">
              <button className="crumb" onClick={() => setOpenKey(null)}>
                겹침 묶음
              </button>
              <span aria-hidden="true">/</span>
              <span aria-current="page">
                {g.members[0]}
                {g.members.length > 1 ? ` 외 ${g.members.length - 1}개` : ""}
              </span>
              <button className="btn-icon" aria-label="목록으로 돌아가기" onClick={() => setOpenKey(null)}>
                <IconX size={16} />
              </button>
            </div>
            <article className="group">
              <header>
                <strong>유사도 {Math.round(g.maxSimilarity * 100)}%</strong>
                <button disabled={j?.status === "pending"} onClick={() => ask(g.members)}>
                  Claude Code로 판단 요청
                </button>
                {j && <span className="badge">{STATUS_LABEL[j.status]}</span>}
                {j?.status === "pending" && <button onClick={() => cancel(j.requestId)}>요청 취소</button>}
              </header>
              {j && <Steps stage={j.status === "pending" ? 2 : 3} />}
              {j?.status === "pending" && <p className="note">열린 Claude Code 창에서 Enter를 누르면 판단이 시작됩니다.</p>}
              {j?.status === "invalid" && (
                <p className="error">
                  결과 형식이 맞지 않습니다: <code>%APPDATA%\SkillDashboard\workspace\results\{j.requestId}.json</code>
                </p>
              )}
              {j?.result && <p>{j.result.summary}</p>}
              <div className="members">
                {g.members.map((name) => {
                  const verdict = j?.result?.skills.find((s) => s.name === name);
                  return (
                    <div key={name} className="member">
                      <strong>{name}</strong>
                      {rowsOf(name).map((r) => (
                        <div key={r.locations[0].path}>
                          <div className="desc">{r.description}</div>
                          <div className="note">호출 {r.callsUser + r.callsModel}회</div>
                          {r.locations.map((l) => (
                            <div key={l.path} className="location">
                              <code title={l.path}>{l.path}</code>
                              <button disabled={!l.archivable} onClick={() => archive(name, l.path)}>
                                보관
                              </button>
                              {!l.archivable && WHY_NOT[r.source] && <span className="note">{WHY_NOT[r.source]}</span>}
                            </div>
                          ))}
                        </div>
                      ))}
                      {verdict && (
                        <p>
                          <span className="badge">{VERDICT_LABEL[verdict.verdict]}</span> {verdict.reason}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          </>
        );
      })()}
    </section>
  );
}
