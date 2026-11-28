import { describe, expect, it } from "vitest";
import { planClanContextualWrites, type ClanContextualRelation } from "./clan-contextual-writes";
import type { ClanWorkbookWrite } from "./clan-workbook";

const blank: ClanWorkbookWrite = { people: [], links: [], parentages: [] };
const relation = (
  id: string,
  fromKey: string,
  toKey: string,
  options: Partial<Pick<ClanContextualRelation, "type" | "kind" | "evidence">> = {},
): ClanContextualRelation => ({
  id,
  fromKey,
  toKey,
  type: "parent",
  evidence: [{ line: 11, text: "Trecho de teste de uma família fictícia" }],
  ...options,
});
const registered = (
  id: string,
  from_person_id: string,
  to_person_id: string,
  relationship_type = "parent",
  qualifier: string | null = null,
) => ({ id, from_person_id, to_person_id, relationship_type, qualifier, updated_at: "v1" });

describe("gravação de vínculos contextuais", () => {
  it("preserva a filiação existente e registra a proposta aprovada com a natureza por confirmar", () => {
    const proposed = [
      relation("new", "file-parent", "child"),
      relation("old", "old-parent", "child"),
    ];
    const plan: ClanWorkbookWrite = {
      ...blank,
      people: [{ key: "file-parent", person_id: null, expected_updated_at: null, patch: {} }],
    };
    const result = planClanContextualWrites({
      plan,
      proposed,
      accepted: new Set(["new", "old"]),
      people: [{ id: "child" }, { id: "old-parent" }],
      relationships: [registered("old-link", "old-parent", "child", "parent", "adoptive")],
      latestReviews: [{ child_id: "child", id: "previous-review" }],
    });
    expect(result.blocking).toBe(false);
    expect(result.decisions.map(({ state }) => state)).toEqual(["selected", "existing"]);
    expect(result.plan.parentages).toEqual([
      {
        child_key: "child",
        expected: [{ id: "old-link", updatedAt: "v1" }],
        expected_reviewed: false,
        expected_review_id: "previous-review",
        restore: { reviewed: false, review: null },
        parents: [
          { key: "old-parent", kind: null },
          {
            key: "file-parent",
            kind: "unknown",
            link: {
              key: null,
              relationship_id: null,
              expected_updated_at: null,
              start_date: null,
              end_date: null,
              notes: "Origem: vínculo conferido na importação da planilha do clã · linha 11.",
            },
          },
        ],
      },
    ]);
    expect(plan.parentages).toEqual([]);
  });

  it("usa a identidade reconciliada e grava um único vínculo simétrico para várias menções", () => {
    const first = "11111111-1111-1111-1111-111111111111";
    const second = "22222222-2222-2222-2222-222222222222";
    const plan: ClanWorkbookWrite = {
      ...blank,
      people: [{ key: "linha-b", person_id: second, expected_updated_at: "v1", patch: {} }],
    };
    const result = planClanContextualWrites({
      plan,
      proposed: [
        relation("one", "linha-b", first, { type: "sibling" }),
        relation("two", first, second, {
          type: "sibling",
          kind: "biological",
          evidence: [{ line: "Observações · linha 8", text: "Fonte fictícia" }],
        }),
      ],
      accepted: new Set(["one", "two"]),
      people: [{ id: first }, { id: second }],
      relationships: [],
    });
    expect(result.plan.links).toHaveLength(1);
    expect(result.plan.links[0]).toMatchObject({
      from_key: first,
      to_key: second,
      qualifier: "biological",
      notes: expect.stringContaining("linhas 8, 11"),
      key: expect.stringMatching(/^[A-Za-z0-9_-]{1,80}$/),
    });
    expect(result.decisions.map(({ state }) => state)).toEqual(["selected", "selected"]);
    expect(result.blocking).toBe(false);
  });

  it("não repete vínculos invertidos nem altera a natureza já registrada", () => {
    const result = planClanContextualWrites({
      plan: blank,
      proposed: [
        relation("known", "a", "b", { type: "sibling" }),
        relation("different", "a", "b", { type: "sibling", kind: "biological" }),
        relation("unselected", "a", "c", { type: "union", kind: "marriage" }),
      ],
      accepted: new Set(["known", "different"]),
      people: [{ id: "a" }, { id: "b" }, { id: "c" }],
      relationships: [registered("reversed", "b", "a", "sibling", "adoptive")],
    });
    expect(result.decisions).toEqual([
      { id: "known", state: "existing", reason: expect.any(String) },
      { id: "different", state: "blocked", reason: expect.stringContaining("natureza registrada") },
      { id: "unselected", state: "available", reason: null },
    ]);
    expect(result.plan.links).toEqual([]);
    expect(result.blocking).toBe(true);
  });

  it("preserva filiações revisadas, arquivadas ou de uma ficha ainda não identificada", () => {
    const proposed = [
      relation("reviewed", "a", "reviewed-child"),
      relation("archive-parent", "a", "active-child"),
      relation("archive-member", "a", "archived", { type: "sibling" }),
      relation("missing-member", "a", "absent"),
    ];
    const result = planClanContextualWrites({
      plan: blank,
      proposed,
      accepted: new Set(proposed.map(({ id }) => id)),
      people: [
        { id: "a" },
        { id: "reviewed-child", parentage_reviewed: true },
        { id: "archived", archived_at: "2026-01-01" },
        { id: "active-child" },
      ],
      relationships: [registered("keep", "archived", "active-child")],
      latestReviews: [],
    });
    expect(result.blocking).toBe(true);
    expect(result.decisions.map(({ state }) => state)).toEqual(Array(4).fill("blocked"));
    expect(result.plan).toEqual(blank);
  });

  it("expõe todas as escolhas que ultrapassam dois genitores e preserva os demais vínculos", () => {
    const proposed = [
      relation("b", "b", "a"),
      relation("c", "c", "a"),
      relation("d", "d", "a"),
      relation("separate", "d", "e", { type: "sibling" }),
    ];
    const plan = planClanContextualWrites({
      plan: blank,
      proposed,
      accepted: new Set(proposed.map(({ id }) => id)),
      people: ["a", "b", "c", "d", "e"].map((id) => ({ id })),
      relationships: [],
      latestReviews: [],
    });
    expect(plan.blocking).toBe(true);
    expect(plan.decisions.map(({ state }) => state)).toEqual([
      "blocked",
      "blocked",
      "blocked",
      "selected",
    ]);
    expect(plan.plan.parentages).toEqual([]);
    expect(plan.plan.links).toHaveLength(1);
  });

  it("bloqueia todos os vínculos de um ciclo criado somente pela combinação das escolhas", () => {
    const proposed = [
      relation("ab", "a", "b"),
      relation("bc", "b", "c"),
      relation("ca", "c", "a"),
      relation("separate", "a", "d"),
    ];
    const result = planClanContextualWrites({
      plan: blank,
      proposed,
      accepted: new Set(proposed.map(({ id }) => id)),
      people: ["a", "b", "c", "d"].map((id) => ({ id })),
      relationships: [],
      latestReviews: [],
    });
    expect(result.blocking).toBe(true);
    expect(result.decisions.map(({ state }) => state)).toEqual([
      "blocked",
      "blocked",
      "blocked",
      "selected",
    ]);
    expect(result.plan.parentages.map(({ child_key }) => child_key)).toEqual(["d"]);
  });

  it("deixa naturezas que se contradizem para revisão em vez de escolher pela ordem da fonte", () => {
    const proposed = [
      relation("biological", "a", "b", { kind: "biological" }),
      relation("adoptive", "a", "b", { kind: "adoptive" }),
      relation("unknown", "a", "b"),
    ];
    const result = planClanContextualWrites({
      plan: blank,
      proposed,
      accepted: new Set(["biological"]),
      people: [{ id: "a" }, { id: "b" }],
      relationships: [],
      latestReviews: [],
    });
    expect(result.blocking).toBe(true);
    expect(result.decisions.map(({ state }) => state)).toEqual(["blocked", "blocked", "blocked"]);
    expect(result.plan.parentages).toEqual([]);
  });
});
