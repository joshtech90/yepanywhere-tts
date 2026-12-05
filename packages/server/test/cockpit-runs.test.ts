import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readCockpitRuns } from "../src/routes/cockpit-runs.js";

describe("readCockpitRuns", () => {
  const folders: string[] = [];
  afterEach(async () => {
    await Promise.all(folders.map((folder) => rm(folder, { recursive: true })));
    folders.length = 0;
  });

  async function runsFile(content: string): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), "cockpit-runs-"));
    folders.push(folder);
    const file = join(folder, "runs.json");
    await writeFile(file, content);
    return file;
  }

  it("has no runs block without a configured file", async () => {
    expect(await readCockpitRuns(undefined)).toEqual({ configured: false });
  });

  it("keeps valid runs and drops entries the writer got wrong", async () => {
    const file = await runsFile(
      JSON.stringify({
        updatedAt: "2026-12-06T00:10:00Z",
        runs: [
          {
            id: "narrabo",
            title: "  Narrabo\nProduktion ",
            state: "running",
            since: "2026-12-06T00:00:00Z",
            lastSignAt: "not a time",
          },
          { id: "x", title: "Unknown state", state: "exploded" },
          { title: "No id", state: "failed" },
        ],
      }),
    );

    expect(await readCockpitRuns(file)).toEqual({
      configured: true,
      updatedAt: "2026-12-06T00:10:00.000Z",
      runs: [
        {
          id: "narrabo",
          title: "Narrabo Produktion",
          state: "running",
          since: "2026-12-06T00:00:00.000Z",
        },
      ],
    });
  });

  it("reports an unknown state for a missing or half-written file", async () => {
    const file = await runsFile('{"runs": [');
    const unknown = { configured: true, updatedAt: null, runs: [] };
    expect(await readCockpitRuns(file)).toEqual(unknown);
    expect(await readCockpitRuns(`${file}.missing`)).toEqual(unknown);
  });
});
