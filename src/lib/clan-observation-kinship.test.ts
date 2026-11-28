import { describe, expect, it } from "vitest";
import {
  extractClanObservationKinship,
  type ClanObservationPerson,
} from "./clan-observation-kinship";

const people: ClanObservationPerson[] = [
  { key: "maria", name: "Maria Santiago", role: "Mãe", line: 29 },
  { key: "antonio", name: "Antônio Teixeira", line: 5 },
  { key: "caio", name: "Caio Teixeira Santiago", role: "Consultante", isProband: true },
  { key: "rafaela", name: "Rafaéla Santiago", line: 39 },
  { key: "viviane", name: "Viviane Santos", line: 43 },
  { key: "miguel", name: "Miguel Andrade", line: 8 },
];

const scan = (key: string, notes: string, others: ClanObservationPerson[] = []) =>
  extractClanObservationKinship([
    ...others,
    ...people.map((person) => (person.key === key ? { ...person, notes } : person)),
  ]);

describe("leitura contextual das observações da planilha", () => {
  it("liga genitor a filho em um relato com sujeito e genitor nomeados", () => {
    const notes = "\nCaio conta que seu pai, Antonio Teixeira, gostava de receber visitas.";
    const [candidate] = scan("caio", notes);
    expect(candidate).toMatchObject({
      type: "parent",
      fromKey: "antonio",
      toKey: "caio",
      evidence: { personKey: "caio", text: "Caio conta que seu pai, Antonio Teixeira" },
    });
    expect(candidate.kind).toBeUndefined();
    expect(notes.slice(candidate.evidence.start, candidate.evidence.end)).toBe(
      candidate.evidence.text,
    );
  });

  it("reúne uma filha citada no texto com a mãe cuja ficha e relato a identificam", () => {
    expect(
      scan(
        "maria",
        "Antes da mudança, quando a Rafaela ( filha mais nova) foi a uma reunião (sec. 2), minha mãe organizou a viagem.",
      ),
    ).toEqual([
      expect.objectContaining({
        type: "parent",
        fromKey: "maria",
        toKey: "rafaela",
        evidence: expect.objectContaining({ line: 29, personKey: "maria" }),
      }),
    ]);
    expect(scan("maria", "Encontrei Rafaela (filha mais nova) na cidade.")).toEqual([]);
    expect(
      scan(
        "maria",
        'Viviane observou: "Quando Rafaela (filha mais nova) chegou, minha mãe chamou."',
      ),
    ).toEqual([]);
  });

  it("orienta frases diretas, respeita a natureza escrita e permite pares na mesma frase", () => {
    const data = scan(
      "caio",
      "Caio é filho adotivo de Antônio e Maria. Rafaela é irmã biológica de Caio. Viviane adotou Miguel. Antônio casou-se com Maria.",
    ).map(({ evidence: _evidence, ...entry }) => entry);
    expect(data).toEqual([
      { fromKey: "antonio", toKey: "caio", type: "parent", kind: "adoptive" },
      { fromKey: "maria", toKey: "caio", type: "parent", kind: "adoptive" },
      { fromKey: "rafaela", toKey: "caio", type: "sibling", kind: "biological" },
      { fromKey: "viviane", toKey: "miguel", type: "parent", kind: "adoptive" },
      { fromKey: "antonio", toKey: "maria", type: "union", kind: "marriage" },
    ]);
  });

  it("usa um nome completo mesmo quando há homônimos de primeiro nome", () => {
    const homonym = { key: "rafa-outra", name: "Rafaela Madeira" };
    const results = scan(
      "maria",
      "Maria é mãe de Rafaela. A mãe de Rafaela Santiago é Maria. Pai: Antônio Teixeira.",
      [homonym],
    );
    expect(results.map(({ fromKey, toKey }) => [fromKey, toKey])).toEqual([
      ["maria", "rafaela"],
      ["antonio", "maria"],
    ]);
  });

  it("não interpreta prenome ou nome parcial como uma ficha quando o texto traz outro sobrenome", () => {
    const notes =
      "Antônio é pai de Rafaela Madeira. Maria é mãe de Rafaela Santiago de Oliveira. Rafaela É FILHA DE ANTÔNIO.";
    expect(scan("maria", notes).map(({ fromKey, toKey }) => [fromKey, toKey])).toEqual([
      ["antonio", "rafaela"],
    ]);
    expect(
      scan("maria", "Maria é mãe de Rafaela Santiago de Oliveira.", [
        { key: "rafa-completa", name: "Rafaela Santiago de Oliveira" },
      ]).map(({ fromKey, toKey }) => [fromKey, toKey]),
    ).toEqual([["maria", "rafa-completa"]]);
  });

  it("recusa negação, hipótese, pergunta, nomes não reconhecidos e referência possessiva ambígua", () => {
    expect(
      scan(
        "caio",
        [
          "Maria não é mãe de Miguel.",
          "Talvez Maria seja mãe de Miguel.",
          "Se Maria é mãe de Miguel, avisaremos.",
          "Maria é mãe de Caio?",
          "A mãe de Caio é Clarice (uma pessoa de outro núcleo).",
          "Maria falou com Viviane sobre seu pai, Miguel.",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("não trata o sujeito da oração seguinte como parte de uma lista de genitores", () => {
    expect(
      scan("caio", "Caio é filho de Antônio e Maria é mãe de Rafaela.").map(
        ({ fromKey, toKey }) => [fromKey, toKey],
      ),
    ).toEqual([
      ["antonio", "caio"],
      ["maria", "rafaela"],
    ]);
  });

  it("lê grupos explicitamente nomeados sem inferir a união dos genitores", () => {
    const proposals = scan(
      "caio",
      "Caio e Rafaela são filhos de Maria. Antônio e Maria são pais biológicos de Miguel. Caio e Rafaela são irmãos de sangue.",
    );
    expect(proposals.map(({ fromKey, toKey, type, kind }) => [fromKey, toKey, type, kind])).toEqual(
      [
        ["maria", "caio", "parent", undefined],
        ["maria", "rafaela", "parent", undefined],
        ["antonio", "miguel", "parent", "biological"],
        ["maria", "miguel", "parent", "biological"],
        ["caio", "rafaela", "sibling", "biological"],
      ],
    );
  });
});
