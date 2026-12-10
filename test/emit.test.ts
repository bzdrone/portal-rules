import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { emitWorkspace } from "../src/emit.js";
import { parseWorkspace } from "../src/workspace.js";

const sdk = process.env.PORTAL_SDK ?? "C:/PortalSDK";

// A small hand-written workspace: one Ongoing Player rule, and the given variable declarations.
function workspace(ruleName: string, variables: object[]) {
  const rule = { type: "ruleBlock", id: "r", fields: { NAME: ruleName, EVENTTYPE: "Ongoing", OBJECTTYPE: "Player" } };
  const mod = { type: "modBlock", id: "m", inputs: { RULES: { block: rule } } };
  return parseWorkspace(JSON.stringify({ mod: { blocks: { languageVersion: 0, blocks: [mod] }, variables } }));
}


describe.skipIf(!existsSync(join(sdk, "code/types/mod/index.d.ts")))("emit edge cases from editor exports", () => {
  it("turns characters not allowed in an identifier in a rule name into _", () => {
    const { ts } = emitWorkspace(workspace("5 Player Tick: Detect (Loadout)-Check", []));
    const names = [...ts.matchAll(/function (\S+)\(/g)].map((m) => m[1]);
    expect(names).toContain("OngoingPlayer_5_Player_Tick__Detect__Loadout__Check");
    for (const name of names) expect(name).toMatch(/^[A-Za-z_$][\w$]*$/);
  });

  it("skips a variable declaration that has no type", () => {
    // The editor can leave behind an untyped Blockly variable, here named " ", that no block uses.
    const { ts, diagnostics } = emitWorkspace(
      workspace("Tick", [
        { name: " ", id: "untyped" },
        { name: "Score", id: "score", type: "Global" },
      ]),
    );
    expect(ts).toContain("const ScoreGlobalVar = mod.GlobalVariable(0)");
    expect(diagnostics).toEqual([]);
  });
});
