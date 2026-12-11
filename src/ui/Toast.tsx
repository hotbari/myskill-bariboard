import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";

type Kind = "success" | "error";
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
      <div className="toasts" role="region" aria-label="알림">
        {items.map((t) => (
          <ToastView key={t.id} item={t} onClose={() => dismiss(t.id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ToastView({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, LIFETIME_MS);
    return () => clearTimeout(timer);
  }, [onClose]);

  const Icon = item.kind === "error" ? CircleAlert : CircleCheck;
  return (
    <div className={`toast toast-${item.kind}`} role={item.kind === "error" ? "alert" : "status"}>
      <Icon size={18} aria-hidden="true" />
      <span className="toast-msg">{item.message}</span>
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
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
