import {
  extractClanObservationKinship,
  type ClanObservationPerson,
} from "./clan-observation-kinship";
import { proposeClanRoleKinship } from "./clan-role-kinship";
import type { ClanContextualRelation } from "./clan-contextual-writes";
import type { LogicalGraph } from "./geno/build";

export function readClanContextualEvidence(
  people: readonly ClanObservationPerson[],
  graph: LogicalGraph,
  siblingBlocks: readonly ClanContextualRelation[] = [],
): ClanContextualRelation[] {
  const fromNotes = extractClanObservationKinship(people).map((item) => ({
    ...item,
    field: "Observações",
  }));
  const fromRoles = proposeClanRoleKinship(people, graph).map((item) => ({
    ...item,
    field: "Parentesco",
  }));
  const rolesByPerson = new Map(people.map(({ key, role }) => [key, role]));
  const explicitRoles = extractClanObservationKinship(
    people.map((person) => ({
      ...person,
      notes:
        person.name && person.line !== undefined && person.role
          ? `${person.name}, ${person.role}`
          : undefined,
    })),
  ).map((item) => ({
    ...item,
    evidence: { ...item.evidence, text: rolesByPerson.get(item.evidence.personKey) ?? "" },
    field: "Parentesco",
  }));
  const fromStatements = [...fromRoles, ...explicitRoles, ...fromNotes].map((item) => ({
    ...item,
    evidence: [
      {
        line:
          item.evidence.line === undefined
            ? item.field
            : `${item.field} · linha ${item.evidence.line}`,
        text: item.evidence.text,
      },
    ],
  }));
  const grouped = new Map<string, ClanContextualRelation[]>();
  for (const item of [...fromStatements, ...siblingBlocks]) {
    if (!graph.persons.has(item.fromKey) || !graph.persons.has(item.toKey)) continue;
    const [fromKey, toKey] =
      item.type === "parent" ? [item.fromKey, item.toKey] : [item.fromKey, item.toKey].sort();
    const pair = `${item.type}:${fromKey}:${toKey}`;
    const kind = item.kind && item.kind !== "unknown" ? item.kind : null;
    const id = `${pair}:${kind ?? "unknown"}`;
    const group = grouped.get(pair) ?? [];
    const current = group.find((proposal) => proposal.id === id);
    if (current) {
      const extra = item.evidence.filter(
        (evidence) =>
          !current.evidence.some(
            (source) => source.line === evidence.line && source.text === evidence.text,
          ),
      );
      current.evidence = [...current.evidence, ...extra];
    } else group.push({ id, type: item.type, fromKey, toKey, kind, evidence: item.evidence });
    grouped.set(pair, group);
  }

  return [...grouped.values()].flatMap((group) => {
    const stated = group.filter(({ kind }) => kind);
    const extra = group.find(({ kind }) => !kind)?.evidence ?? [];
    return stated.length
      ? stated.map((item) => ({ ...item, evidence: [...item.evidence, ...extra] }))
      : group;
  });
}
