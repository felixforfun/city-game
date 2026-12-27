import { describe, expect, it } from "vitest";

import { parseParams, resolveSessionSeed } from "../src/core/params";
import {
  DESKTOP,
  TABLET,
  describeProfile,
  resolveProfile,
} from "../src/core/profiles";

describe("parseParams (A2.1)", () => {
  it("parses every card parameter", () => {
    const p = parseParams(
      "?city=lindau&spawn=sp_hafen&mode=on_foot&activity=act_x" +
        "&mission=ms_y&shot=shot_1&bench=1&probe=p1&debug=1" +
        "&profile=tablet&lang=de&time=21:30&weather=rain&seed=7",
    );
    expect(p.city).toBe("lindau");
    expect(p.spawn).toBe("sp_hafen");
    expect(p.mode).toBe("on_foot");
    expect(p.activity).toBe("act_x");
    expect(p.mission).toBe("ms_y");
    expect(p.shot).toBe("shot_1");
    expect(p.bench).toBe(true);
    expect(p.probe).toBe("p1");
    expect(p.debug).toBe(true);
    expect(p.profile).toBe("tablet");
    expect(p.lang).toBe("de");
    expect(p.time).toBe("21:30");
    expect(p.weather).toBe("rain");
    expect(p.seed).toBe(7);
  });

  it("defaults and flag forms", () => {
    const p = parseParams("");
    expect(p.city).toBe("fixture");
    expect(p.bench).toBe(false);
    expect(p.seed).toBeNull();
    const flagged = parseParams("?debug");
    expect(flagged.debug).toBe(true);
    expect(parseParams("?debug=false").debug).toBe(false);
    expect(parseParams("?seed=abc").seed).toBeNull();
  });
});

describe("session seed", () => {
  it("keeps an explicit ?seed= deterministic and varies unseeded sessions", () => {
    expect(resolveSessionSeed(7, () => 0.99)).toBe(7);
    expect(resolveSessionSeed(4294967295, () => 0.5)).toBe(4294967295);
    const a = resolveSessionSeed(null, () => 0.25);
    const b = resolveSessionSeed(null, () => 0.75);
    expect(a).toBe(Math.floor(0.25 * 0x100000000));
    expect(b).not.toBe(a);
    expect(Number.isInteger(a) && a >= 0 && a <= 0xffffffff).toBe(true);
    // Stubbed random values repeated yield the same reproducible session.
    expect(resolveSessionSeed(null, () => 0.25)).toBe(a);
  });
});

describe("profiles (A2.1)", () => {
  it("desktop and tablet match the card table", () => {
    expect(DESKTOP.pixelRatioCap).toBe(1.8);
    expect(DESKTOP.shadowMapSize).toBe(2048);
    expect(DESKTOP.l0Distance).toBe(300);
    expect(DESKTOP.l1Distance).toBe(1000);
    expect(DESKTOP.farPlane).toBe(4000);
    expect(DESKTOP.propDensity).toBe(1.0);
    expect(DESKTOP.antialias).toBe(true);
    expect(DESKTOP.crowdDensity).toBe(1.5);
    expect(DESKTOP.crowdAnimatedMax).toBe(120);

    expect(TABLET.pixelRatioCap).toBe(1.5);
    expect(TABLET.shadowMapSize).toBe(1024);
    expect(TABLET.l0Distance).toBe(220);
    expect(TABLET.l1Distance).toBe(700);
    expect(TABLET.farPlane).toBe(2500);
    expect(TABLET.propDensity).toBe(0.6);
    expect(TABLET.antialias).toBe(false);
    expect(TABLET.crowdDensity).toBe(1.0);
    expect(TABLET.crowdAnimatedMax).toBe(60);
  });

  it("resolves by id and falls back to desktop", () => {
    expect(resolveProfile("tablet").id).toBe("tablet");
    expect(resolveProfile("desktop").id).toBe("desktop");
    expect(resolveProfile("nonsense").id).toBe("desktop");
    expect(resolveProfile("").id).toBe("desktop");
    // "mobile" URL param maps to the lighter tablet profile
    expect(resolveProfile("mobile").id).toBe("tablet");
  });

  it("debug overlay line differs between profiles", () => {
    expect(describeProfile(DESKTOP)).not.toBe(describeProfile(TABLET));
    expect(describeProfile(TABLET)).toContain("profile tablet");
    expect(describeProfile(DESKTOP)).toContain("shadows 2048");
  });
});
