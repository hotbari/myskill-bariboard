export const CONTACT_PLACEHOLDER = "(문의처 입력 필요)";
export const WEBVIEW2_PLACEHOLDER = "(Microsoft WebView2 SDK 라이선스 전문 입력 필요)";

// 배포 전에 채워져 있어야 하는 값을 점검한다. 문제 목록(빈 배열이면 통과)을 돌려준다.
export function evaluateRelease({ conf, eula, notices = "" }) {
  const problems = [];
  if (!conf?.bundle?.publisher) problems.push("게시자(bundle.publisher)가 비어 있습니다.");
  if (!conf?.app?.security?.csp) problems.push("CSP(app.security.csp)가 설정되지 않았습니다.");
  if (!conf?.bundle?.licenseFile) problems.push("사용권 파일(bundle.licenseFile)이 설정되지 않았습니다.");
  if (!conf?.bundle?.windows?.nsis?.languages?.length) problems.push("설치 언어(bundle.windows.nsis.languages)가 설정되지 않았습니다.");
  if (eula.includes(CONTACT_PLACEHOLDER)) problems.push("사용권의 문의처가 아직 입력되지 않았습니다.");
  if (notices.includes(WEBVIEW2_PLACEHOLDER)) problems.push("오픈소스 고지에 Microsoft WebView2 SDK 라이선스 전문이 아직 없습니다(scripts/notice-overrides/webview2-com-sys.txt).");
  return problems;
}
