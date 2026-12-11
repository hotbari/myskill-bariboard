import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { IconAlert, IconCircleCheck, IconX } from "./icons";

type Kind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  kind: Kind;
  message: string;
  action?: { label: string; run: () => void | Promise<void> };
}

interface ToastApi {
  show: (message: string, opts?: { kind?: Kind; action?: ToastItem["action"] }) => void;
}

const Ctx = createContext<ToastApi>({ show: () => {} });
export const useToast = () => useContext(Ctx);

const LIFETIME_MS = 8000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback<ToastApi["show"]>((message, opts) => {
    const id = ++seq.current;
    setItems((l) => [...l.slice(-2), { id, kind: opts?.kind ?? "success", message, action: opts?.action }]);
  }, []);

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      <div className="toasts" role="region" aria-label="알림" aria-live="polite">
        {items.map((t) => (
          <ToastView key={t.id} item={t} onClose={() => dismiss(t.id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** 온점 뒤에 공백이 오는 곳에서만 문장을 나눈다(경로나 파일 이름 속 점은 나누지 않는다). */
export function splitSentences(message: string): string[] {
  return message.split(/(?<=\.)\s+/).filter(Boolean);
}

function ToastView({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  // 동작 버튼이 있거나 오류인 알림은 사용자가 닫을 때까지 남긴다(제때 못 읽거나 실행 취소를 놓치지 않도록).
  const sticky = item.kind === "error" || !!item.action;
  useEffect(() => {
    if (sticky) return;
    const timer = setTimeout(onClose, LIFETIME_MS);
    return () => clearTimeout(timer);
  }, [onClose, sticky]);

  const Icon = item.kind === "success" ? IconCircleCheck : IconAlert;
  return (
    <div className={`toast toast-${item.kind}`} role={item.kind === "error" ? "alert" : undefined}>
      <Icon size={18} />
      <span className="toast-msg">
        {splitSentences(item.message).map((line, i) => (
          <span key={i} className="toast-line">
            {line}
          </span>
        ))}
      </span>
      {item.action && (
        <button
          className="btn btn-link"
          onClick={async () => {
            onClose();
            await item.action!.run();
          }}
        >
          {item.action.label}
        </button>
      )}
      <button className="btn btn-icon" aria-label="알림 닫기" onClick={onClose}>
        <IconX size={16} />
      </button>
    </div>
  );
}
