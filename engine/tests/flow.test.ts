import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { createPlaceIndex, PlaceResolver } from "../src/gameplay/places";
import type { ActivityContent } from "../src/gameplay/types";
import { missingLocaleKeys, runActivityFlow } from "../src/qa/flow";

const fixtureDir = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "../../cities/_fixture/content",
);

async function fixtureInput() {
  const activity = JSON.parse(
    await readFile(path.join(fixtureDir, "activities", "act_fixture_delivery_run.json"), "utf8"),
  ) as ActivityContent;
  const locales = {
    en: JSON.parse(await readFile(path.join(fixtureDir, "i18n", "en.json"), "utf8")) as Record<string, string>,
    de: JSON.parse(await readFile(path.join(fixtureDir, "i18n", "de.json"), "utf8")) as Record<string, string>,
  };
  // Explicit-y fixture positions need no terrain; empty index resolves them.
  const places = new PlaceResolver(createPlaceIndex({}));
  return { activity, places, locales };
}

describe("A7.5 headless flow runner", () => {
  it("passes success, timer-fail and wrong-order paths on the fixture activity", async () => {
    const input = await fixtureInput();
    const result = runActivityFlow(input);
    expect(result.skipped).toBeUndefined();
    expect(result.missing_locale_keys).toEqual([]);
    expect(result.cases.map((c) => c.name)).toEqual(["success", "fail", "wrong_order"]);
    for (const c of result.cases) {
      expect(c.failures).toEqual([]);
      expect(c.pass).toBe(true);
    }
    expect(result.pass).toBe(true);
    const success = result.cases.find((c) => c.name === "success")!;
    expect(success.detail.status).toBe("success");
    expect(success.detail.events).toEqual([
      "itemPicked", "itemDropped", "activityEnded",
    ]);
    const fail = result.cases.find((c) => c.name === "fail")!;
    expect(fail.detail.mode).toBe("timer_expiry");
    expect(fail.detail.status).toBe("fail");
  });

  it("detects missing locale objective keys", async () => {
    const input = await fixtureInput();
    delete input.locales.en["act.act_fixture_delivery_run.objective.dropoff"];
    const missing = missingLocaleKeys(input.activity, input.locales);
    expect(missing).toContain("en:act.act_fixture_delivery_run.objective.dropoff");
    const result = runActivityFlow(input);
    expect(result.pass).toBe(false);
    expect(result.failures.join(" ")).toContain("missing locale keys");
  });

  it("fails when an activity has no fail path or an unknown place", async () => {
    const input = await fixtureInput();
    const noFail: ActivityContent = {
      ...input.activity,
      id: "act_no_fail",
      params: {
        vehicle: "on_foot",
        stops: [{
          pickup: { pos: [105, -310], src: "tool:fixture", y: 0 },
          dropoff: { pos: [120, -318], src: "tool:fixture", y: 0 },
          item: "crate",
        }],
      },
    };
    const noFailResult = runActivityFlow({
      ...input, activity: noFail, locales: input.locales,
    });
    const failCase = noFailResult.cases.find((c) => c.name === "fail")!;
    expect(failCase.pass).toBe(false);
    expect(failCase.failures.join(" ")).toContain("no fail condition");

    const badPlace: ActivityContent = {
      ...input.activity,
      id: "act_bad_place",
      start: { poi: "poi_missing" },
    };
    const badResult = runActivityFlow({
      ...input, activity: badPlace, locales: input.locales,
    });
    expect(badResult.pass).toBe(false);
    expect(badResult.cases.every((c) => !c.pass)).toBe(true);
  });

  it("skips archetypes without a module instead of pretending they ran", async () => {
    const input = await fixtureInput();
    const other: ActivityContent = { ...input.activity, id: "act_other", archetype: "checkpoint_race" };
    const result = runActivityFlow({ ...input, activity: other });
    expect(result.skipped).toContain("checkpoint_race");
    expect(result.cases).toEqual([]);
    expect(result.pass).toBe(true);
  });
});
