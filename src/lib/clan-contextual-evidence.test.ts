import { describe, expect, it } from "vitest";
import { readClanContextualEvidence } from "./clan-contextual-evidence";
import { buildLogicalGraph } from "./geno/build";
import { smallFamily } from "./geno/fixtures";

function reviewSample() {
  const { persons, probandId } = smallFamily();
  const [reference, child, parent] = persons.map((person) => ({
    ...person,
    relationship_to_proband: person.is_proband ? "Consulente" : null,
  }));
  child.full_name = "Lara Exemplo";
  parent.full_name = "Rui Exemplo";
  const people = [reference, child, parent].map((person, index) => ({
    key: person.id,
    name: person.full_name,
    role: person.relationship_to_proband as string | null,
    line: index + 2,
    notes: "" as string | undefined,
    isProband: person.is_proband,
  }));
  const graph = buildLogicalGraph({ persons: [reference, child, parent], rels: [], probandId });
  return { people, graph, child, parent };
}

describe("leitura conjunta da planilha do clã", () => {
  it("combina a menção em parentesco e observações sem produzir duas filiações", () => {
    const { people, graph, child, parent } = reviewSample();
    people[1].role = "Filha de Rui Exemplo";
    people[2].notes = "Rui Exemplo é pai biológico de Lara Exemplo.";
    const result = readClanContextualEvidence(people, graph);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      fromKey: parent.id,
      toKey: child.id,
      type: "parent",
      kind: "biological",
    });
    expect(result[0].evidence).toEqual(
      expect.arrayContaining([
        { line: "Parentesco · linha 3", text: "Filha de Rui Exemplo" },
        { line: "Observações · linha 4", text: "Rui Exemplo é pai biológico de Lara Exemplo" },
      ]),
    );
  });

  it("usa observações sem ficha somente quando os dois familiares estão identificados", () => {
    const { people, graph, child, parent } = reviewSample();
    const result = readClanContextualEvidence(
      [
        ...people,
        { key: "unassigned:8", name: "", notes: "Pai: Rui Exemplo", line: 8 },
        { key: "unassigned:9", name: "", notes: "Lara Exemplo é filha de Rui Exemplo.", line: 9 },
      ],
      graph,
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      fromKey: parent.id,
      toKey: child.id,
      type: "parent",
      evidence: [{ line: "Observações · linha 9", text: "Lara Exemplo é filha de Rui Exemplo" }],
    });
  });

  it("reúne as origens quando a nota e o bloco citam a mesma irmandade", () => {
    const { people, graph, child, parent } = reviewSample();
    people[1].notes = "Lara Exemplo é irmã de Rui Exemplo.";
    const result = readClanContextualEvidence(people, graph, [
      {
        id: "block-example",
        type: "sibling",
        fromKey: parent.id,
        toKey: child.id,
        kind: null,
        evidence: [
          { line: "Referência do bloco · linha 2", text: "Rui Exemplo" },
          { line: "Bloco de irmãos · linha 3", text: "irmãos" },
        ],
      },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ type: "sibling", kind: null });
    expect(result[0].evidence.map(({ line }) => line)).toEqual([
      "Observações · linha 3",
      "Referência do bloco · linha 2",
      "Bloco de irmãos · linha 3",
    ]);
  });
});
