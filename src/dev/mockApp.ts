// 개발 전용: pnpm dev:mock 일 때만 @tauri-apps/api/app 대신 쓴다. 배포 빌드에는 들어가지 않는다.
export async function getVersion(): Promise<string> {
  return "0.1.0";
}
