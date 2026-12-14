// 사용권과 오픈소스 고지는 크기가 클 수 있어 패널을 열 때 불러온다(별도 묶음으로 나뉜다).
export const loadEula = () => import("../docs/legal/EULA.ko.txt?raw").then((m) => m.default);
export const loadNotices = () => import("../src-tauri/resources/THIRD_PARTY_NOTICES.txt?raw").then((m) => m.default);
