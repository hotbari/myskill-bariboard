import { expect, test } from "vitest";
import tauriConfRaw from "../src-tauri/tauri.conf.json?raw";
import cargoToml from "../src-tauri/Cargo.toml?raw";

const conf = JSON.parse(tauriConfRaw);

test("publisher and copyright name the author", () => {
  expect(conf.bundle.publisher).toBe("bari");
  expect(conf.bundle.copyright).toBe("Copyright (c) 2026 bari");
});

test("Cargo.toml has the real author and description", () => {
  expect(cargoToml).toMatch(/^authors = \["bari"\]\r?$/m);
  expect(cargoToml).toMatch(/^description = "Claude Code 스킬 사용 현황 대시보드"\r?$/m);
});

test("product name and identifier are unchanged and avoid vendor names", () => {
  expect(conf.productName).toBe("Skill Dashboard");
  expect(conf.identifier).toBe("com.skilldashboard.desktop");
  expect(conf.productName).not.toMatch(/claude|anthropic/i);
});
