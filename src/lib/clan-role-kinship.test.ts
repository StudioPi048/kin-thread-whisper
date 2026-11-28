import { describe, expect, it } from "vitest";
import { proposeClanRoleKinship } from "./clan-role-kinship";
import { buildLogicalGraph } from "./geno/build";
import { smallFamily } from "./geno/fixtures";

function sample() {
  const { persons, probandId, rels } = smallFamily();
  const [, sister, father, , grandfather, grandmother] = persons;
  return { persons, probandId, rels, sister, father, grandfather, grandmother };
}

function peopleWithSource(persons: ReturnType<typeof sample>["persons"]) {
  return persons.map((person, index) => ({
    key: person.id,
    name: person.full_name,
    role: person.relationship_to_proband,
    line: person.is_proband ? undefined : index + 2,
    isProband: person.is_proband,
  }));
}

describe("propostas de vínculo pelos rótulos da planilha", () => {
  it("mantém a irmandade do avô em um vínculo próprio, sem atribuir os pais dele ao colateral", () => {
    const { persons, probandId, sister, grandfather } = sample();
    sister.relationship_to_proband = "irmãos do avô paterno";
    const graph = buildLogicalGraph({ persons, rels: [], probandId });
    const links = proposeClanRoleKinship(peopleWithSource(persons), graph);
    expect(links).toContainEqual({
      fromKey: sister.id,
      toKey: grandfather.id,
      type: "sibling",
      kind: "unknown",
      evidence: { line: 3, text: "irmãos do avô paterno" },
    });
    expect(links.some((link) => link.type === "parent" && link.toKey === sister.id)).toBe(false);
  });

  it("propõe filiações únicas no sentido genitor–filho com o rótulo original como evidência", () => {
    const { persons, probandId, father, grandfather } = sample();
    father.relationship_to_proband = "Pai biológico";
    const graph = buildLogicalGraph({ persons, rels: [], probandId });
    const links = proposeClanRoleKinship(peopleWithSource(persons), graph);
    expect(links).toContainEqual({
      fromKey: father.id,
      toKey: probandId,
      type: "parent",
      kind: "biological",
      evidence: { line: 4, text: "Pai biológico" },
    });
    expect(links).toContainEqual({
      fromKey: grandfather.id,
      toKey: father.id,
      type: "parent",
      kind: "unknown",
      evidence: { line: 6, text: "Avô paterno" },
    });
  });

  it("mantém rótulos repetidos de avô sem escolha e irmãs sem referência pendentes", () => {
    const { persons, probandId, sister, grandfather, grandmother } = sample();
    sister.relationship_to_proband = "Irmã";
    grandmother.relationship_to_proband = "IRMÃO avô paterno";
    persons.push({
      ...grandfather,
      id: "outro-avo",
      full_name: "Pedro Exemplo",
    });
    const graph = buildLogicalGraph({ persons, rels: [], probandId });
    const links = proposeClanRoleKinship(peopleWithSource(persons), graph);
    expect(links.some((link) => link.type === "sibling")).toBe(false);
    expect(
      links.some((link) => link.fromKey === grandfather.id || link.fromKey === "outro-avo"),
    ).toBe(false);
  });

  it("preserva a natureza explícita e aceita um irmão referido pelo nome completo único", () => {
    const { persons, probandId, sister, grandfather, grandmother } = sample();
    sister.relationship_to_proband = "Irmã biológica da consultante";
    grandfather.full_name = "Antônio Exemplo";
    grandmother.relationship_to_proband = "Irmã adotiva de Antonio Exemplo";
    const graph = buildLogicalGraph({ persons, rels: [], probandId });
    const links = proposeClanRoleKinship(peopleWithSource(persons), graph);
    expect(links).toContainEqual(
      expect.objectContaining({
        fromKey: sister.id,
        toKey: probandId,
        type: "sibling",
        kind: "biological",
      }),
    );
    expect(links).toContainEqual(
      expect.objectContaining({
        fromKey: grandmother.id,
        toKey: grandfather.id,
        type: "sibling",
        kind: "adoptive",
      }),
    );
  });

  it("recusa uma referência nominal homônima e preserva vínculos já gravados", () => {
    const { persons, probandId, rels, sister, grandfather, grandmother } = sample();
    sister.relationship_to_proband = "Irmã de André Exemplo";
    grandfather.full_name = grandmother.full_name = "André Exemplo";
    const graph = buildLogicalGraph({ persons, rels, probandId });
    expect(proposeClanRoleKinship(peopleWithSource(persons), graph)).toEqual([]);
  });
});
