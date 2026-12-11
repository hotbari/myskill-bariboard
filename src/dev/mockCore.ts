// 개발 전용: pnpm dev:mock 일 때만 @tauri-apps/api/core 대신 쓴다. 배포 빌드에는 들어가지 않는다.
const iso = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

const rows = [
  { invokeName: "exec-report", source: "personal", description: "임원·경영진 대상 보고 문서(도입 검토·추진 현황·성과 보고)를 쓰거나 고칠 때 사용한다.", hasFrontmatter: true, locations: [{ path: "C:\\Users\\user\\.claude\\skills\\exec-report", archivable: true }], callsUser: 21, callsModel: 4, lastUsed: iso(2) },
  { invokeName: "gaejosik", source: "personal", description: "문서를 개조식(명사·명사구로 끝나는 짧은 항목)으로 쓰거나 서술형 문서를 개조식으로 바꿀 때 사용한다.", hasFrontmatter: true, locations: [{ path: "C:\\Users\\user\\.claude\\skills\\gaejosik", archivable: true }], callsUser: 9, callsModel: 1, lastUsed: iso(6) },
  { invokeName: "superpowers:brainstorming", source: "plugin", description: "You MUST use this before any creative work - creating features, building components, adding functionality, or modifying behavior.", hasFrontmatter: true, locations: [{ path: "C:\\Users\\user\\.claude\\plugins\\cache\\superpowers\\6.4.1\\skills\\brainstorming", archivable: false }], callsUser: 6, callsModel: 11, lastUsed: iso(1) },
  { invokeName: "report-mail", source: "personal", description: "보고 자료·검토 자료를 임원이나 상사에게 전달하는 메일 본문을 쓸 때 사용한다.", hasFrontmatter: true, locations: [{ path: "C:\\Users\\user\\.claude\\skills\\report-mail", archivable: true }], callsUser: 3, callsModel: 0, lastUsed: iso(30) },
  { invokeName: "tone-rewrite", source: "personal", description: "이미 있는 문서·도식·슬라이드의 글을 확정한 톤으로 바꿀 때 사용한다.", hasFrontmatter: true, locations: [{ path: "C:\\Users\\user\\.claude\\skills\\tone-rewrite", archivable: true }], callsUser: 0, callsModel: 0, lastUsed: null },
  { invokeName: "stack-diagram", source: "synced", description: "Create cloud-architecture-style diagrams of tech stacks, system architectures, infra layouts.", hasFrontmatter: true, locations: [{ path: "C:\\Users\\user\\.claude\\skills\\synced\\stack-diagram", archivable: false }], callsUser: 1, callsModel: 0, lastUsed: iso(44) },
  { invokeName: "legacy-helper", source: "project", description: "", hasFrontmatter: false, locations: [{ path: "C:\\Work\\app\\.claude\\skills\\legacy-helper", archivable: true }], callsUser: 0, callsModel: 0, lastUsed: null },
];
// 쪽 나누기 확인용 가짜 행
for (let i = 1; i <= 58; i++) {
  rows.push({ invokeName: `sample-skill-${String(i).padStart(2, "0")}`, source: i % 3 === 0 ? "plugin" : "project", description: `확인용 가짜 스킬 ${i}번의 설명입니다. 한 줄에 다 들어가지 않을 만큼 길게 써서 말줄임이 어떻게 보이는지 확인합니다.`, hasFrontmatter: true, locations: [{ path: `C:\Work\app\.claude\skills\sample-skill-${i}`, archivable: i % 3 !== 0 }], callsUser: i % 7, callsModel: i % 5, lastUsed: i % 4 ? iso(i) : null });
}
const archives: { id: string; invokeName: string; originalPath: string; archivedAt: string; restoredAt: null }[] = [];
let judged = false;

const status = {
  claudeDirFound: true, claudeDir: "C:\\Users\\user\\.claude", lastIngest: iso(0), firstRecord: iso(70),
  parseErrors: 0, ingestFailedFiles: 0, pluginsWarning: false, extraDirs: ["C:\\Work\\app"], judgeInstalled: true, intentInstalled: true, deepLinkRegistered: true,
};
const wait = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 150));

export async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  switch (cmd) {
    case "refresh":
    case "get_status":
      return wait(status) as Promise<T>;
    case "get_report":
      return wait({ rows, unknown: [{ invokeName: "old-skill", calls: 3, lastUsed: iso(50) }] }) as Promise<T>;
    case "get_overlaps":
      return wait([{ members: ["exec-report", "gaejosik", "report-mail", "tone-rewrite"], maxSimilarity: 0.62 }]) as Promise<T>;
    case "list_archives":
      return wait([...archives]) as Promise<T>;
    case "archive_skill": {
      const path = String(args?.path);
      const id = `a${archives.length + 1}`;
      archives.push({ id, invokeName: path.split("\\").pop() ?? path, originalPath: path, archivedAt: iso(0), restoredAt: null });
      return wait(id) as Promise<T>;
    }
    case "restore_archive": {
      const i = archives.findIndex((a) => a.id === args?.id);
      if (i >= 0) archives.splice(i, 1);
      return wait(undefined) as Promise<T>;
    }
    case "request_judgement":
      judged = true;
      return wait({ requestId: "r1", command: "/skill-dashboard-judge r1", opened: true }) as Promise<T>;
    case "poll_intent_analyses":
      return wait([]) as Promise<T>;
    case "request_intent_analysis":
      return wait({ requestId: "i1", command: "/skill-dashboard-intent i1", opened: true }) as Promise<T>;
    case "install_intent":
      return wait(undefined) as Promise<T>;
    case "poll_judgements":
      return wait(
        judged
          ? [{ requestId: "r1", skills: ["exec-report", "gaejosik", "report-mail", "tone-rewrite"], status: "pending", result: null, requestedAt: iso(0), completedAt: null }]
          : [],
      ) as Promise<T>;
    default:
      return wait(undefined) as Promise<T>;
  }
}
