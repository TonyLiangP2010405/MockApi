import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const panelHtml = readFileSync(join(process.cwd(), "public", "index.html"), "utf8");
const panelScript = panelHtml.match(/<script>([\s\S]*)<\/script>/)?.[1] ?? "";

describe("developer control panel resilience", () => {
  it("keeps the event data list intact when an events request fails before recovery", () => {
    assert.match(
      panelScript,
      /function showSectionError\(target, message\)[\s\S]*const list = target\.querySelector\("\.data-list"\) \|\| target;[\s\S]*list\.replaceChildren\(error\);/,
    );
    assert.match(panelScript, /showSectionError\(section\(sectionId\),/);
    assert.match(panelScript, /loadSnapshot\("\/api\/events\?limit=20", "events", renderEvents\)/);
    assert.match(panelScript, /const list = section\("events"\)\.querySelector\("\.data-list"\);/);
    assert.doesNotMatch(panelScript, /target\.replaceChildren\(content\)/);
  });

  it("reports partial snapshot refreshes to actions instead of claiming full completion", () => {
    for (const sectionId of ["devices", "routes", "telemetry", "alerts", "events", "operations"]) {
      assert.match(panelScript, new RegExp(`sectionId: "${sectionId}"`));
    }
    assert.match(panelScript, /const refreshResult = await refreshPanel\(\);/);
    assert.match(panelScript, /if \(!refreshResult\.ok\)/);
    assert.match(panelScript, /return \{ ok: failures\.length === 0, failures \};/);
    assert.match(panelScript, /showSectionError\(section\("simulation"\),/);
  });
});
