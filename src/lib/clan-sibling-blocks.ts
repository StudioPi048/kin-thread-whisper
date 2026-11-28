import type { ImportRowResult } from "./clan-import";
import type { ClanContextualRelation } from "./clan-contextual-writes";

function siblingMarker(row: ImportRowResult): "single" | "group" | null {
  const label = row.sourceRelationship
    ?.normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s*\(\s*([os])\s*\)/g, "($1)");
  if (!label) return null;
  if (/^(irmaos|irmas|irmao\(s\)|irma\(s\))$/.test(label)) return "group";
  return /^(irmao|irma|irma\(o\))$/.test(label) ? "single" : null;
}

/** A bare sibling block refers to its immediately preceding, identified source row. */
export function proposeClanSiblingBlocks(
  rows: readonly ImportRowResult[],
  keyByLine: ReadonlyMap<number, string>,
): ClanContextualRelation[] {
  const proposals = new Map<string, ClanContextualRelation>();
  let start = 0;
  while (start < rows.length) {
    const first = rows[start];
    const marker = siblingMarker(first);
    if (!marker) {
      start++;
      continue;
    }

    let end = start + 1;
    while (
      end < rows.length &&
      rows[end].line === rows[end - 1].line + 1 &&
      siblingMarker(rows[end])
    ) {
      end++;
    }

    const anchor = rows[start - 1];
    const anchorKey = anchor && keyByLine.get(anchor.line);
    if (
      anchorKey &&
      anchor.sourceName?.trim() &&
      anchor.line + 1 === first.line &&
      !siblingMarker(anchor) &&
      (end - start > 1 || marker === "group")
    ) {
      const reference = {
        line: `Referência do bloco · linha ${anchor.line}`,
        text: anchor.sourceName,
      };
      for (const member of rows.slice(start, end)) {
        const memberKey = keyByLine.get(member.line);
        if (!memberKey || memberKey === anchorKey || !member.sourceName?.trim()) continue;
        const pair = [anchorKey, memberKey].sort().join(":");
        const id = `sibling:${pair}:unknown`;
        const source = {
          line: `Bloco de irmãos · linha ${member.line}`,
          text: member.sourceRelationship ?? "",
        };
        const existing = proposals.get(id);
        if (existing) {
          existing.evidence = [
            ...existing.evidence,
            ...[reference, source].filter(
              ({ line }) => !existing.evidence.some((evidence) => evidence.line === line),
            ),
          ];
        } else {
          proposals.set(id, {
            id,
            fromKey: anchorKey,
            toKey: memberKey,
            type: "sibling",
            kind: null,
            evidence: [reference, source],
          });
        }
      }
    }
    start = end;
  }
  return [...proposals.values()];
}
