/**
 * Importação da planilha do clã: mapeamento de colunas, prévia, erros por
 * linha e duplicidades. Puro (sem rede) — a gravação é feita pela RPC
 * transacional `import_genogram_persons`.
 */
import { smartNormalizeRelationship } from "@/lib/relationship-normalizer";

export function inferGenderFromRelationship(
  relationship?: string,
): "masculino" | "feminino" | undefined {
  const role = relationship
    ?.trim()
    .toLowerCase()
    .replace(/^mei[oa][- ]/, "")
    .split(/[\s-]+/)[0];
  if (!role) return undefined;
  if (["pai", "avô", "bisavô", "trisavô", "tio", "irmão", "irmao", "filho"].includes(role))
    return "masculino";
  if (["mãe", "mae", "avó", "bisavó", "trisavó", "tia", "irmã", "irma", "filha"].includes(role))
    return "feminino";
  return undefined;
}

export const MIN_YEAR = 1700;
export const maxYear = () => new Date().getFullYear() + 1;

export type ParsedDate =
  | { kind: "empty" }
  | { kind: "exact"; iso: string }
  /** Data incompleta (só ano, DD/MM, MM/AAAA): NUNCA vira data exata. */
  | { kind: "partial"; raw: string; label: string }
  | { kind: "invalid"; raw: string; reason: string };

const yearOk = (y: number) => Number.isInteger(y) && y >= MIN_YEAR && y <= maxYear();

export function parseDateField(d?: string): ParsedDate {
  const val = String(d ?? "").trim();
  if (!val) return { kind: "empty" };
  const bad = (reason: string): ParsedDate => ({ kind: "invalid", raw: val, reason });

  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    if (!yearOk(Number(val.slice(0, 4)))) return bad(`ano fora de ${MIN_YEAR}–${maxYear()}`);
    return isValidYMD(val) ? { kind: "exact", iso: val } : bad("dia ou mês inexistente");
  }
  if (/^\d{4}$/.test(val)) {
    return yearOk(Number(val))
      ? { kind: "partial", raw: val, label: "só o ano" }
      : bad(`ano fora de ${MIN_YEAR}–${maxYear()}`);
  }
  const interval = /^(\d{4})\s*(?:[–—-]|a)\s*(\d{4})$/i.exec(val);
  if (interval) {
    const start = Number(interval[1]);
    const end = Number(interval[2]);
    return yearOk(start) && yearOk(end) && end >= start
      ? { kind: "partial", raw: `${start}–${end}`, label: "intervalo de anos" }
      : bad("intervalo de anos inválido");
  }
  const parts = val
    .split(/[/\\\-. \t]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length || !parts.every((p) => /^\d+$/.test(p))) return bad("formato não reconhecido");

  if (parts.length === 2) {
    const [p1, p2] = parts;
    if (p2.length === 4) {
      const m = Number(p1);
      if (m < 1 || m > 12) return bad("mês inexistente");
      return yearOk(Number(p2))
        ? { kind: "partial", raw: `${p1.padStart(2, "0")}/${p2}`, label: "mês e ano, sem dia" }
        : bad(`ano fora de ${MIN_YEAR}–${maxYear()}`);
    }
    const [dd, mm] = Number(p1) > 12 ? [p1, p2] : Number(p2) > 12 ? [p2, p1] : [p1, p2];
    // Valida dia/mês num ano bissexto qualquer só para checar existência; o ano NÃO é gravado.
    return isValidYMD(`2024-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`)
      ? {
          kind: "partial",
          raw: `${dd.padStart(2, "0")}/${mm.padStart(2, "0")}`,
          label: "dia e mês, sem ano",
        }
      : bad("dia ou mês inexistente");
  }
  if (parts.length !== 3) return bad("formato não reconhecido");

  let dd: string, mm: string, yy: string;
  const nums = parts.map(Number);
  if (parts[0].length === 4) [yy, mm, dd] = parts;
  else if (nums[0] > 12) [dd, mm, yy] = parts;
  else if (nums[1] > 12) [mm, dd, yy] = parts;
  else [dd, mm, yy] = parts; // ambíguo: padrão brasileiro DD/MM
  if (yy.length !== 4) return bad("ano precisa ter 4 dígitos");
  if (!yearOk(Number(yy))) return bad(`ano fora de ${MIN_YEAR}–${maxYear()}`);
  const iso = `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  return isValidYMD(iso) ? { kind: "exact", iso } : bad("dia ou mês inexistente");
}

/** Só datas completas e válidas; datas parciais retornam null (nunca inventa dia/mês/ano). */
export function parseDateString(d?: string): string | null {
  const r = parseDateField(d);
  return r.kind === "exact" ? r.iso : null;
}

export function isValidYMD(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const IMPORT_FIELDS = [
  { key: "full_name", label: "Nome", aliases: ["nome", "nome completo", "name"] },
  {
    key: "relationship",
    label: "Parentesco",
    aliases: ["parentesco", "vinculo", "vínculo", "relação", "relacao", "descrever o parentesco"],
  },
  {
    key: "birth",
    label: "Nascimento",
    aliases: ["nascimento", "data de nascimento", "data nascimento", "nasc", "nasceu"],
  },
  { key: "gestation", label: "Gestação", aliases: ["gestação", "tempo gestacional", "semanas"] },
  { key: "death", label: "Falecimento", aliases: ["morte", "data morte", "falecimento", "óbito"] },
  {
    key: "illnesses",
    label: "Enfermidades",
    aliases: ["enfermidades", "doenças", "doencas", "saúde"],
  },
  {
    key: "occupation",
    label: "Profissão",
    aliases: ["profissão", "profissões", "ocupação", "ocupações"],
  },
  { key: "vices", label: "Vícios", aliases: ["vícios", "vicios"] },
  { key: "temperament", label: "Temperamento", aliases: ["temperamento"] },
  { key: "order", label: "Ordem", aliases: ["ordem", "ordem de nascimento"] },
  {
    key: "notes",
    label: "Observações",
    aliases: ["obs", "observações", "observacoes", "notas", "observações sobre esta pessoa"],
  },
] as const;
export type FieldKey = (typeof IMPORT_FIELDS)[number]["key"];
export type Mapping = Partial<Record<FieldKey, number>>; // field -> índice da coluna

function decodeCsv(file: ArrayBuffer): string {
  const bytes = new Uint8Array(file);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(file);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(file);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(file);
  } catch {
    return new TextDecoder("windows-1252").decode(file);
  }
}

export type ClanSheet = { name: string; header: string[]; rows: string[][] };

/** Preserva texto e campos vazios no CSV; só datas tipadas do Excel viram ISO. */
export async function readClanWorkbook(file: ArrayBuffer, format: "csv" | "xlsx") {
  const XLSX = await import("xlsx");
  const workbook =
    format === "csv"
      ? XLSX.read(decodeCsv(file), { type: "string", raw: true })
      : XLSX.read(file, { type: "array", raw: true, cellNF: true });
  const sheets = workbook.SheetNames.map((name): ClanSheet => {
    const sheet = workbook.Sheets[name];
    const origin = XLSX.utils.decode_range(sheet["!ref"] ?? "A1").s;
    const [header = [], ...rows] = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: "",
      blankrows: true,
    });
    return {
      name,
      header: header.map((cell) => String(cell ?? "")),
      rows: rows.map((row, index) =>
        row.map((value, column) => {
          if (format === "xlsx" && typeof value === "number") {
            const address = XLSX.utils.encode_cell({
              r: origin.r + index + 1,
              c: origin.c + column,
            });
            const numberFormat = sheet[address]?.z;
            if (numberFormat && XLSX.SSF.is_date(numberFormat)) {
              const date = XLSX.SSF.parse_date_code(value, {
                date1904: workbook.Workbook?.WBProps?.date1904,
              });
              if (date) {
                return [date.y, date.m, date.d]
                  .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, "0"))
                  .join("-");
              }
            }
          }
          return String(value ?? "");
        }),
      ),
    };
  });
  if (!sheets.some((sheet) => sheet.header.some(Boolean) && sheet.rows.length)) {
    throw new Error("Arquivo vazio ou sem cabeçalho.");
  }
  return sheets;
}

export async function readClanFile(file: ArrayBuffer, format: "csv" | "xlsx") {
  const [sheet] = await readClanWorkbook(file, format);
  if (!sheet?.header.length || !sheet.rows.length)
    throw new Error("Arquivo vazio ou sem cabeçalho.");
  return { header: sheet.header, rows: sheet.rows };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Mapeia por nome de cabeçalho; sem cabeçalho reconhecido usa a ordem oficial de 11 colunas. */
export function autoMap(header: string[], useTemplateOrder = true): Mapping {
  const m: Mapping = {};
  header.forEach((h, i) => {
    const n = norm(h || "").replace(/^(observacoes sobre esta pessoa) \(.*$/, "$1");
    const f = IMPORT_FIELDS.find((x) => x.aliases.some((a) => norm(a) === n));
    if (f && m[f.key] === undefined) m[f.key] = i;
  });
  if (useTemplateOrder && Object.keys(m).length < 2)
    IMPORT_FIELDS.forEach((f, i) => (m[f.key] = i));
  return m;
}

export interface ImportRowResult {
  line: number; // linha no arquivo (1 = cabeçalho)
  status: "ok" | "error" | "duplicate" | "skip";
  messages: string[];
  record: ImportRecord | null;
  sourceRelationship?: string;
  sourceName?: string;
  sourceObservation?: string;
  sourceConsultante?: boolean;
}
export interface ImportRecord {
  full_name: string;
  relationship_to_proband: string | null;
  gender: string;
  birth_date: string | null;
  birth_date_partial?: string | null;
  gestational_weeks: string | null;
  death_date: string | null;
  death_date_partial?: string | null;
  is_deceased: boolean;
  health_conditions: string[];
  occupation: string | null;
  vices: string | null;
  temperament: string | null;
  birth_order: number | null;
  notes: string | null;
}

export function needsClanSiblingReference(relationship: string) {
  return /^(?:irmao|irma|irmaos|irmas|irma\(o\))(?: mais (?:velho|velha|novo|nova))?$/.test(
    norm(relationship),
  );
}

const birthOrderWords = [
  "primeiro",
  "segundo",
  "terceiro",
  "quarto",
  "quinto",
  "sexto",
  "setimo",
  "oitavo",
  "nono",
  "decimo",
];

function parseBirthOrder(value: string): number | null {
  const ordinal = value.match(/^([1-9]\d{0,2})(?:\s*[ºª])?$/);
  if (ordinal) return Number(ordinal[1]);

  const word = norm(value)
    .replace(/ filh[oa]$/, "")
    .replace(/a$/, "o");
  if (word === "primogenito") return 1;
  const index = birthOrderWords.indexOf(word);
  return index < 0 ? null : index + 1;
}

export function analyzeImport(
  rows: string[][],
  mapping: Mapping,
  existing: { full_name: string; birth_date: string | null }[] = [],
): ImportRowResult[] {
  return analyzeClanRows(rows, mapping, existing, false);
}

export function isOfficialClanSheet(sheet: ClanSheet) {
  return (
    autoMap(sheet.header, false).full_name !== undefined &&
    sheet.header.some((header) => norm(header) === "descrever o parentesco")
  );
}

export function analyzeOfficialClanImport(sheet: ClanSheet): ImportRowResult[] {
  return analyzeClanRows(sheet.rows, autoMap(sheet.header, false), [], true);
}

function analyzeClanRows(
  rows: string[][],
  mapping: Mapping,
  existing: { full_name: string; birth_date: string | null }[],
  official: boolean,
): ImportRowResult[] {
  const get = (r: string[], k: FieldKey) => {
    const i = mapping[k];
    return i === undefined ? "" : String(r[i] ?? "").trim();
  };
  const key = (name: string, birth: string | null) => `${norm(name)}|${birth ?? ""}`;
  const seen = new Set(existing.map((e) => key(e.full_name, e.birth_date)));
  return rows.map((r, idx) => {
    const line = idx + 2;
    const messages: string[] = [];
    if (r.every((c) => !String(c ?? "").trim()))
      return { line, status: "skip", messages: ["Linha vazia"], record: null };

    const rawRelationship = get(r, "relationship");
    const name = get(r, "full_name");
    const rawObservation = get(r, "notes");
    const source = official
      ? { sourceRelationship: rawRelationship, sourceName: name, sourceObservation: rawObservation }
      : {};
    const ambiguousSibling =
      needsClanSiblingReference(rawRelationship) &&
      (official || norm(rawRelationship) !== "irma(o)");
    const rel =
      ambiguousSibling && !official
        ? `${rawRelationship} (referência não informada)`
        : rawRelationship;
    const relCanonical = rel ? smartNormalizeRelationship(rel) : null;
    if (relCanonical === "Consulente")
      return {
        ...source,
        ...(official ? { sourceConsultante: true } : {}),
        line,
        status: "skip",
        messages: ["Cliente vem do cadastro — linha ignorada"],
        record: null,
      };

    if (
      official &&
      !name &&
      rawRelationship &&
      r.every((cell, column) => column === mapping.relationship || !String(cell ?? "").trim())
    )
      return {
        ...source,
        line,
        status: "skip",
        messages: [
          "Espaço reservado para um familiar. Preencha o nome quando houver identificação.",
        ],
        record: null,
      };
    if (!name) messages.push("Nome obrigatório");

    const birthRaw = get(r, "birth");
    const deathRaw = get(r, "death");
    const deathFlag = /^(sim|x|falecid[oa])$/i.test(deathRaw);
    const birthP = parseDateField(birthRaw);
    const deathP = deathFlag ? ({ kind: "empty" } as ParsedDate) : parseDateField(deathRaw);
    let birth = birthP.kind === "exact" ? birthP.iso : null;
    let death = deathP.kind === "exact" ? deathP.iso : null;
    const dateConflict = !!(birth && death && birth > death);
    const orderRaw = get(r, "order");
    const birthOrder = parseBirthOrder(orderRaw);

    const warnings: string[] = [];
    const sourceNotes: string[] = [];
    const preserveForReview = (warning: string, source: string) => {
      if (official) {
        warnings.push(warning);
        sourceNotes.push(`[Importação] ${source}`);
      } else messages.push(warning);
    };
    if (birthP.kind === "invalid")
      preserveForReview(
        `Nascimento inválido: "${birthRaw}" (${birthP.reason})`,
        `Nascimento a conferir: "${birthRaw}"`,
      );
    if (deathP.kind === "invalid")
      preserveForReview(
        `Falecimento inválido: "${deathRaw}" (${deathP.reason})`,
        `Falecimento a conferir: "${deathRaw}"`,
      );
    if (dateConflict) {
      preserveForReview(
        "Falecimento anterior ao nascimento",
        `Datas a conferir: nascimento "${birthRaw}" e falecimento "${deathRaw}"`,
      );
      if (official) birth = death = null;
    }
    if (orderRaw && birthOrder === null)
      preserveForReview(
        official
          ? `Ordem de nascimento preservada em observações: "${orderRaw}"`
          : `Ordem deve ser inteiro positivo: "${orderRaw}"`,
        `Ordem de nascimento informada: "${orderRaw}"`,
      );
    if (ambiguousSibling)
      warnings.push(
        "Irmão de quem? Indique a pessoa de referência ou registre a filiação no mapa.",
      );
    if (birthP.kind === "partial") {
      warnings.push(
        `Nascimento parcial ("${birthP.raw}", ${birthP.label}): preservado com a precisão informada`,
      );
      sourceNotes.push(
        `[Importação] Nascimento informado: "${birthP.raw}" (${birthP.label}; não gravado como data exata)`,
      );
    }
    if (deathP.kind === "partial") {
      warnings.push(
        `Falecimento parcial ("${deathP.raw}", ${deathP.label}): preservado com a precisão informada`,
      );
      sourceNotes.push(
        `[Importação] Falecimento informado: "${deathP.raw}" (${deathP.label}; não gravado como data exata)`,
      );
    }

    if (messages.length)
      return {
        ...source,
        line,
        status: "error",
        messages,
        record: null,
      };

    const k = key(name, birth);
    const dup = seen.has(k);
    seen.add(k);
    const record: ImportRecord = {
      full_name: name,
      relationship_to_proband: rel || null,
      gender: inferGenderFromRelationship(relCanonical ?? "") || "desconhecido",
      birth_date: birth,
      ...(birthP.kind === "partial" ? { birth_date_partial: birthP.raw } : {}),
      gestational_weeks: get(r, "gestation") || null,
      death_date: death,
      ...(deathP.kind === "partial" ? { death_date_partial: deathP.raw } : {}),
      is_deceased: official ? deathFlag || !!death || deathP.kind === "partial" : !!deathRaw,
      health_conditions: get(r, "illnesses")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
      occupation: get(r, "occupation") || null,
      vices: get(r, "vices") || null,
      temperament: get(r, "temperament") || null,
      birth_order: birthOrder,
      notes: [rawObservation, ...sourceNotes].filter(Boolean).join("\n") || null,
    };
    if (dup)
      return {
        ...source,
        line,
        status: "duplicate",
        messages: ["Possível duplicidade (mesmo nome e nascimento)", ...warnings],
        record,
      };
    return { ...source, line, status: "ok", messages: warnings, record };
  });
}
