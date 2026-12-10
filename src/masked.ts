// Letters the rules editor's profanity filter replaced with "#", and the evidence for each.
import { type Block, orderedInputs, walkBlocks, type Workspace } from "./workspace.js";

/**
 * The letter the filter masks, and the letters either side of it that show a run of single letters. The editor saves a Text
 * block that is exactly "F" as "#" (one "#" per character); text that merely contains an F, such as "F1" or "Frag Grenade",
 * is kept. Seen in one community experience export, whose capture-point letters read A B C D E # G H I.
 */
const MASKED = { letter: "F", before: "E", after: "G" };

export interface MaskedText {
  block: Block;
  /** What to emit instead of "#". */
  restored: string;
  /** Where it is, for the report: `rule "Name"` or `subroutine Name`. */
  scope: string;
}

const text = (b: Block): unknown => b.fields?.TEXT;

/** The blocks inside one rule or subroutine: its inputs and their statement chains, not the rules that follow it. */
function blocksIn(root: Block): Block[] {
  const found: Block[] = [];
  const children = orderedInputs(root).map(([, ref]) => ref.block ?? ref.shadow).filter((b): b is Block => !!b);
  walkBlocks(children, (b) => found.push(b));
  return found;
}

/**
 * Finds Text blocks that are exactly "#" in a rule or subroutine whose other single-letter texts include E and G but not F: a run
 * of letters with F missing. Such a "#" is taken to be a masked F. A "#" anywhere else is left alone, as a creator may mean it.
 */
export function maskedTexts(ws: Workspace): MaskedText[] {
  const scopes: { root: Block; scope: string }[] = [];
  for (const top of ws.mod.blocks.blocks) {
    if (top.type === "modBlock") {
      for (let r = top.inputs?.RULES?.block; r; r = r.next?.block) {
        if (r.type === "ruleBlock") scopes.push({ root: r, scope: `rule "${String(r.fields?.NAME ?? "")}"` });
      }
    } else if (top.type === "subroutineBlock") {
      const name = top.fields?.SUBROUTINE_NAME ?? (top.extraState as { subroutineName?: string } | undefined)?.subroutineName;
      scopes.push({ root: top, scope: `subroutine ${String(name ?? "")}` });
    }
  }
  const result: MaskedText[] = [];
  for (const { root, scope } of scopes) {
    const texts = blocksIn(root).filter((b) => b.type === "Text");
    const letters = new Set(texts.map(text).filter((t): t is string => typeof t === "string" && /^[A-Z]$/.test(t)));
    if (letters.has(MASKED.letter) || !letters.has(MASKED.before) || !letters.has(MASKED.after)) continue;
    for (const b of texts) if (text(b) === "#") result.push({ block: b, restored: MASKED.letter, scope });
  }
  return result;
}

/** The text a Text block stands for: its own, or the letter it is restored to (a map from `maskedTexts`). */
export function textOf(b: Block, restored: ReadonlyMap<Block, string>): string {
  return restored.get(b) ?? String(text(b) ?? "");
}
