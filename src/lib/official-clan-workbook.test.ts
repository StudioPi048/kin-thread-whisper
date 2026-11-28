import { describe, expect, it } from "vitest";
import type { ImportRecord, ImportRowResult } from "./clan-import";
import { smallFamily } from "./geno/fixtures";
import { getOfficialClanImportKeys, planOfficialClanPeople } from "./official-clan-workbook";

const [, sister, father] = smallFamily().persons;

function input(line: number, record: Partial<ImportRecord> = {}): ImportRowResult {
  return {
    line,
    status: "ok",
    messages: [],
    record: {
      full_name: sister.full_name,
      relationship_to_proband: sister.relationship_to_proband,
      gender: "feminino",
      birth_date: sister.birth_date,
      gestational_weeks: null,
      death_date: null,
      is_deceased: false,
      health_conditions: [],
      occupation: null,
      vices: null,
      temperament: null,
      birth_order: null,
      notes: null,
      ...record,
    },
  };
}

async function preview(
  analysis: ImportRowResult[],
  options: Partial<Parameters<typeof planOfficialClanPeople>[0]> = {},
) {
  return planOfficialClanPeople({
    analysis,
    keys: await getOfficialClanImportKeys("dossie-sintetico", analysis),
    existingPeople: [],
    choices: {},
    ...options,
  });
}

describe("importação recorrente da planilha oficial", () => {
  it("gera uma identidade opaca por dossiê que permanece ao reordenar as linhas", async () => {
    const original = [input(4)];
    const reordered = [input(2, { full_name: " LIA   (FICTICIA) " })];
    const written = await preview(original);
    const key = written.plan.people[0].key;
    expect(key).toMatch(/^official-[a-f0-9]{64}$/);
    expect((await getOfficialClanImportKeys("outro", original)).get(4)).not.toBe(key);

    const rerun = await preview(reordered, {
      existingPeople: [{ ...sister, clan_reference: key, gender: "feminino" }],
    });
    expect(rerun.rows[0]).toMatchObject({ state: "keep", personId: sister.id });
    expect(rerun.actionable).toBe(false);
    expect(rerun.plan.people[0]).toMatchObject({
      key: sister.id,
      person_id: sister.id,
      patch: {},
    });
  });

  it("completa campos ausentes e preserva dados preenchidos, vínculos e observações locais", async () => {
    const saved = {
      ...sister,
      gender: "feminino",
      temperament: "Dado registrado na ficha",
      notes: "Observação da ficha",
      updated_at: "2026-11-28T16:00:00Z",
    };
    const analysis = [
      input(2, {
        occupation: "Profissão informada",
        temperament: "Outra descrição na planilha",
        notes:
          "Observação da planilha\n[Importação] Ordem a conferir.\n[Importação] Ordem a conferir.",
      }),
    ];
    const first = await preview(analysis, { existingPeople: [saved] });
    expect(first.rows[0].state).toBe("update");
    expect(first.plan).toEqual({
      people: [
        {
          key: saved.id,
          person_id: saved.id,
          expected_updated_at: saved.updated_at,
          patch: {
            occupation: "Profissão informada",
            notes: "Observação da ficha\n[Importação] Ordem a conferir.",
          },
        },
      ],
      links: [],
      parentages: [],
    });
    const second = await preview(analysis, {
      existingPeople: [{ ...saved, ...first.plan.people[0].patch }],
    });
    expect(second.actionable).toBe(false);
    expect(second.rows[0].state).toBe("keep");
  });

  it("solicita confirmação diante de nomes iguais sem data inequívoca", async () => {
    const analysis = [input(2, { birth_date: null })];
    const incompatible = { ...sister, id: "outra-ficticia", birth_date: "1994-08-01" };
    const options = { existingPeople: [sister, incompatible] };
    const unresolved = await preview(analysis, options);
    expect(unresolved.blocking).toBe(true);
    expect(unresolved.rows[0].candidates.map(({ id }) => id)).toEqual([sister.id, incompatible.id]);
    expect(unresolved.plan.people).toEqual([]);

    const confirmed = await preview(analysis, { ...options, choices: { "2": sister.id } });
    expect(confirmed.blocking).toBe(false);
    expect(confirmed.plan.people[0].person_id).toBe(sister.id);
    expect(confirmed.plan.people[0].patch).not.toHaveProperty("birth_date");
  });

  it("preserva a data do dossiê se um campo vazio contradizê-la ao ser preenchido", async () => {
    const saved = {
      ...father,
      birth_date: null,
      death_date: "1980-11-01",
      is_deceased: true,
    };
    const analysis = [
      input(2, {
        full_name: saved.full_name,
        gender: "masculino",
        relationship_to_proband: saved.relationship_to_proband,
        birth_date: "1991-02-12",
        occupation: "Profissão informada",
      }),
    ];
    const result = await preview(analysis, {
      existingPeople: [saved],
      choices: { "2": saved.id },
    });
    expect(result.rows[0].messages).toContain(
      "As datas em conjunto precisam ser revistas na ficha.",
    );
    expect(result.plan.people[0].patch).toEqual({ occupation: "Profissão informada" });
  });

  it("bloqueia repetições no arquivo e aceita continuar após ignorar uma linha", async () => {
    const analysis = [input(2), input(9)];
    const unresolved = await preview(analysis);
    expect(unresolved.blocking).toBe(true);
    expect(unresolved.counts.match).toBe(2);
    expect(unresolved.plan.people).toEqual([]);

    const resolved = await preview(analysis, { choices: { "9": "skip" } });
    expect(resolved.rows.map(({ state }) => state)).toEqual(["include", "skip"]);
    expect(resolved.plan.people).toHaveLength(1);
  });

  it("impede que duas linhas diferentes atualizem a mesma ficha", async () => {
    const analysis = [input(2), input(3, { birth_date: null })];
    const result = await preview(analysis, {
      existingPeople: [sister],
      choices: { "3": sister.id },
    });
    expect(result.blocking).toBe(true);
    expect(result.counts.match).toBe(2);
    expect(result.plan.people).toEqual([]);
  });

  it("mantém correspondências arquivadas e linhas sem dados fora da gravação", async () => {
    const analysis = [
      input(2),
      input(3, { full_name: father.full_name, birth_date: father.birth_date }),
      { line: 4, status: "error" as const, messages: ["Nome obrigatório"], record: null },
    ];
    const result = await preview(analysis, {
      archivedPeople: [{ ...sister, archived_at: "2026-11-28T16:04:00Z" }],
    });
    expect(result.blocking).toBe(false);
    expect(result.rows.map(({ state }) => state)).toEqual(["skip", "include", "error"]);
    expect(result.plan.people.map(({ patch }) => patch.full_name)).toEqual([father.full_name]);
  });
});
