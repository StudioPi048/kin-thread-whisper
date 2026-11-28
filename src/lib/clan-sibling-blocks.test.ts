import { describe, expect, it } from "vitest";
import { analyzeOfficialClanImport } from "./clan-import";
import { proposeClanSiblingBlocks } from "./clan-sibling-blocks";

function analyze(rows: string[][]) {
  return analyzeOfficialClanImport({
    name: "Família fictícia",
    header: ["Nome", "Descrever o parentesco"],
    rows,
  });
}

describe("blocos de irmãos da planilha do clã", () => {
  it("propõe uma irmandade para cada integrante com a mesma referência do bloco", () => {
    const rows = analyze([
      ["Roberto Exemplo", "Bisavô Paterno"],
      ["André Exemplo", " irmãos "],
      ["Célia Exemplo", "IRMÃS"],
      ["Nara Exemplo", "Irmã"],
      ["Paulo Exemplo", "Irmão do pai"],
    ]);
    const keys = new Map([
      [2, "referencia"],
      [3, "andre"],
      [4, "celia"],
      [5, "nara"],
      [6, "paulo"],
    ]);

    const proposals = proposeClanSiblingBlocks(rows, keys);

    expect(proposals.map(({ type, fromKey, toKey, kind }) => [type, fromKey, toKey, kind])).toEqual(
      [
        ["sibling", "referencia", "andre", null],
        ["sibling", "referencia", "celia", null],
        ["sibling", "referencia", "nara", null],
      ],
    );
    expect(proposals[0]).toMatchObject({
      id: "sibling:andre:referencia:unknown",
      evidence: [
        { line: "Referência do bloco · linha 2", text: "Roberto Exemplo" },
        { line: "Bloco de irmãos · linha 3", text: "irmãos" },
      ],
    });
  });

  it("aceita o marcador de grupo isolado e exige companhia para o rótulo singular", () => {
    const rows = analyze([
      ["Rui Exemplo", "Avô materno"],
      ["Eva Exemplo", "Irmã"],
      ["Lia Exemplo", "Avó paterna"],
      ["Teo Exemplo", "Irmã(o)"],
      ["Igor Exemplo", "Avô paterno"],
      ["Iris Exemplo", "Irmãos"],
      ["Nuno Exemplo", "Pai"],
      ["Olga Exemplo", "Irmão"],
      ["Raul Exemplo", "Irmã (o)"],
    ]);
    const keys = new Map(rows.map(({ line }) => [line, String(line)]));

    const pairs = proposeClanSiblingBlocks(rows, keys).map(({ fromKey, toKey }) => [
      fromKey,
      toKey,
    ]);

    expect(pairs).toEqual([
      ["6", "7"],
      ["8", "9"],
      ["8", "10"],
    ]);
  });

  it("mantém a referência quando um membro não é importado e evita repetir pares", () => {
    const rows = analyze([
      ["Bia Exemplo", "Avó materna"],
      ["Daniel Exemplo", "irmãos"],
      ["Emília Exemplo", "irmãos"],
      ["Fabiana Exemplo", "irmãos"],
      ["Fabi Exemplo", "irmãos"],
      ["Bia Exemplo", "irmãos"],
    ]);
    const keys = new Map([
      [2, "bia"],
      [3, "daniel"],
      [5, "fabiana"],
      [6, "fabiana"],
      [7, "bia"],
    ]);

    const proposals = proposeClanSiblingBlocks(rows, keys);

    expect(proposals.map(({ id }) => id)).toEqual([
      "sibling:bia:daniel:unknown",
      "sibling:bia:fabiana:unknown",
    ]);
    expect(proposals[1].evidence.map(({ line }) => line)).toEqual([
      "Referência do bloco · linha 2",
      "Bloco de irmãos · linha 5",
      "Bloco de irmãos · linha 6",
    ]);
  });

  it("mantém pendentes blocos sem uma referência imediatamente acima e identificada", () => {
    const rows = analyze([
      ["", "IRMÃ(O)"],
      ["Antônia Exemplo", "irmãs"],
      ["Bárbara Exemplo", "irmãs"],
      ["César Exemplo", "Avô"],
      [],
      ["Dimas Exemplo", "irmãos"],
      ["Edson Exemplo", "irmãos"],
      ["Geni Exemplo", "Avó"],
      ["Helena Exemplo", "irmãs"],
      ["Isabel Exemplo", "irmãs"],
      ["Juliano Exemplo", "Avô"],
      [],
      ["Luiz Exemplo", "irmãos"],
    ]).filter(({ line }) => line !== 13);
    const keys = new Map(
      rows
        .filter(({ sourceName, line }) => sourceName && line !== 9)
        .map(({ line }) => [line, String(line)]),
    );

    expect(proposeClanSiblingBlocks(rows, keys)).toEqual([]);
  });
});
