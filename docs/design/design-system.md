# Skill Dashboard 디자인 시스템 (v1 UI 개선)

확정일 2026-12-11. 구현 기준 문서이며 값은 `src/styles/tokens.css`와 같아야 한다.

## 방향

- 패턴: 앱 셸(좌측 사이드바 + 필터 가능한 데이터 표 + 상세 패널). 마케팅형 화면이 아니라 훑어보기 속도·키보드 조작·정보 밀도를 우선한다. (ui-ux-pro-max `--design-system` 결과, 다이얼 variance 3 / motion 3 / density 7)
- 스타일: Minimalism & Swiss Style. 라이트·다크 모두 지원하는 스타일이다.
- 레퍼런스(Inspora, 원칙만 취함): ① Dense AI agent dashboard — 패널 분할과 요약 카드 밀도 ② Live preview naming — 흰 배경 최소 스타일과 아이콘+라벨 사이드바 ③ Hold-to-delete — 확인 창에서 영향 범위를 한 줄로 표시. 화면을 복제하지 않는다.
- 테마: 시스템 설정을 따르고(`prefers-color-scheme`) 수동 전환을 제공한다(`data-theme="light|dark"`).

## 색 (대비비는 이번에 직접 계산함)

| 토큰 | 라이트 | 다크 | 용도 |
|---|---|---|---|
| `--bg` | #F8FAFC | #0F172A | 앱 배경 |
| `--surface` | #FFFFFF | #1B2336 | 카드·표·패널 |
| `--surface-2` | #F1F5F9 | #272F42 | 머리글·호버·구분 영역 |
| `--border` | #CBD5E1 | #475569 | 장식용 구분선(대비 요구 없음) |
| `--border-control` | #64748B | #7C8BA1 | 입력·버튼 테두리(3:1 이상) |
| `--text` | #0F172A | #F8FAFC | 본문 |
| `--text-muted` | #475569 | #94A3B8 | 보조 글 |
| `--accent` | #15803D | #22C55E | 주요 동작·선택 |
| `--on-accent` | #FFFFFF | #0F172A | accent 위 글자 |
| `--danger` | #B91C1C | #F87171 | 오류·되돌릴 수 없는 동작 |
| `--warn` | #92400E | #FBBF24 | 주의 |
| `--info` | #1D4ED8 | #60A5FA | 안내 |

측정한 대비비(글자 4.5:1 이상 필요): 라이트 — text/surface 17.85, muted/surface 7.58, accent/surface 5.02, on-accent/accent 5.02, danger 6.47, warn 7.09, info 6.70. 다크 — text/surface 14.98, muted/surface2 5.21(가장 낮음), accent/surface 6.88, on-accent/accent 7.83, danger 5.66, warn 9.39, info 6.16. `--border-control`: 라이트 4.76, 다크 4.52(7C8BA1, surface 위). 장식용 `--border`(1.48/2.07)는 글자·컨트롤 경계에 쓰지 않는다.
다크 accent(#22C55E)는 `ui-ux-pro-max`가 제시한 값이고, 라이트 accent는 같은 계열에서 글자 대비를 맞춰 어둡게 조정했다.

## 글꼴

- 본문: Pretendard Variable 1.3.9(OFL-1.1, 한글 포함, 굵기 45~920 가변, 글리프 범위별 파일을 필요한 만큼만 불러옴). 사용자가 2026-12-11 선택. 경로·ID 등 고정폭: JetBrains Mono. 한글 글리프가 없는 고정폭 글꼴이므로 경로 안의 한글은 본문 글꼴로 대체된다.
- 앱에 번들한다(CDN 금지: 오프라인 동작, 나중에 CSP 적용). 도구가 제시한 Google Fonts `@import`는 쓰지 않는다.
- 크기: 본문 14px(데스크톱 밀도), 표 13px, 보조 12px, 제목 16/20px. 줄 높이 1.5. 숫자 열은 `font-variant-numeric: tabular-nums`.
- 글꼴 라이선스·실제 번들 크기는 설치 후 확인해 이 문서에 기록한다(미확인).

## 간격·반경·그림자·모션

- 간격(밀도 7): 4 / 8 / 12 / 16 / 24 / 32px.
- 반경: 컨트롤 6px, 카드·패널 10px, 뱃지 999px.
- 그림자: 카드는 1px 테두리 위주, 떠 있는 요소(토스트·대화상자)만 그림자. 블러 효과 없음.
- 모션: 호버·포커스 120ms, 패널 열기·닫기 200ms, 토스트 입출 200ms/150ms(나갈 때가 더 빠름), easing `cubic-bezier(.2,0,0,1)`. `prefers-reduced-motion: reduce`이면 전환을 없앤다. 폭·높이는 애니메이션하지 않고 opacity·transform만 쓴다.

## 아이콘

- SVG 아이콘 세트 하나(Lucide 후보, 설치 시 라이선스 ISC 확인). 이모지 사용 금지, 아이콘만 있는 버튼은 접근 가능한 이름 필수.

## 구현 시 지킬 규칙 (ui-ux-pro-max 사전 점검표)

- 모든 클릭 요소 `cursor: pointer`, 호버 전환 120~200ms, 키보드 포커스 표시 항상 보이게, 클릭 영역은 데스크톱 기준 최소 32px 높이.
- 색만으로 의미를 전달하지 않는다(상태에는 아이콘·글자를 함께).
- 한 번의 동작이 3초 넘게 걸리면 진행 표시, 파괴적이지 않아도 결과는 토스트로 알린다.
