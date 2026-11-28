import { invalidateCase } from "@/lib/clinical-intel";
import { parseDateString } from "@/lib/clan-import";
import { parseClanVitalDate } from "@/lib/clan-workbook";
import { formatByPrecision, precisionOf } from "@/lib/timeline";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Plus, X, User, HeartCrack } from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import {
  genogramGenderOptions,
  estimateConceptionDate,
  findNearbyLosses,
  formatDateBR,
  relationshipQualifiers,
} from "@/lib/genogram";
import { personLifeEvents, type LifeEvent } from "@/lib/patterns";
import { RelationshipCombobox } from "./relationship-combobox";
import type { Database } from "@/integrations/supabase/types";
import type { ParentageVersion } from "@/lib/parentage-review";
import { editGenogram } from "./genogram-integrity";

type PersonRow = Database["public"]["Tables"]["genogram_persons"]["Row"];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: string;
  editing?: PersonRow | null;
  defaultPosition?: { x: number; y: number };
  defaultRelationship?: string;
  defaultGender?: string;
  onCreated?: (id: string) => void;
  onChooseExistingParent?: () => void;
  quickLink?: {
    targetId: string;
    targetName: string;
    direction: "parent" | "child" | "sibling";
    parents: { id: string; name: string }[];
    expected: ParentageVersion[];
  };
  allPersons?: PersonRow[];
}

interface FormState {
  full_name: string;
  preferred_name: string;
  gender: string;
  birth_date: string;
  death_date: string;
  is_deceased: boolean;
  is_proband: boolean;
  occupation: string;
  cause_of_death: string;
  health_conditions: string[];
  life_events: LifeEvent[];
  notes: string;
  relationship_to_proband: string;
}

const empty: FormState = {
  full_name: "",
  preferred_name: "",
  gender: "desconhecido",
  birth_date: "",
  death_date: "",
  is_deceased: false,
  is_proband: false,
  occupation: "",
  cause_of_death: "",
  health_conditions: [],
  life_events: [],
  notes: "",
  relationship_to_proband: "",
};

function comparableName(name: string) {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function PersonFormDialog({
  open,
  onOpenChange,
  clientId,
  editing,
  defaultPosition,
  defaultRelationship,
  defaultGender,
  onCreated,
  onChooseExistingParent,
  quickLink,
  allPersons = [],
}: Props) {
  const qc = useQueryClient();
  const [v, setV] = useState<FormState>(empty);
  const [conditionInput, setConditionInput] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventType, setEventType] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [linkKind, setLinkKind] = useState("unknown");
  const [linkedCreation, setLinkedCreation] = useState(true);
  const [replaces, setReplaces] = useState("");
  const [confirmedHomonym, setConfirmedHomonym] = useState(false);
  const creatingParent = !editing && quickLink?.direction === "parent";
  const enteredName = comparableName(v.full_name);
  const matchingPeople =
    creatingParent && enteredName
      ? allPersons.filter((person) => comparableName(person.full_name) === enteredName)
      : [];
  const needsHomonymConfirmation = matchingPeople.length > 0 && !confirmedHomonym;
  const needsReplacement = quickLink?.direction === "parent" && quickLink.parents.length >= 2;
  const fromClient = editing?.is_proband === true;

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setV({
        full_name: editing.full_name,
        preferred_name: editing.preferred_name ?? "",
        gender: editing.gender ?? "desconhecido",
        birth_date: editing.birth_date ?? editing.birth_date_partial ?? "",
        death_date: editing.death_date ?? editing.death_date_partial ?? "",
        is_deceased: editing.is_deceased,
        is_proband: editing.is_proband,
        occupation: editing.occupation ?? "",
        cause_of_death: editing.cause_of_death ?? "",
        health_conditions: editing.health_conditions ?? [],
        life_events: personLifeEvents(editing),
        notes: editing.notes ?? "",
        relationship_to_proband: editing.relationship_to_proband ?? "",
      });
    } else {
      setV({
        ...empty,
        gender: defaultGender ?? empty.gender,
        relationship_to_proband: defaultRelationship ?? "",
      });
    }
    setConditionInput("");
    setEventDate("");
    setEventType("");
    setEventDesc("");
    setLinkKind("unknown");
    setLinkedCreation(true);
    setReplaces("");
    setConfirmedHomonym(false);
  }, [open, editing, defaultRelationship, defaultGender]);

  const mutation = useMutation({
    mutationFn: async (form: FormState) => {
      if (!fromClient && !form.full_name.trim()) throw new Error("Nome é obrigatório.");
      const birth = parseClanVitalDate("birth_date", form.birth_date);
      const death = parseClanVitalDate("death_date", form.death_date);
      if (birth.birth_date && death.death_date && death.death_date < birth.birth_date) {
        throw new Error("O falecimento deve ser na data do nascimento ou depois.");
      }
      const identity = {
        full_name: form.full_name.trim(),
        preferred_name: form.preferred_name.trim() || null,
        gender: form.gender || null,
        ...birth,
      };
      const isDeceased = form.is_deceased || Boolean(death.death_date || death.death_date_partial);
      const payload = {
        client_id: clientId,
        ...death,
        is_deceased: isDeceased,
        is_proband: form.is_proband,
        occupation: form.occupation.trim() || null,
        cause_of_death: isDeceased ? form.cause_of_death.trim() || null : null,
        health_conditions: form.health_conditions,
        life_events:
          form.life_events as unknown as Database["public"]["Tables"]["genogram_persons"]["Insert"]["life_events"],
        notes: form.notes.trim() || null,
        relationship_to_proband: form.is_proband
          ? "Consulente"
          : form.relationship_to_proband.trim() || null,
      };
      if (editing) {
        const desired = fromClient ? payload : { ...payload, ...identity };
        const patch = Object.fromEntries(
          Object.entries(desired).filter(
            ([key, value]) =>
              JSON.stringify(value) !== JSON.stringify(editing[key as keyof PersonRow]),
          ),
        ) as Partial<typeof desired>;
        if (JSON.stringify(form.life_events) === JSON.stringify(personLifeEvents(editing)))
          delete patch.life_events;
        if (!Object.keys(patch).length) return null;
        const { data, error } = await supabase
          .from("genogram_persons")
          .update(patch)
          .eq("id", editing.id)
          .eq("client_id", clientId)
          .eq("updated_at", editing.updated_at)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data)
          throw new Error(
            "A ficha mudou ou foi removida em outra aba. Suas alterações continuam abertas para conferência.",
          );
        return null;
      } else {
        if (quickLink && linkedCreation) {
          if (needsReplacement && !replaces)
            throw new Error("Escolha qual vínculo parental será substituído.");
          return editGenogram("create_genogram_relative", {
            _client_id: clientId,
            _person: { ...payload, ...identity },
            _target_id: quickLink.targetId,
            _direction: quickLink.direction,
            _kind: linkKind,
            ...(quickLink.direction === "parent" ? { _expected: quickLink.expected } : {}),
            ...(replaces ? { _replaces: replaces } : {}),
          });
        }
        const { data, error } = await supabase
          .from("genogram_persons")
          .insert({
            ...payload,
            ...identity,
            ...(quickLink ? { relationship_to_proband: null } : {}),
            position_x: defaultPosition?.x ?? 0,
            position_y: defaultPosition?.y ?? 0,
          })
          .select("id")
          .single();
        if (error) throw error;
        return data.id;
      }
    },
    onSuccess: async (createdId) => {
      await invalidateCase(qc, clientId);
      toast.success(editing ? "Dossiê salvo." : "Pessoa adicionada.");
      onOpenChange(false);
      if (createdId) onCreated?.(createdId);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });

  function set<K extends keyof FormState>(k: K, val: FormState[K]) {
    setV((p) => ({ ...p, [k]: val }));
  }

  function addCondition() {
    const c = conditionInput.trim();
    if (!c) return;
    if (v.health_conditions.includes(c)) {
      setConditionInput("");
      return;
    }
    set("health_conditions", [...v.health_conditions, c]);
    setConditionInput("");
  }

  function removeCondition(c: string) {
    set(
      "health_conditions",
      v.health_conditions.filter((x) => x !== c),
    );
  }

  function addEvent() {
    if (!eventDesc.trim()) return;
    const date = eventDate.trim();
    if (date && precisionOf(date) === "unknown") {
      toast.error("Informe ano, ano e mês, uma data completa ou dia e mês.");
      return;
    }
    set("life_events", [
      ...v.life_events,
      { date, type: eventType.trim() || undefined, description: eventDesc.trim() },
    ]);
    setEventDate("");
    setEventType("");
    setEventDesc("");
  }

  function removeEvent(i: number) {
    set(
      "life_events",
      v.life_events.filter((_, idx) => idx !== i),
    );
  }

  // Concepção estimada (nasc. - 9 meses) e checagem de "filho de substituição":
  // nascimento caindo até ~9 meses depois do falecimento de outro membro do clã.
  const exactBirth = parseDateString(v.birth_date);
  const conceptionDate = estimateConceptionDate(exactBirth);
  const nearbyLosses = findNearbyLosses(exactBirth, editing?.id ?? "", allPersons);

  // Visual header: initials
  const initials = v.full_name
    ? v.full_name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((n) => n[0])
        .join("")
        .toUpperCase()
    : "?";

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (!next) mutation.reset();
        onOpenChange(next);
      }}
    >
      {/* Editorial width: sm:max-w-2xl */}
      <SheetContent
        side="right"
        className="flex flex-col gap-0 p-0 sm:max-w-xl w-full border-l-0 shadow-2xl rounded-l-3xl overflow-hidden"
      >
        {/* Header Magazine Style */}
        <div className="bg-forest-soft px-8 py-10 relative shrink-0 border-b border-forest/10">
          <span className="section-number absolute right-4 top-4 opacity-5 text-forest">
            {initials}
          </span>
          <SheetHeader className="relative z-10">
            <div className="flex items-center gap-4 mb-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-2xl font-serif font-bold text-forest shadow-sm">
                {initials}
              </div>
              <div>
                <p className="text-[14px] font-bold uppercase tracking-[0.3em] text-forest">
                  Dossiê
                </p>
                <SheetTitle className="font-serif text-3xl font-bold text-forest">
                  {editing
                    ? "Editar pessoa"
                    : creatingParent
                      ? "Cadastrar novo genitor"
                      : quickLink
                        ? "Adicionar parente"
                        : "Adicionar pessoa"}
                </SheetTitle>
              </div>
            </div>
            {!v.is_proband && v.relationship_to_proband && (
              <span className="mt-2 inline-block rounded-full bg-forest/10 px-3 py-1 text-sm font-bold uppercase tracking-wider text-forest">
                Contexto: {v.relationship_to_proband}
              </span>
            )}
            <SheetDescription className="mt-2 font-sans text-[16px] text-forest/70">
              Preencha os dados do {editing ? "dossiê selecionado" : "novo integrante da árvore"}.
            </SheetDescription>
          </SheetHeader>
        </div>

        {/* Scrollable Form Body */}
        <ScrollArea className="flex-1 bg-background px-8 py-6">
          <form
            id="person-form"
            className="space-y-8 pb-8"
            onSubmit={(e) => {
              e.preventDefault();
              if (mutation.isPending || needsHomonymConfirmation) return;
              mutation.mutate(v);
            }}
          >
            <fieldset disabled={mutation.isPending} className="space-y-8">
              {quickLink && (
                <fieldset className="space-y-3 border-b border-border pb-5">
                  <legend className="font-semibold">Vínculo com {quickLink.targetName}</legend>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <Checkbox
                      checked={linkedCreation}
                      onCheckedChange={(checked) => setLinkedCreation(checked === true)}
                    />
                    Criar pessoa e vínculo juntos
                  </label>
                  {linkedCreation && (
                    <>
                      <Field
                        label={
                          quickLink.direction === "sibling"
                            ? "Natureza da irmandade"
                            : "Natureza da filiação"
                        }
                        id="quick-link-nature"
                      >
                        <Select value={linkKind} onValueChange={setLinkKind}>
                          <SelectTrigger id="quick-link-nature">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unknown">Natureza por confirmar</SelectItem>
                            {relationshipQualifiers[
                              quickLink.direction === "sibling" ? "sibling" : "parent"
                            ].map(({ value, label }) => (
                              <SelectItem key={value} value={value}>
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                      {needsReplacement && (
                        <Field label="Genitor que será substituído" id="quick-link-replaces">
                          <Select value={replaces} onValueChange={setReplaces}>
                            <SelectTrigger id="quick-link-replaces">
                              <SelectValue placeholder="Escolher genitor" />
                            </SelectTrigger>
                            <SelectContent>
                              {quickLink.parents.map(({ id, name }) => (
                                <SelectItem key={id} value={id}>
                                  {name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>
                      )}
                    </>
                  )}
                </fieldset>
              )}
              {/* Identidade */}
              <div className="space-y-4">
                <h3 className="font-serif text-xl font-bold text-primary border-b border-border pb-2">
                  Identidade
                </h3>
                {fromClient && (
                  <p className="text-[14px] text-muted-foreground">
                    Nome, apelido, gênero e nascimento da pessoa consultante são editados no
                    cadastro do dossiê.
                  </p>
                )}
                <Row>
                  <Field label="Nome completo *" id="full_name">
                    <Input
                      id="full_name"
                      required={!fromClient}
                      readOnly={fromClient}
                      autoFocus
                      value={v.full_name}
                      onChange={(e) => {
                        set("full_name", e.target.value);
                        setConfirmedHomonym(false);
                      }}
                    />
                  </Field>
                  <Field label="Apelido" id="preferred_name">
                    <Input
                      id="preferred_name"
                      readOnly={fromClient}
                      value={v.preferred_name}
                      onChange={(e) => set("preferred_name", e.target.value)}
                    />
                  </Field>
                </Row>
                {matchingPeople.length > 0 && (
                  <div className="space-y-2 rounded-md border border-border bg-card p-4 text-sm">
                    <p role="status" className="font-medium">
                      Já existe uma ficha com esse nome.
                    </p>
                    <ul className="space-y-1 text-muted-foreground">
                      {matchingPeople.map((person) => (
                        <li key={person.id}>
                          {[
                            person.full_name,
                            person.relationship_to_proband,
                            formatDateBR(person.birth_date) || person.birth_date_partial,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </li>
                      ))}
                    </ul>
                    {onChooseExistingParent && (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        onClick={() => {
                          mutation.reset();
                          onOpenChange(false);
                          onChooseExistingParent();
                        }}
                      >
                        Vincular pais existentes
                      </Button>
                    )}
                    <label className="flex min-h-11 items-center gap-2">
                      <Checkbox
                        checked={confirmedHomonym}
                        onCheckedChange={(checked) => setConfirmedHomonym(checked === true)}
                      />
                      Estou cadastrando outra pessoa com o mesmo nome
                    </label>
                  </div>
                )}
                {!fromClient && (
                  <Field label="Parentesco com o paciente-índice" id="relationship_to_proband">
                    <RelationshipCombobox
                      value={v.relationship_to_proband}
                      onChange={(x) => set("relationship_to_proband", x)}
                      placeholder="Ex.: Pai, Tia paterna, Bisavô materno..."
                      triggerClassName="flex h-[42px] w-full rounded-none border-0 border-b-2 border-border/60 bg-transparent px-2 text-[16px] font-medium transition-all duration-300 hover:border-forest/50 focus-visible:outline-none focus-visible:border-forest focus-visible:bg-muted/50"
                    />
                  </Field>
                )}
                <Row>
                  <Field label="Gênero" id="gender">
                    <Select
                      value={v.gender}
                      onValueChange={(x) => set("gender", x)}
                      disabled={fromClient}
                    >
                      <SelectTrigger id="gender">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {genogramGenderOptions.map((g) => (
                          <SelectItem key={g.value} value={g.value}>
                            <span className="mr-2 font-serif font-bold text-forest">
                              {g.symbol}
                            </span>{" "}
                            {g.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Ocupação" id="occupation">
                    <Input
                      id="occupation"
                      value={v.occupation}
                      onChange={(e) => set("occupation", e.target.value)}
                      placeholder="Ex.: professora, militar"
                    />
                  </Field>
                </Row>
              </div>

              {/* Ciclo de vida */}
              <div className="space-y-4">
                <h3 className="font-serif text-xl font-bold text-primary border-b border-border pb-2">
                  Ciclo de Vida
                </h3>
                <Row>
                  <Field label="Nascimento" id="birth_date">
                    <Input
                      id="birth_date"
                      placeholder="DD/MM/AAAA ou ano"
                      readOnly={fromClient}
                      value={v.birth_date}
                      onChange={(e) => set("birth_date", e.target.value)}
                    />
                  </Field>
                  <Field label="Falecimento" id="death_date">
                    <Input
                      id="death_date"
                      placeholder="DD/MM/AAAA ou ano"
                      value={v.death_date}
                      onChange={(e) => set("death_date", e.target.value)}
                    />
                  </Field>
                </Row>

                <div className="flex items-center gap-6 mt-2 mb-4">
                  <label className="flex items-center gap-2 text-[14px] font-medium cursor-pointer">
                    <Checkbox
                      checked={v.is_deceased || Boolean(v.death_date)}
                      disabled={Boolean(v.death_date)}
                      onCheckedChange={(c) => set("is_deceased", c === true)}
                    />
                    Já faleceu
                  </label>
                  <label className="flex items-center gap-2 text-[14px] font-bold text-forest cursor-pointer">
                    <Checkbox
                      checked={v.is_proband}
                      disabled={allPersons.some((person) => person.is_proband)}
                      onCheckedChange={(c) => set("is_proband", c === true)}
                    />
                    É o consultante
                  </label>
                </div>

                {conceptionDate && (
                  <div className="rounded-lg border border-border/70 bg-card px-4 py-3 text-[14px]">
                    <p className="font-bold text-foreground">
                      Concepção estimada:{" "}
                      <span className="font-mono tabular-nums">
                        {format(conceptionDate, "dd/MM/yyyy", { locale: ptBR })}
                      </span>
                      <span className="ml-1 font-normal text-muted-foreground">
                        (nascimento − 9 meses; ajuste manual se houve prematuridade)
                      </span>
                    </p>
                    {nearbyLosses.length > 0 && (
                      <div className="mt-2 flex items-start gap-2 text-clinical-critical">
                        <HeartCrack className="mt-0.5 size-4 shrink-0" />
                        <p>
                          Possível <strong>filho(a) de substituição</strong>: nasceu até 9 meses
                          após o falecimento de{" "}
                          {nearbyLosses
                            .map(
                              (l) => `${l.name} (${l.deathDateLabel}, ${l.daysBeforeBirth}d antes)`,
                            )
                            .join("; ")}
                          .
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {(v.is_deceased || v.death_date) && (
                  <Field label="Causa da morte" id="cause_of_death">
                    <Input
                      id="cause_of_death"
                      value={v.cause_of_death}
                      onChange={(e) => set("cause_of_death", e.target.value)}
                      placeholder="Ex.: câncer de mama, acidente, suicídio"
                    />
                  </Field>
                )}
              </div>

              {/* Saúde e Padrões */}
              <div className="space-y-4">
                <h3 className="font-serif text-xl font-bold text-primary border-b border-border pb-2">
                  Padrões & Histórico
                </h3>

                <Field label="Condições de saúde (física/mental)" id="health_conditions">
                  <div className="flex gap-2">
                    <Input
                      id="health_conditions"
                      value={conditionInput}
                      onChange={(e) => setConditionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCondition();
                        }
                      }}
                      placeholder="Diabetes, luto, depressão... (Enter para adicionar)"
                    />
                    <Button
                      type="button"
                      variant="forest"
                      size="icon"
                      onClick={addCondition}
                      aria-label="Adicionar condição de saúde"
                    >
                      <Plus className="size-4" />
                    </Button>
                  </div>
                  {v.health_conditions.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {v.health_conditions.map((c) => (
                        <Badge
                          key={c}
                          variant="secondary"
                          className="gap-1.5 font-semibold text-[16px] bg-accent/50 px-2 py-1"
                        >
                          {c}
                          <button
                            type="button"
                            onClick={() => removeCondition(c)}
                            aria-label={`Remover ${c}`}
                            className="opacity-60 hover:opacity-100 transition-opacity"
                          >
                            <X className="size-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  )}
                </Field>

                <Field label="Eventos biográficos marcantes" id="life_events">
                  <div className="rounded-lg border-2 border-dashed border-border bg-card p-4">
                    <div className="grid gap-3 sm:grid-cols-[130px_1fr_auto]">
                      <Input
                        value={eventDate}
                        onChange={(e) => setEventDate(e.target.value)}
                        aria-label="Data do evento (opcional)"
                        placeholder="Data opcional"
                      />
                      <Input
                        value={eventDesc}
                        onChange={(e) => setEventDesc(e.target.value)}
                        placeholder="Descrição (ex.: exílio, casamento, aborto)"
                        aria-label="Descrição"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={addEvent}
                        aria-label="Adicionar evento biográfico"
                      >
                        <Plus className="size-4" />
                      </Button>
                    </div>
                    <p className="mt-2 text-[14px] text-muted-foreground">
                      Use AAAA-MM-DD, AAAA-MM, AAAA ou DD/MM.
                    </p>
                    {v.life_events.length > 0 && (
                      <ul className="mt-4 space-y-2">
                        {v.life_events
                          .map((ev, index) => ({ ev, index }))
                          .sort((a, b) => a.ev.date.localeCompare(b.ev.date))
                          .map(({ ev, index }) => (
                            <li
                              key={`${ev.date}-${index}`}
                              className="flex items-center gap-3 rounded-md border border-border/70 bg-background px-3 py-2 shadow-sm"
                            >
                              <span className="font-mono text-[16px] font-bold text-muted-foreground">
                                {formatByPrecision(ev.date, precisionOf(ev.date))}
                              </span>
                              <span className="flex-1 truncate text-[14px] font-medium">
                                {ev.description}
                              </span>
                              <button
                                type="button"
                                onClick={() => removeEvent(index)}
                                aria-label={`Remover evento: ${ev.description}`}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <X className="size-4" />
                              </button>
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                </Field>

                <Field label="Anotações sistêmicas (Mitos, Segredos)" id="notes">
                  <Textarea
                    id="notes"
                    rows={4}
                    value={v.notes}
                    onChange={(e) => set("notes", e.target.value)}
                    placeholder="Segredos de família, padrões repetitivos, síndromes de aniversário, missões transgeracionais invisíveis..."
                    className="resize-none"
                  />
                </Field>
              </div>
            </fieldset>
          </form>
        </ScrollArea>

        {/* Footer */}
        {mutation.error && (
          <p
            role="alert"
            className="border-t border-border bg-card px-8 py-2 text-sm text-destructive"
          >
            {mutation.error.message}
          </p>
        )}
        <div className="border-t border-border bg-card px-8 py-5 shrink-0 flex justify-end gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              mutation.reset();
              onOpenChange(false);
            }}
            disabled={mutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form="person-form"
            disabled={
              mutation.isPending ||
              needsHomonymConfirmation ||
              (linkedCreation && needsReplacement && !replaces)
            }
            variant="forest"
            size="lg"
          >
            {mutation.isPending
              ? "Salvando..."
              : editing
                ? "Salvar dossiê"
                : quickLink && !linkedCreation
                  ? "Salvar pessoa sem vínculo"
                  : "Adicionar à árvore"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-5 sm:grid-cols-2">{children}</div>;
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-[16px] font-bold text-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
