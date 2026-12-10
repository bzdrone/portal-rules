import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { emitWorkspace } from "../src/emit.js";
import { emitStrings } from "../src/strings.js";
import { parseWorkspace } from "../src/workspace.js";

const sdk = process.env.PORTAL_SDK ?? "C:/PortalSDK";

// A small hand-written workspace: one Ongoing Player rule, and the given variable declarations.
function workspace(ruleName: string, variables: object[]) {
  const rule = { type: "ruleBlock", id: "r", fields: { NAME: ruleName, EVENTTYPE: "Ongoing", OBJECTTYPE: "Player" } };
  const mod = { type: "modBlock", id: "m", inputs: { RULES: { block: rule } } };
  return parseWorkspace(JSON.stringify({ mod: { blocks: { languageVersion: 0, blocks: [mod] }, variables } }));
}

// Rules that each set a global variable to the given texts in turn, as a script building a list of letters does.
function lettersWorkspace(...rules: string[][]) {
  let n = 0;
  const statements = (texts: string[]): object | undefined =>
    texts.reduceRight<object | undefined>((next, text) => ({
      type: "SetVariable",
      id: `s${n++}`,
      inputs: {
        "VALUE-0": { block: { type: "variableReferenceBlock", id: `v${n++}`, extraState: { isObjectVar: false }, fields: { VAR: { id: "letter" } } } },
        "VALUE-1": { block: { type: "Text", id: `t${n++}`, fields: { TEXT: text } } },
      },
      ...(next ? { next: { block: next } } : {}),
    }), undefined);
  const ruleBlocks = rules.map((texts, i) => ({
    type: "ruleBlock",
    id: `r${i}`,
    fields: { NAME: `Rule ${i}`, EVENTTYPE: "OnGameModeStarted", OBJECTTYPE: "Global" },
    inputs: { ACTIONS: { block: statements(texts) } },
  }));
  const chained = ruleBlocks.reduceRight<object | undefined>((next, r) => ({ ...r, ...(next ? { next: { block: next } } : {}) }), undefined);
  const mod = { type: "modBlock", id: "m", inputs: { RULES: { block: chained } } };
  const variables = [{ name: "Letter", id: "letter", type: "Global" }];
  return parseWorkspace(JSON.stringify({ mod: { blocks: { languageVersion: 0, blocks: [mod] }, variables } }));
}

const texts = (ts: string) => [...ts.matchAll(/mod\.SetVariable\(LetterGlobalVar,"([^"]*)"\)/g)].map((m) => m[1]);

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

  describe("a letter masked by the editor's profanity filter", () => {
    it("restores a # in a run of single letters with F missing, in the script and the strings file", () => {
      const ws = lettersWorkspace(["A", "B", "C", "D", "E", "#", "G", "H", "I"]);
      const { ts, strings, notes, diagnostics } = emitWorkspace(ws);
      expect(texts(ts)).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "I"]);
      expect(Object.values(strings)).toContain("F");
      expect(Object.values(strings)).not.toContain("#");
      expect(notes).toEqual([expect.stringMatching(/^Restored text "#" to "F" in rule "Rule 0"/)]);
      expect(diagnostics).toEqual([]);
    });

    it("keeps the # with keepHash, and still lists it", () => {
      const ws = lettersWorkspace(["E", "#", "G"]);
      const { ts, strings, notes } = emitWorkspace(ws, { keepHash: true });
      expect(texts(ts)).toEqual(["E", "#", "G"]);
      expect(Object.values(strings)).toContain("#");
      expect(notes).toEqual([expect.stringMatching(/^Kept text "#" in rule "Rule 0"/)]);
    });

    it("leaves a # alone without E and G, with an F present, in longer text, or with the letters in another rule", () => {
      const cases = [
        [["#"]], // no letters around it
        [["A", "B", "#"]], // a run, but not one that skips F
        [["E", "F", "G", "#"]], // F is there, so # is meant
        [["E", "#1", "G", "Item #"]], // # inside longer text
        [["E", "G"], ["#"]], // the letters are in a different rule
      ];
      for (const rules of cases) {
        const { ts, strings, notes } = emitWorkspace(lettersWorkspace(...rules));
        expect(texts(ts)).toEqual(rules.flat());
        expect(Object.values(strings)).toEqual(expect.arrayContaining(rules.flat().filter((t) => t.includes("#"))));
        expect(notes).toEqual([]);
      }
    });

    it("keeps the text as saved when the strings file is built on its own", () => {
      const ws = lettersWorkspace(["E", "#", "G"]);
      expect(emitStrings(ws)).toEqual(Object.fromEntries(["E", "#", "G"].map((t, i) => [`s${i}`, t])));
    });
  });
});
