import { getResolvedParents, type LogicalGraph } from "./geno/build";
import { RELATIONSHIP_GROUPS, smartNormalizeRelationship } from "./relationship-normalizer";

type RolePerson = {
  key: string;
  name: string;
  role?: string | null;
  line?: number;
  isProband?: boolean;
};

export type ClanRoleProposal = {
  fromKey: string;
  toKey: string;
  type: "parent" | "sibling";
  kind: "biological" | "adoptive" | "half" | "twin" | "unknown";
  evidence: { line?: number; text: string };
};

const siblingAnchors = new Map(
  RELATIONSHIP_GROUPS.flatMap(({ options }) =>
    options.flatMap((role) => {
      const anchor = /^Irmã\(o\) d[oa] (.+)$/.exec(role)?.[1];
      return anchor ? [[role, smartNormalizeRelationship(anchor)] as const] : [];
    }),
  ),
);

function fold(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

function siblingReference(role: string) {
  const match =
    /^(?:(mei[oa])[\s-]+)?(irm[ãa](?:o|\(o\))?s?|g[eê]me[oa]s?)\s+(?:(biol[oó]gic[oa]s?|de sangue|adotiv[oa]s?)\s+)?(.+)$/i.exec(
      role,
    );
  if (!match) return undefined;
  const [, half, relation, qualifier, target] = match;
  const explicit = /^d(?:[ao]s?|e)\s+/i.test(target);
  const reference = target.replace(/^d(?:[ao]s?|e)\s+/i, "");
  const twin = fold(relation).startsWith("gem");
  const adoption = qualifier && fold(qualifier).startsWith("adot");
  if (adoption && (half || twin)) return undefined;
  const kind = half
    ? "half"
    : twin
      ? "twin"
      : adoption
        ? "adoptive"
        : qualifier
          ? "biological"
          : "unknown";
  return { reference, explicit, kind } as const;
}

function groupPeople(people: readonly RolePerson[], keyOf: (person: RolePerson) => string) {
  const groups = new Map<string, RolePerson[]>();
  for (const person of people) {
    const key = keyOf(person);
    const group = groups.get(key) ?? [];
    group.push(person);
    groups.set(key, group);
  }
  return groups;
}

function single(people: readonly RolePerson[] | undefined) {
  return people?.length === 1 ? people[0] : undefined;
}

/** Extracts relationships supported by labels on the imported sheet. Review and persistence are separate. */
export function proposeClanRoleKinship(
  people: readonly RolePerson[],
  graph: LogicalGraph,
): ClanRoleProposal[] {
  const byKey = new Map(
    people.filter(({ key }) => graph.persons.has(key)).map((person) => [person.key, person]),
  );
  const available = [...byKey.values()];
  const byRole = groupPeople(available, ({ role }) => smartNormalizeRelationship(role));
  const byName = groupPeople(available, ({ name }) => fold(name));
  const focus = graph.probandId ? byKey.get(graph.probandId) : undefined;
  const proband =
    focus &&
    (focus.isProband ||
      graph.persons.get(focus.key)?.row.is_proband ||
      smartNormalizeRelationship(focus.role) === "Consulente")
      ? focus
      : undefined;
  const proposals: ClanRoleProposal[] = [];

  for (const person of available) {
    const role = person.role?.trim();
    const reference = role && person.line !== undefined ? siblingReference(role) : undefined;
    if (role && reference) {
      const ancestor = siblingAnchors.get(
        smartNormalizeRelationship(`Irmã(o) de ${reference.reference}`),
      );
      const anchor =
        reference.explicit && smartNormalizeRelationship(reference.reference) === "Consulente"
          ? proband
          : ancestor
            ? single(byRole.get(ancestor))
            : reference.explicit && fold(reference.reference).includes(" ")
              ? single(byName.get(fold(reference.reference)))
              : undefined;
      if (anchor && anchor.key !== person.key) {
        proposals.push({
          fromKey: person.key,
          toKey: anchor.key,
          type: "sibling",
          kind: reference.kind,
          evidence: { line: person.line, text: role },
        });
      }
    }

    if (!proband) continue;
    for (const parent of getResolvedParents(graph, person.key)) {
      if (parent.source !== "legacy") continue;
      const ancestor = byKey.get(parent.personId);
      const parentRole = smartNormalizeRelationship(ancestor?.role);
      const graphParentRole = smartNormalizeRelationship(
        graph.persons.get(parent.personId)?.row.relationship_to_proband,
      );
      const graphChildRole = smartNormalizeRelationship(
        graph.persons.get(person.key)?.row.relationship_to_proband,
      );
      if (
        !ancestor ||
        parentRole !== graphParentRole ||
        (person.key !== proband.key &&
          smartNormalizeRelationship(person.role) !== graphChildRole) ||
        (parentRole !== "Consulente" && single(byRole.get(parentRole))?.key !== ancestor.key)
      ) {
        continue;
      }
      const source = ancestor.line !== undefined && ancestor.role ? ancestor : person;
      if (source.line === undefined || !source.role?.trim()) continue;
      proposals.push({
        fromKey: ancestor.key,
        toKey: person.key,
        type: "parent",
        kind:
          person.key === proband.key && /^(?:pai|mae) biologic[oa]$/.test(fold(ancestor.role ?? ""))
            ? "biological"
            : "unknown",
        evidence: { line: source.line, text: source.role.trim() },
      });
    }
  }

  return proposals;
}
