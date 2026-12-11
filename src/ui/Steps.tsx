import { IconCheck } from "./icons";

const STEPS = ["요청 보냄", "Claude Code에서 Enter", "결과 확인"];

export default function Steps({ stage }: { stage: 1 | 2 | 3 }) {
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
