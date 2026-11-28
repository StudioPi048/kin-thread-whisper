import type { ClanWorkbookWrite } from "./clan-workbook";
import { validateParentLink } from "./family-relationships";
import { relationshipQualifiers } from "./genogram";
import { parentageSnapshot } from "./parentage-review";
import type { Tables } from "@/integrations/supabase/types";

export type ClanContextualRelation = {
  id: string;
  fromKey: string;
  toKey: string;
  type: "parent" | "sibling" | "union";
  kind?: string | null;
  evidence: readonly { line: number | string; text: string }[];
};

type Decision = {
  id: string;
  state: "available" | "selected" | "existing" | "blocked";
  reason: string | null;
};
type Person = { id: string; archived_at?: string | null; parentage_reviewed?: boolean | null };
type Relationship = Pick<
  Tables<"genogram_relationships">,
  "id" | "from_person_id" | "to_person_id" | "relationship_type" | "qualifier" | "updated_at"
>;
type Candidate = {
  proposal: ClanContextualRelation;
  from: string;
  to: string;
  kind: string | null;
  pair: string;
};
type Group = {
  pair: string;
  type: ClanContextualRelation["type"];
  from: string;
  to: string;
  kind: string | null;
  candidates: Candidate[];
};
type ParentWrite = ClanWorkbookWrite["parentages"][number]["parents"][number];

const isKnownNature = (kind: string | null | undefined): kind is string =>
  Boolean(kind && kind !== "unknown");

function endpoints(type: string, from: string, to: string): [string, string] {
  return type === "parent" || from < to ? [from, to] : [to, from];
}

function pairKey(type: string, from: string, to: string) {
  return JSON.stringify([type, ...endpoints(type, from, to)]);
}

function listBy<T>(list: readonly T[], key: (item: T) => string) {
  const map = new Map<string, T[]>();
  for (const item of list) {
    const id = key(item);
    const existing = map.get(id);
    if (existing) existing.push(item);
    else map.set(id, [item]);
  }
  return map;
}

function sourceNote(group: Group) {
  const lines = [
    ...new Set(
      group.candidates.flatMap(({ proposal }) =>
        proposal.evidence.flatMap(({ line }) => {
          const parsed =
            typeof line === "number"
              ? line
              : Number(/(?:^|\blinha\s+)(\d+)\s*$/i.exec(line.trim())?.[1]);
          return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed > 0
            ? [parsed]
            : [];
        }),
      ),
    ),
  ].sort((left, right) => left - right);
  const provenance =
    lines.length === 1
      ? ` · linha ${lines[0]}`
      : lines.length
        ? ` · linhas ${lines.join(", ")}`
        : "";
  return `Origem: vínculo conferido na importação da planilha do clã${provenance}.`;
}

function relationshipReference(group: Group) {
  // A referência estável também protege duas importações concorrentes do mesmo par.
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  if (!uuid.test(group.from) || !uuid.test(group.to)) return null;
  return `ctx-${group.type}-${group.from.replaceAll("-", "")}_${group.to.replaceAll("-", "")}`;
}

export function planClanContextualWrites({
  plan,
  proposed,
  accepted,
  people,
  relationships,
  latestReviews,
}: {
  plan: ClanWorkbookWrite;
  proposed: readonly ClanContextualRelation[];
  accepted: ReadonlySet<string>;
  people: readonly Person[];
  relationships: readonly Relationship[];
  latestReviews?: readonly { child_id: string; id: string }[];
}) {
  const next: ClanWorkbookWrite = {
    people: plan.people,
    links: [...plan.links],
    parentages: [...plan.parentages],
  };
  const byId = new Map(people.map((person) => [person.id, person]));
  const aliases = new Map(people.map(({ id }) => [id, id]));
  for (const write of plan.people) {
    if (!write.person_id || byId.has(write.person_id)) {
      aliases.set(write.key, write.person_id ?? write.key);
    }
  }
  const snapshot = [...new Map(relationships.map((link) => [link.id, link])).values()];
  const parentLinks = snapshot.filter((link) => link.relationship_type === "parent");
  const parentsByChild = listBy(parentLinks, ({ to_person_id }) => to_person_id);
  const initialParents = new Map(
    plan.parentages.map((write) => [aliases.get(write.child_key) ?? write.child_key, write]),
  );
  const plannedParentLinks = [
    ...parentLinks.filter(({ to_person_id }) => !initialParents.has(to_person_id)),
    ...[...initialParents].flatMap(([child, write]) =>
      write.parents.map(({ key, kind }) => {
        const parent = aliases.get(key) ?? key;
        return {
          id: `initial-parent:${child}:${parent}`,
          relationship_type: "parent",
          from_person_id: parent,
          to_person_id: child,
          qualifier: kind,
          updated_at: "",
        };
      }),
    ),
  ];
  const currentPairs = listBy(
    [
      ...snapshot,
      ...plan.links.map((link) => ({
        relationship_type: link.relationship_type,
        from_person_id: aliases.get(link.from_key) ?? link.from_key,
        to_person_id: aliases.get(link.to_key) ?? link.to_key,
        qualifier: link.qualifier,
      })),
    ],
    (link) => pairKey(link.relationship_type, link.from_person_id, link.to_person_id),
  );
  const reviewIds = new Map(latestReviews?.map(({ child_id, id }) => [child_id, id]));
  const decisions: Decision[] = [];
  const decisionsById = new Map<string, Decision>();
  const candidates: Candidate[] = [];

  function record(id: string, state: Decision["state"], reason: string | null = null) {
    const decision = decisionsById.get(id);
    if (decision) Object.assign(decision, { state, reason });
    else {
      const entry = { id, state, reason };
      decisions.push(entry);
      decisionsById.set(id, entry);
    }
  }

  for (const proposal of proposed) {
    const fromId = aliases.get(proposal.fromKey);
    const toId = aliases.get(proposal.toKey);
    if (!fromId || !toId) {
      record(proposal.id, "blocked", "Identifique as duas fichas desta proposta antes de gravar.");
      continue;
    }
    if (fromId === toId) {
      record(proposal.id, "blocked", "O vínculo precisa ligar duas pessoas diferentes.");
      continue;
    }
    if (byId.get(fromId)?.archived_at || byId.get(toId)?.archived_at) {
      record(proposal.id, "blocked", "Este vínculo envolve uma ficha arquivada. Revise no mapa.");
      continue;
    }
    const kind = isKnownNature(proposal.kind) ? proposal.kind : null;
    if (kind && !relationshipQualifiers[proposal.type].some(({ value }) => value === kind)) {
      record(proposal.id, "blocked", "A natureza informada precisa ser conferida na ficha.");
      continue;
    }
    const [from, to] = endpoints(proposal.type, fromId, toId);
    const pair = pairKey(proposal.type, from, to);
    const current = currentPairs.get(pair);
    if (current?.length) {
      const matches = !kind || current.every((link) => link.qualifier === kind);
      record(
        proposal.id,
        matches ? "existing" : "blocked",
        matches
          ? "Vínculo já registrado ou incluído na prévia."
          : "A natureza registrada difere da proposta. Revise o vínculo no mapa.",
      );
      continue;
    }
    if (proposal.type === "parent") {
      const priorParents = parentsByChild.get(to) ?? [];
      const error = byId.get(to)?.parentage_reviewed
        ? "A filiação desta pessoa já foi revisada. Abra a ficha para conferir a proposta."
        : priorParents.some(
              (link) =>
                !byId.has(link.from_person_id) || byId.get(link.from_person_id)?.archived_at,
            )
          ? "Há um genitor arquivado ou indisponível. Revise a filiação no mapa."
          : initialParents.has(to)
            ? "Já existe outra revisão de filiação para esta ficha na prévia."
            : byId.has(to) && !latestReviews
              ? "O histórico desta filiação precisa ser carregado antes de gravar."
              : new Set(priorParents.map((link) => link.from_person_id)).size !==
                  priorParents.length
                ? "Há filiações repetidas na ficha. Confira a filiação no mapa."
                : validateParentLink(from, to, plannedParentLinks);
      if (error) {
        record(proposal.id, "blocked", error);
        continue;
      }
    }
    record(proposal.id, "available");
    candidates.push({ proposal, from, to, kind, pair });
  }

  const groups: Group[] = [];
  for (const [pair, possibilities] of listBy(candidates, (candidate) => candidate.pair)) {
    const known = new Set(possibilities.map(({ kind }) => kind).filter(isKnownNature));
    if (known.size > 1) {
      for (const { proposal } of possibilities) {
        record(
          proposal.id,
          "blocked",
          "As fontes indicam naturezas diferentes para o vínculo. Confira a ficha.",
        );
      }
      continue;
    }
    const selected = possibilities.filter(({ proposal }) => accepted.has(proposal.id));
    const first = selected[0];
    if (!first) continue;
    groups.push({
      pair,
      from: first.from,
      to: first.to,
      type: first.proposal.type,
      kind: selected.find(({ kind }) => isKnownNature(kind))?.kind ?? null,
      candidates: selected,
    });
  }
  groups.sort((a, b) => a.pair.localeCompare(b.pair));

  const acceptedParents = groups.filter(({ type }) => type === "parent");
  const validParents: Group[] = [];
  for (const [child, parents] of listBy(acceptedParents, ({ to }) => to)) {
    if ((parentsByChild.get(child)?.length ?? 0) + parents.length <= 2) {
      validParents.push(...parents);
      continue;
    }
    for (const group of parents) {
      for (const { proposal } of group.candidates) {
        record(
          proposal.id,
          "blocked",
          "As propostas selecionadas deixam mais de dois genitores. Confira a seleção.",
        );
      }
    }
  }
  const prospectiveParents = [
    ...plannedParentLinks,
    ...validParents.map((group) => ({
      id: `contextual-parent:${group.pair}`,
      from_person_id: group.from,
      to_person_id: group.to,
    })),
  ];
  const parentGroups = new Map<string, Group[]>();
  for (const group of validParents) {
    const error = validateParentLink(
      group.from,
      group.to,
      prospectiveParents,
      `contextual-parent:${group.pair}`,
    );
    for (const { proposal } of group.candidates) {
      record(proposal.id, error ? "blocked" : "selected", error);
    }
    if (!error) {
      const existing = parentGroups.get(group.to);
      if (existing) existing.push(group);
      else parentGroups.set(group.to, [group]);
    }
  }

  for (const [child, parents] of parentGroups) {
    const recorded: ParentWrite[] = (parentsByChild.get(child) ?? []).map((link) => ({
      key: link.from_person_id,
      kind: null,
    }));
    next.parentages.push({
      child_key: child,
      expected: parentageSnapshot(snapshot, child),
      expected_reviewed: false,
      expected_review_id: reviewIds.get(child) ?? null,
      // Reviewing evidence for one relationship does not review the whole parent set.
      restore: { reviewed: false, review: null },
      parents: [
        ...recorded,
        ...parents.map((group): ParentWrite => ({
          key: group.from,
          kind: (group.kind ?? "unknown") as ParentWrite["kind"],
          link: {
            key: relationshipReference(group),
            relationship_id: null,
            expected_updated_at: null,
            start_date: null,
            end_date: null,
            notes: sourceNote(group),
          },
        })),
      ],
    });
  }

  for (const group of groups) {
    if (group.type === "parent") continue;
    for (const { proposal } of group.candidates) record(proposal.id, "selected");
    next.links.push({
      key: relationshipReference(group),
      relationship_id: null,
      expected_updated_at: null,
      from_key: group.from,
      to_key: group.to,
      relationship_type: group.type,
      qualifier: group.kind,
      start_date: null,
      end_date: null,
      notes: sourceNote(group),
    });
  }

  return {
    plan: next,
    decisions,
    blocking: decisions.some(({ id, state }) => accepted.has(id) && state === "blocked"),
  };
}
