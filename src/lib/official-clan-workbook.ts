import type { ImportRecord, ImportRowResult } from "./clan-import";
import type { ClanWorkbookWrite, PersonWrite } from "./clan-workbook";
import type { Tables } from "@/integrations/supabase/types";

type Person = Tables<"genogram_persons">;
type State = "include" | "update" | "keep" | "match" | "skip" | "error";

export type OfficialClanPersonRow = {
  line: number;
  choiceKey: string;
  key: string;
  name: string;
  state: State;
  messages: string[];
  candidates: Person[];
  canCreate: boolean;
  personId: string | null;
};

function normalizeName(name: string) {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function birthIdentity(person: Pick<ImportRecord, "birth_date" | "birth_date_partial">) {
  if (person.birth_date) return `day:${person.birth_date}`;
  return person.birth_date_partial ? `partial:${person.birth_date_partial.trim()}` : "";
}

export async function getOfficialClanImportKeys(
  clientId: string,
  analysis: readonly ImportRowResult[],
): Promise<ReadonlyMap<number, string>> {
  const encoder = new TextEncoder();
  const keys = await Promise.all(
    analysis.flatMap(({ line, record }) => {
      if (!record) return [];
      const identity = JSON.stringify([
        clientId,
        normalizeName(record.full_name),
        birthIdentity(record),
      ]);
      return [
        globalThis.crypto.subtle.digest("SHA-256", encoder.encode(identity)).then((digest) => {
          const hex = Array.from(new Uint8Array(digest), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join("");
          return [line, `official-${hex}`] as const;
        }),
      ];
    }),
  );
  return new Map(keys);
}

const editableFields = [
  ["relationship_to_proband", "parentesco"],
  ["gestational_weeks", "gestação"],
  ["occupation", "profissão"],
  ["vices", "vícios"],
  ["temperament", "temperamento"],
] as const;

function fillPersonGaps(person: Person, record: ImportRecord) {
  const patch: PersonWrite["patch"] = {};
  const changed: string[] = [];
  const kept: string[] = [];
  for (const [field, label] of editableFields) {
    const incoming = record[field]?.trim();
    if (!incoming) continue;
    if (!person[field]?.trim()) {
      patch[field] = incoming;
      changed.push(label);
    } else if (person[field] !== incoming) kept.push(label);
  }

  if (record.gender && record.gender !== "desconhecido") {
    if (!person.gender || person.gender === "desconhecido") {
      patch.gender = record.gender;
      changed.push("gênero");
    } else if (person.gender !== record.gender) kept.push("gênero");
  }

  for (const [field, partialField, label] of [
    ["birth_date", "birth_date_partial", "nascimento"],
    ["death_date", "death_date_partial", "falecimento"],
  ] as const) {
    const date = record[field];
    const partial = record[partialField];
    if (!date && !partial) continue;
    if (!person[field] && !person[partialField]) {
      if (date) patch[field] = date;
      else if (partial) patch[partialField] = partial;
      changed.push(label);
    } else if (person[field] !== date || person[partialField] !== (partial ?? null))
      kept.push(label);
  }
  const birth = patch.birth_date ?? person.birth_date;
  const death = patch.death_date ?? person.death_date;
  const conflictingDates = Boolean(birth && death && death < birth);
  if (conflictingDates) {
    for (const [field, label] of [
      ["birth_date", "nascimento"],
      ["death_date", "falecimento"],
    ] as const) {
      if (!patch[field]) continue;
      delete patch[field];
      changed.splice(changed.indexOf(label), 1);
    }
  }

  if (record.is_deceased && !person.is_deceased && !conflictingDates) {
    patch.is_deceased = true;
    changed.push("situação de falecimento");
  }
  if (record.birth_order !== null) {
    if (person.birth_order === null) {
      patch.birth_order = record.birth_order;
      changed.push("ordem de nascimento");
    } else if (person.birth_order !== record.birth_order) kept.push("ordem de nascimento");
  }
  if (record.health_conditions.length) {
    if (!person.health_conditions.length) {
      patch.health_conditions = record.health_conditions;
      changed.push("enfermidades");
    } else if (
      JSON.stringify(person.health_conditions) !== JSON.stringify(record.health_conditions)
    )
      kept.push("enfermidades");
  }

  if (record.notes?.trim()) {
    if (!person.notes?.trim()) {
      patch.notes = record.notes;
      changed.push("observações");
    } else {
      const localLines = new Set(person.notes.split("\n").map((line) => line.trim()));
      const incoming = [...new Set(record.notes.split("\n").map((line) => line.trim()))].filter(
        (line) => line && !localLines.has(line),
      );
      const annotations = incoming.filter((line) => line.startsWith("[Importação] "));
      if (annotations.length) {
        patch.notes = [person.notes, ...annotations].join("\n");
        changed.push("avisos da importação");
      }
      if (incoming.length > annotations.length) kept.push("observações");
    }
  }

  return {
    patch,
    messages: [
      ...(changed.length ? [`Campos a completar: ${changed.join(", ")}.`] : []),
      ...(kept.length ? [`Campos preenchidos preservados no dossiê: ${kept.join(", ")}.`] : []),
      ...(conflictingDates ? ["As datas em conjunto precisam ser revistas na ficha."] : []),
    ],
  };
}

function occurrences<T>(values: readonly T[]) {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

function groupByName(people: readonly Person[]) {
  const names = new Map<string, Person[]>();
  for (const person of people) {
    const name = normalizeName(person.full_name);
    const group = names.get(name) ?? [];
    group.push(person);
    names.set(name, group);
  }
  return names;
}

export function planOfficialClanPeople({
  analysis,
  keys,
  existingPeople,
  archivedPeople = [],
  choices,
}: {
  analysis: readonly ImportRowResult[];
  keys: ReadonlyMap<number, string>;
  existingPeople: readonly Person[];
  archivedPeople?: readonly Person[];
  choices: Readonly<Record<string, string>>;
}) {
  const active = existingPeople.filter((person) => !person.archived_at);
  const archived = [
    ...new Map(
      [...existingPeople.filter((person) => person.archived_at), ...archivedPeople].map(
        (person) => [person.id, person],
      ),
    ).values(),
  ];
  const activeByName = groupByName(active);
  const archivedByName = groupByName(archived);
  const activeKeys = new Map(active.map((person) => [person.clan_reference, person]));
  const archivedKeys = new Set(archived.map((person) => person.clan_reference));
  const sourceKeys = occurrences(
    analysis.flatMap(({ line, record }) => {
      const key = keys.get(line);
      return record && key && choices[line] !== "skip" ? [key] : [];
    }),
  );

  const entries = analysis.map(({ line, status, record, messages }) => {
    const choiceKey = String(line);
    const choice = choices[choiceKey];
    const key = keys.get(line) ?? "";
    const row: OfficialClanPersonRow = {
      line,
      choiceKey,
      key,
      name: record?.full_name ?? "",
      state: status === "skip" ? "skip" : "error",
      messages: [...messages],
      candidates: [],
      canCreate: false,
      personId: null,
    };
    if (choice === "skip") {
      row.state = "skip";
      row.messages.push("Linha ignorada nesta importação.");
      return { row };
    }
    if (!record) return { row };
    if (!key) {
      row.messages.push("Identidade indisponível. Reabra a planilha para conferir a linha.");
      return { row };
    }
    if ((sourceKeys.get(key) ?? 0) > 1) {
      row.state = "match";
      row.messages.push("Nome e nascimento se repetem em mais de uma linha. Ignore as repetições.");
      return { row };
    }

    const name = normalizeName(record.full_name);
    const date = birthIdentity(record);
    const direct = activeKeys.get(key);
    const candidates = activeByName.get(name) ?? [];
    const exact = date ? candidates.filter((person) => birthIdentity(person) === date) : [];
    const archivedNames = archivedByName.get(name) ?? [];
    const archivedSameDate = Boolean(
      date && archivedNames.some((person) => birthIdentity(person) === date),
    );
    if (archivedKeys.has(key) || (!direct && !exact.length && archivedSameDate)) {
      row.state = "skip";
      row.messages.push("A ficha correspondente está no Arquivo do mapa.");
      return { row };
    }

    const automatic = direct ?? (exact.length === 1 && !archivedSameDate ? exact[0] : undefined);
    const identityChoices = direct ? [direct] : candidates;
    const picked = choice
      ? identityChoices.find((candidate) => candidate.id === choice)
      : automatic;
    row.candidates = identityChoices;
    row.canCreate = !direct && !exact.length;
    if (
      !picked &&
      ((choice && (choice !== "new" || !row.canCreate)) ||
        (!choice && (candidates.length || archivedNames.length)))
    ) {
      row.state = "match";
      row.messages.push(
        archivedNames.length
          ? "Confira a ficha correspondente. Há um cadastro arquivado com esse nome."
          : "Confirme qual ficha corresponde à linha ou ignore a linha.",
      );
      return { row };
    }

    if (!picked) {
      row.state = "include";
      const write: PersonWrite = { key, person_id: null, expected_updated_at: null, patch: record };
      return { row, write };
    }

    const { patch, messages: notes } = picked.is_proband
      ? { patch: {}, messages: ["Cadastro da pessoa consultante preservado."] }
      : fillPersonGaps(picked, record);
    row.state = Object.keys(patch).length ? "update" : "keep";
    row.personId = picked.id;
    // An existing UUID resolves on the server without assigning another workbook reference.
    row.key = picked.id;
    row.messages.push(...notes);
    const write: PersonWrite = {
      key: picked.id,
      person_id: picked.id,
      expected_updated_at: picked.updated_at,
      patch,
    };
    return { row, write };
  });

  const selectedIds = occurrences(
    entries.flatMap(({ row }) => (row.personId ? [row.personId] : [])),
  );
  const plan: ClanWorkbookWrite = { people: [], links: [], parentages: [] };
  const counts: Record<State, number> = {
    include: 0,
    update: 0,
    keep: 0,
    match: 0,
    skip: 0,
    error: 0,
  };
  for (const { row, write } of entries) {
    if (row.personId && (selectedIds.get(row.personId) ?? 0) > 1) {
      row.state = "match";
      row.messages.push(
        "A mesma ficha está indicada em duas linhas. Confira as escolhas ou ignore uma linha.",
      );
    } else if (write) plan.people.push(write);
    counts[row.state]++;
  }

  return {
    rows: entries.map(({ row }) => row),
    plan,
    counts,
    blocking: counts.match > 0,
    actionable: counts.include + counts.update > 0,
  };
}
