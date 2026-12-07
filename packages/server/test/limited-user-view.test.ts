import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LIMITED_USER_VIEWS_FILE,
  buildLimitedUserViewArgs,
  loadLimitedUserView,
} from "../src/limited-user-view.js";

const dirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ya-view-"));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("limited user view", () => {
  it("is absent without a file or an entry, and refuses a broken entry", async () => {
    const dataDir = await tempDir();
    expect(loadLimitedUserView(dataDir, "kati")).toBeUndefined();
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({ other: { lesen: [] } }),
    );
    expect(loadLimitedUserView(dataDir, "nobody")).toBeUndefined();
    expect(loadLimitedUserView(dataDir, undefined)).toBeUndefined();
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({ other: { lesen: [] }, kati: { lesen: "~/x" } }),
    );
    // Every entry is checked, so a broken one refuses any lookup.
    expect(() => loadLimitedUserView(dataDir, "other")).toThrow(/lesen/);
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({ kati: { schreiben: ["~"] } }),
    );
    expect(() => loadLimitedUserView(dataDir, "kati")).toThrow(/home/);
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({ kati: { lesen: ["relative/path"] } }),
    );
    expect(() => loadLimitedUserView(dataDir, "kati")).toThrow(/absolute/);
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({ kati: { ports: [2461, 0] } }),
    );
    expect(() => loadLimitedUserView(dataDir, "kati")).toThrow(/ports/);
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({
        kati: { ports: [2461, 2461, 8844], codexVorlage: "~/codex" },
      }),
    );
    const view = loadLimitedUserView(dataDir, "kati");
    expect(view?.ports).toEqual([2461, 8844]);
    expect(view?.codexVorlage).toBe(join(homedir(), "codex"));
  });

  it("binds a view to its projects whoever starts the process", async () => {
    const dataDir = await tempDir();
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({
        kati: { lesen: ["/srv/a"], projekte: ["~/Projects/Katharina"] },
      }),
    );
    const project = join(homedir(), "Projects", "Katharina");
    expect(loadLimitedUserView(dataDir, undefined, project)?.lesen).toEqual([
      "/srv/a",
    ]);
    expect(
      loadLimitedUserView(dataDir, undefined, join(project, "sub")),
    ).toBeDefined();
    expect(
      loadLimitedUserView(dataDir, undefined, `${project}-other`),
    ).toBeUndefined();
    expect(loadLimitedUserView(dataDir, "kati", "/elsewhere")).toBeDefined();
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({ kati: { lessen: [] } }),
    );
    expect(() => loadLimitedUserView(dataDir, "kati")).toThrow(/unknown/);
  });

  it("empties the home, re-adds read before write, and masks last", async () => {
    const root = await tempDir();
    const project = join(root, "Kleinanzeigen");
    const own = join(project, "kati");
    const secret = join(project, "credentials");
    const secretFile = join(project, "token.json");
    await mkdir(own, { recursive: true });
    await mkdir(secret);
    await writeFile(secretFile, "{}");
    const dataDir = await tempDir();
    await writeFile(
      join(dataDir, LIMITED_USER_VIEWS_FILE),
      JSON.stringify({
        kati: {
          lesen: [project, join(root, "missing")],
          schreiben: [own],
          schuetzen: [join(own, ".git"), own],
          verbergen: [secret, secretFile, join(root, "gone")],
          claudeVorlage: "~/Vorlage/",
        },
      }),
    );
    const view = loadLimitedUserView(dataDir, "kati")!;
    expect(view.claudeVorlage).toBe(join(homedir(), "Vorlage"));
    const { hide, mask } = buildLimitedUserViewArgs(view);
    expect(hide.slice(0, 2)).toEqual(["--tmpfs", homedir()]);
    const readAt = hide.indexOf(project);
    const writeAt = hide.indexOf(own);
    expect(hide[readAt - 1]).toBe("--ro-bind");
    expect(hide[writeAt - 1]).toBe("--bind");
    expect(readAt).toBeLessThan(writeAt);
    expect(hide).not.toContain(join(root, "missing"));
    expect(mask).toEqual([
      "--ro-bind",
      own,
      own,
      "--tmpfs",
      secret,
      "--ro-bind",
      "/dev/null",
      secretFile,
    ]);
  });
});
