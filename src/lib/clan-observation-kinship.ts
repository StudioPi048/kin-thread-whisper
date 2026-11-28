export type ClanObservationPerson = {
  key: string;
  name: string;
  role?: string | null;
  line?: number;
  notes?: string | null;
  isProband?: boolean;
};

export type ClanObservationKinship = {
  fromKey: string;
  toKey: string;
  type: "parent" | "sibling" | "union";
  kind?: string;
  evidence: { personKey: string; line?: number; text: string; start: number; end: number };
};

type Phrase = Pick<ClanObservationKinship, "type" | "kind"> & { invert?: boolean };
type Span = { start: number; end: number };
type Token = Span & { word: string };
type Mention = Span & { key: string };
type Alias = { words: string[]; owners: Set<string> };

const nameSeparator = /^[\t '’\u00a0-]+$/u;
const nameParticle = /^(?:d|da|de|do|das|dos)$/;
const clauseAfterName =
  /^(?:e|foi|era|sao|foram|eram|se|conta|contou|diz|disse|relata|relatou|recorda|lembra|casou|adotou|adotara|teve|reconheceu|tiveram|tem)$/;

const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const tokens = (text: string): Token[] =>
  [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((match) => ({
    word: fold(match[0]),
    start: match.index,
    end: match.index + match[0].length,
  }));

function indexNames(people: readonly ClanObservationPerson[]) {
  const byAlias = new Map<string, Alias>();
  const add = (words: string[], owner: string) => {
    const key = words.join(" ");
    const alias = byAlias.get(key) ?? { words, owners: new Set<string>() };
    alias.owners.add(owner);
    byAlias.set(key, alias);
  };
  for (const person of people) {
    const words = tokens(person.name).map(({ word }) => word);
    if (!words.length) continue;
    add(words, person.key);
    if (words.length > 1 && words[0].length >= 3) add([words[0]], person.key);
  }
  const byStart = new Map<string, Alias[]>();
  for (const alias of byAlias.values()) {
    const candidates = byStart.get(alias.words[0]) ?? [];
    candidates.push(alias);
    byStart.set(alias.words[0], candidates);
  }
  for (const candidates of byStart.values())
    candidates.sort((left, right) => right.words.length - left.words.length);
  return byStart;
}

function surnameContinuation(text: string, words: readonly Token[], last: number): number {
  let end = last;
  const joined = (index: number) =>
    words[index] && nameSeparator.test(text.slice(words[index - 1].end, words[index].start));
  for (let next = last + 1; joined(next); next++) {
    while (joined(next) && nameParticle.test(words[next].word)) next++;
    if (!joined(next)) break;
    const { word, start } = words[next];
    if (clauseAfterName.test(word) || !/^\p{Lu}/u.test(text.slice(start))) break;
    end = next;
  }
  return end;
}

function findMentions(text: string, index: ReadonlyMap<string, Alias[]>): Mention[] {
  const words = tokens(text);
  const mentions: Mention[] = [];
  for (let i = 0; i < words.length; i++) {
    const start = words[i].start;
    const alias = index.get(words[i].word)?.find(({ words: names }) =>
      names.every((name, offset) => {
        const word = words[i + offset];
        return (
          word?.word === name &&
          (offset === 0 || nameSeparator.test(text.slice(words[i + offset - 1].end, word.start)))
        );
      }),
    );
    if (!alias) continue;
    i += alias.words.length - 1;
    const expandedName = surnameContinuation(text, words, i);
    if (expandedName !== i) {
      i = expandedName;
      continue;
    }
    // A homonymous full mention cannot be resolved through its first name.
    if (alias.owners.size !== 1) continue;
    if (alias.words.length === 1 && !/^\p{Lu}/u.test(text.slice(start))) continue;
    const [key] = alias.owners;
    mentions.push({ key, start, end: words[i].end });
  }
  return mentions;
}

function sentences(text: string): Span[] {
  const spans: Span[] = [];
  let start = 0;
  let parentheses = 0;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (character === "(") parentheses++;
    if (character === ")") parentheses = Math.max(0, parentheses - 1);
    if (character === "\r" || character === "\n" || (!parentheses && /[.!?;]/.test(character))) {
      if (i > start) spans.push({ start, end: character === "?" ? i + 1 : i });
      start = i + 1;
      parentheses = 0;
    }
  }
  if (text.length > start) spans.push({ start, end: text.length });
  return spans;
}

const role = "(pai|mae|filh[oa]|irmao|irma|conjuge|marido|esposa|companheir[oa])";
const quality = "(?: (biologic[oa]|adotiv[oa]|consanguine[oa]|de sangue|de criacao))?";
const byRelationship = new RegExp(
  `^(?:[,(:] *)?(?:(?:e|foi|era) )?(?:[oa] )?${role}${quality} (?:de|do|da)(?: [oa])?$`,
);
const byReporting = new RegExp(
  `^(?:conta|contou|diz|disse|relata|relatou|recorda|lembra) que (?:o |a )?se[ua] ${role}${quality}(?: (?:era|e|foi)|\\s*[,:(])?$`,
);
const byLeadingRole = new RegExp(`^(?:o |a )?${role}${quality} (?:de|do|da)(?: [oa])?$`);
const byHeading = new RegExp(`^(?:genitor(?:a)?|${role}${quality})\\s*:\\s*$`);
const byMarriage =
  /^(?:(?:se )?casou(?:[ -]se)?|era casad[oa]|foi casad[oa]|e casad[oa]) com(?: [oa])?$/;
const byAdoption = /^(?:adotou|adotara)(?: [oa])?$/;
const byNamedChild = /^(?:teve|reconheceu) (?:como |um |uma )?filh[oa]\s*[,:(]?$/;
const coupleAreParents =
  /^(?:sao|foram|eram) (?:os )?pais(?: (biologicos|adotivos))? (?:de|do|da)(?: [oa])?$/;
const coupleHadChildren = /^(?:tiveram|tem) (?:os |as )?filh[oa]s?\s*:?$/;
const pairAreChildren =
  /^\(?\s*(?:(?:sao|foram|eram) )?filh[oa]s(?: (biologic[oa]s|adotiv[oa]s))? (?:de|do|da)(?: [oa])?$/;
const pairAreSiblings =
  /^(?:sao|foram|eram) irm(?:aos|as)(?: (biologic[oa]s|adotiv[oa]s|consanguine[oa]s|de sangue))?$/;
const pairAreMarried = /^(?:se casaram|(?:sao|foram|eram) casad[oa]s)$/;
const listConjunction = /^,?\s*e(?: (?:de|da|do))?(?: [oa])?$/;
const uncertain =
  /\b(?:nao|nunca|talvez|possivelmente|provavelmente|supost[oa]|hipotese|suspeit\w*|duvida|poderia|seria|parece|aparentemente|acredita|imagina|pode (?:ser|ter)|dizem que|e possivel)\b|^se\b/;

function parseRole(relation: string, descriptor = ""): Phrase {
  const blood = /^(biologic|consanguine)|^de sangue/.test(descriptor);
  const adoptive = /^adotiv/.test(descriptor);
  if (/^irma/.test(relation))
    return { type: "sibling", kind: blood ? "biological" : adoptive ? "adoptive" : undefined };
  if (/^(conjuge|marido|esposa|companheir[oa])$/.test(relation)) return { type: "union" };
  return {
    type: "parent",
    kind: blood
      ? "biological"
      : adoptive
        ? "adoptive"
        : /^de criacao$/.test(descriptor)
          ? "foster"
          : undefined,
    invert: /^filh/.test(relation),
  };
}

/**
 * Extracts review candidates with a named, unambiguous endpoint on each side.
 * The whole sheet is indexed first, independently from row order. Words outside
 * the supported constructions stay in the observations for human review.
 */
export function extractClanObservationKinship(
  people: readonly ClanObservationPerson[],
): ClanObservationKinship[] {
  const index = indexNames(people);
  const results: ClanObservationKinship[] = [];
  for (const person of people) {
    const notes = person.notes;
    if (!notes?.trim()) continue;
    for (const sentence of sentences(notes)) {
      const text = notes.slice(sentence.start, sentence.end);
      const normalized = fold(text);
      if (!normalized || normalized.endsWith("?") || uncertain.test(normalized)) continue;
      const mentions = findMentions(text, index);
      const first = mentions[0];
      if (!first) continue;
      const between = (left: Mention, right: Mention) => fold(text.slice(left.end, right.start));
      const tailAfter = (mention: Mention) => fold(text.slice(mention.end));
      const add = (fromKey: string, toKey: string, phrase: Phrase, start: number, end: number) => {
        if (fromKey === toKey) return;
        const excerpt = text.slice(start, end);
        if (phrase.invert) [fromKey, toKey] = [toKey, fromKey];
        results.push({
          fromKey,
          toKey,
          type: phrase.type,
          ...(phrase.kind ? { kind: phrase.kind } : {}),
          evidence: {
            personKey: person.key,
            line: person.line,
            text: excerpt,
            start: sentence.start + start,
            end: sentence.start + end,
          },
        });
      };

      const prefix = fold(text.slice(0, first.start));
      const heading = byHeading.exec(prefix);
      if (heading && /^\)?$/.test(tailAfter(first))) {
        // A standalone note field such as “Pai: Nome” uses the row as subject.
        const phrase = parseRole(heading[1] ?? "pai", heading[2]);
        add(first.key, person.key, phrase, 0, first.end);
      }
      const second = mentions[1];
      const leading = byLeadingRole.exec(prefix);
      if (leading && second && /^(?:[,:]|(?:e|foi|era)(?: [oa])?)$/.test(between(first, second)))
        add(second.key, first.key, parseRole(leading[1], leading[2]), 0, second.end);

      for (let i = 0; i < mentions.length; i++) {
        const subject = mentions[i];
        const object = mentions[i + 1];
        if (object) {
          const gap = between(subject, object);
          const reported = byReporting.exec(gap);
          const explicit = byRelationship.exec(gap);
          if (reported) {
            add(
              object.key,
              subject.key,
              parseRole(reported[1], reported[2]),
              subject.start,
              object.end,
            );
          } else if (explicit) {
            const phrase = parseRole(explicit[1], explicit[2]);
            add(subject.key, object.key, phrase, subject.start, object.end);
            // A second named endpoint is accepted only in a complete list.
            const next = mentions[i + 2];
            if (
              next &&
              listConjunction.test(between(object, next)) &&
              /^[),]*$/.test(tailAfter(next))
            )
              add(subject.key, next.key, phrase, subject.start, next.end);
          } else if (byMarriage.test(gap)) {
            add(
              subject.key,
              object.key,
              { type: "union", kind: "marriage" },
              subject.start,
              object.end,
            );
          } else if (byAdoption.test(gap)) {
            add(
              subject.key,
              object.key,
              { type: "parent", kind: "adoptive" },
              subject.start,
              object.end,
            );
          } else if (byNamedChild.test(gap)) {
            add(subject.key, object.key, { type: "parent" }, subject.start, object.end);
          } else if (listConjunction.test(gap)) {
            const ending = tailAfter(object);
            const siblings = pairAreSiblings.exec(ending);
            if (siblings) {
              add(
                subject.key,
                object.key,
                parseRole("irma", siblings[1]),
                subject.start,
                text.length,
              );
              continue;
            }
            if (pairAreMarried.test(ending)) {
              add(
                subject.key,
                object.key,
                { type: "union", kind: "marriage" },
                subject.start,
                text.length,
              );
              continue;
            }
            const child = mentions[i + 2];
            if (!child) continue;
            const statement = between(object, child);
            const children = pairAreChildren.exec(statement);
            if (children) {
              const phrase = parseRole("pai", children[1]);
              add(child.key, subject.key, phrase, subject.start, child.end);
              add(child.key, object.key, phrase, subject.start, child.end);
              continue;
            }
            const parents = coupleAreParents.exec(statement);
            if (!parents && !coupleHadChildren.test(statement)) continue;
            const phrase = parseRole("pai", parents?.[1]?.replace(/s$/, ""));
            add(subject.key, child.key, phrase, subject.start, child.end);
            add(object.key, child.key, phrase, subject.start, child.end);
            const otherChild = mentions[i + 3];
            if (
              otherChild &&
              listConjunction.test(between(child, otherChild)) &&
              /^[),]*$/.test(tailAfter(otherChild))
            ) {
              add(subject.key, otherChild.key, phrase, subject.start, otherChild.end);
              add(object.key, otherChild.key, phrase, subject.start, otherChild.end);
            }
          }
        }

        // In a parent's notes, an explicit apposition and the matching first-
        // person parental anchor in the same sentence can be reviewed together.
        const ownerRole = fold(person.role ?? "");
        const relative =
          ownerRole === "mae" ? /\bminha mae\b/i : ownerRole === "pai" ? /\bmeu pai\b/i : null;
        const apposition = /^\s*\(\s*filh[oa]\s+mais\s+(?:nov[oa]|velh[oa])\s*\)/iu.exec(
          text.slice(subject.end),
        );
        // A preceding named speaker can change whom “minha mãe” refers to.
        if (!apposition || !relative || i > 0) continue;
        const following = text.slice(subject.end + apposition[0].length);
        // Keep the original string and its offsets, including accents.
        const explicitAnchor = /\b(?:minha\s+m[ãa]e|meu\s+pai)\b/iu.exec(following);
        if (!explicitAnchor || !relative.test(fold(explicitAnchor[0]))) continue;
        const end =
          subject.end + apposition[0].length + explicitAnchor.index + explicitAnchor[0].length;
        add(person.key, subject.key, { type: "parent" }, subject.start, end);
      }
    }
  }
  return results;
}
