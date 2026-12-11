import { IconChevronRight } from "./icons";

/** 현재 쪽 주변만 보여 주는 쪽 번호 목록. 건너뛴 구간은 null(말줄임)로 나타낸다. */
export function pageWindow(current: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const keep = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((n) => keep.add(n));
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((n) => keep.add(n));
  const sorted = [...keep].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push(null);
    out.push(n);
  });
  return out;
}

interface Props {
  page: number;
  total: number;
  onPage: (page: number) => void;
}

export default function Pager({ page, total, onPage }: Props) {
  if (total <= 1) return null;
  return (
    <nav className="pager" aria-label="쪽 이동">
      <button className="pager-btn pager-prev" aria-label="이전 쪽" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <IconChevronRight size={14} />
      </button>
      {pageWindow(page, total).map((n, i) =>
        n === null ? (
          <span key={`gap-${i}`} className="pager-gap" aria-hidden="true">
            …
          </span>
        ) : (
          <button key={n} className="pager-btn" aria-label={`${n}쪽`} aria-current={n === page ? "page" : undefined} onClick={() => onPage(n)}>
            {n}
          </button>
        ),
      )}
      <button className="pager-btn" aria-label="다음 쪽" disabled={page >= total} onClick={() => onPage(page + 1)}>
        <IconChevronRight size={14} />
      </button>
    </nav>
  );
}
