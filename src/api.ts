import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";

export type Source = "personal" | "synced" | "project" | "plugin";

export interface Location {
  path: string;
  archivable: boolean;
}

export interface SkillRow {
  invokeName: string;
  source: Source;
  description: string;
  hasFrontmatter: boolean;
  locations: Location[];
  callsUser: number;
  callsModel: number;
  lastUsed: string | null;
}

export interface UnknownRow {
  invokeName: string;
  calls: number;
  lastUsed: string | null;
}

export interface SkillReport {
  rows: SkillRow[];
  unknown: UnknownRow[];
}

export interface Status {
  claudeDirFound: boolean;
  claudeDir: string;
  lastIngest: string | null;
  firstRecord: string | null;
  parseErrors: number;
  ingestFailedFiles: number;
  pluginsWarning: boolean;
  extraDirs: string[];
  judgeInstalled: boolean;
  intentInstalled: boolean;
  deepLinkRegistered: boolean;
}

export interface OverlapGroup {
  members: string[];
  maxSimilarity: number;
}

export interface ArchiveEntry {
  id: string;
  invokeName: string;
  originalPath: string;
  archivedAt: string;
  restoredAt: string | null;
}

export type Verdict = "keep" | "archive" | "merge";

export interface JudgeResult {
  requestId: string;
  skills: { name: string; verdict: Verdict; reason: string }[];
  summary: string;
}

export interface Judgement {
  requestId: string;
  skills: string[];
  status: "pending" | "done" | "invalid";
  result: JudgeResult | null;
  requestedAt: string;
  completedAt: string | null;
}

export interface JudgeStart {
  requestId: string;
  command: string;
  opened: boolean;
}

export interface IntentResult {
  requestId: string;
  skill: string;
  summary: string;
  intents: { name: string; share: "high" | "medium" | "low"; description: string }[];
  gaps: { kind: "out_of_scope" | "unused_trigger" | "ambiguous"; note: string }[];
  suggestion: { description: string; triggers: string[] };
}

export interface IntentAnalysis {
  requestId: string;
  skill: string;
  status: "pending" | "done" | "invalid" | "expired";
  result: IntentResult | null;
  readCalls: number;
  totalCalls: number;
  requestedAt: string;
  completedAt: string | null;
}

export interface ArtifactRow {
  invokeName: string;
  path: string;
  fileName: string;
  folder: string;
  writes: number;
  edits: number;
  lastTs: string;
  exists: boolean;
}

export const api = {
  appVersion: () => getVersion(),
  refresh: () => invoke<Status>("refresh"),
  getStatus: () => invoke<Status>("get_status"),
  getReport: (since: string | null) => invoke<SkillReport>("get_report", { since }),
  getOverlaps: () => invoke<OverlapGroup[]>("get_overlaps"),
  archiveSkill: (path: string) => invoke<string>("archive_skill", { path }),
  listArchives: () => invoke<ArchiveEntry[]>("list_archives"),
  restoreArchive: (id: string) => invoke<void>("restore_archive", { id }),
  setExtraDirs: (dirs: string[]) => invoke<void>("set_extra_dirs", { dirs }),
  installJudge: () => invoke<void>("install_judge"),
  requestJudgement: (names: string[]) => invoke<JudgeStart>("request_judgement", { names }),
  pollJudgements: () => invoke<Judgement[]>("poll_judgements"),
  cancelJudgement: (requestId: string) => invoke<void>("cancel_judgement", { requestId }),
  installIntent: () => invoke<void>("install_intent"),
  requestIntentAnalysis: (name: string) => invoke<JudgeStart>("request_intent_analysis", { name }),
  pollIntentAnalyses: () => invoke<IntentAnalysis[]>("poll_intent_analyses"),
  listArtifacts: () => invoke<ArtifactRow[]>("list_artifacts"),
  revealArtifact: (path: string) => invoke<void>("reveal_artifact", { path }),
};

export const SOURCE_LABEL: Record<Source, string> = {
  personal: "개인",
  synced: "계정 동기화",
  project: "프로젝트",
  plugin: "플러그인",
};

export function day(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "-";
}

export const WHY_NOT: Record<Source, string> = {
  personal: "",
  project: "",
  plugin: "플러그인 스킬은 플러그인 단위로만 끌 수 있습니다",
  synced: "계정 동기화 스킬은 계정에서 다시 내려옵니다",
};
