import { useId } from "react";
import { formatDateBR } from "@/lib/genogram";
import { ClanImportRow } from "./clan-workbook-preview";

const labels = {
  include: "Incluir familiar",
  update: "Atualizar ficha",
  keep: "Manter ficha",
  match: "Escolher ficha",
  skip: "Deixar para outra importação",
  error: "Conferir linha",
};

export interface OfficialClanImportPreviewRow {
  line: number;
  name: string;
  metadata?: string;
  state: keyof typeof labels;
  messages: string[];
  candidates: Array<{
    id: string;
    full_name: string;
    relationship_to_proband: string | null;
    birth_date: string | null;
    birth_date_partial?: string | null;
  }>;
  canCreate: boolean;
  siblingEligible: boolean;
  siblingConfirmed: boolean;
  parentSummary?: string;
  familyWarnings?: string[];
}

interface Props {
  rows: OfficialClanImportPreviewRow[];
  consultanteName?: string;
  choices: Record<string, string>;
  onChoice: (line: number, choice: string) => void;
  onConfirmSibling: (line: number, value: boolean) => void;
  pending: boolean;
  linkedCount: number;
  pendingCount: number;
  skippedPlaceholders: number;
}

export function OfficialClanImportPreview({
  rows,
  consultanteName,
  choices,
  onChoice,
  onConfirmSibling,
  pending,
  linkedCount,
  pendingCount,
  skippedPlaceholders,
}: Props) {
  const reviewTitleId = useId();
  const family = rows.filter((row) => row.state !== "skip" || choices[String(row.line)]);
  const decisions: OfficialClanImportPreviewRow[] = [];
  const followUp: OfficialClanImportPreviewRow[] = [];
  const remaining: OfficialClanImportPreviewRow[] = [];

  for (const row of family) {
    if (
      row.state === "match" ||
      row.state === "error" ||
      choices[String(row.line)] ||
      row.siblingEligible
    ) {
      decisions.push(row);
    } else if (row.messages.length || row.familyWarnings?.length) {
      followUp.push(row);
    } else {
      remaining.push(row);
    }
  }

  const renderRows = (items: OfficialClanImportPreviewRow[]) => (
    <ul className="divide-y divide-border rounded-md border border-border bg-surface-document">
      {items.map((row) => {
        const choice = choices[String(row.line)] ?? "";
        const showChoice = row.state === "match" || row.state === "error" || Boolean(choice);
        const canConfirmSibling =
          row.state !== "match" && row.state !== "skip" && row.state !== "error";

        return (
          <ClanImportRow
            key={row.line}
            line={row.line}
            name={row.name}
            metadata={row.metadata}
            status={labels[row.state]}
            attention={row.state === "error" || row.state === "match"}
          >
            {[...new Set([...row.messages, ...(row.familyWarnings ?? [])])].map((message) => (
              <p key={message} className="text-muted-foreground">
                {message}
              </p>
            ))}
            {row.parentSummary && <p className="font-medium text-ink">{row.parentSummary}</p>}
            {showChoice && (
              <label className="grid min-w-0 gap-1 pt-2 font-medium text-ink">
                Decisão para a linha {row.line}
                <select
                  className="min-h-11 min-w-0 w-full rounded-md border border-input bg-background px-3 font-normal focus-visible:ring-2 focus-visible:ring-ring"
                  value={choice}
                  onChange={(event) => onChoice(row.line, event.target.value)}
                  disabled={pending}
                >
                  <option value="">Deixar por decidir</option>
                  {row.candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {[
                        candidate.full_name,
                        candidate.relationship_to_proband,
                        candidate.birth_date
                          ? formatDateBR(candidate.birth_date)
                          : candidate.birth_date_partial,
                        `ficha ${candidate.id.slice(0, 8)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </option>
                  ))}
                  {row.canCreate && <option value="new">Criar uma nova pessoa</option>}
                  <option value="skip">Pular esta linha</option>
                </select>
              </label>
            )}
            {row.siblingEligible && (
              <label className="flex min-h-11 items-start gap-3 pt-2 font-medium leading-5 text-ink">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 shrink-0 accent-forest focus-visible:ring-2 focus-visible:ring-ring"
                  checked={row.siblingConfirmed}
                  disabled={pending || !canConfirmSibling}
                  onChange={(event) => onConfirmSibling(row.line, event.target.checked)}
                />
                <span>
                  Confirmar irmandade biológica com {consultanteName || "a pessoa de referência"}
                </span>
              </label>
            )}
          </ClanImportRow>
        );
      })}
    </ul>
  );

  return (
    <div className="grid min-w-0 gap-4 text-sm">
      <div className="rounded-md border border-border bg-forest-mist p-3 sm:p-4">
        <p className="font-semibold text-forest">Modelo de genossociograma reconhecido</p>
        <dl className="mt-2 grid grid-cols-2 gap-3 border-t border-border pt-2">
          <div>
            <dt className="text-ink-soft">Com filiação indicada</dt>
            <dd className="font-semibold tabular-nums text-ink">{linkedCount}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Com vínculos a conferir</dt>
            <dd className="font-semibold tabular-nums text-ink">{pendingCount}</dd>
          </div>
        </dl>
      </div>
      {skippedPlaceholders > 0 && (
        <p className="text-muted-foreground">
          {skippedPlaceholders === 1
            ? "1 linha de modelo sem nome foi ignorada."
            : `${skippedPlaceholders} linhas de modelo sem nome foram ignoradas.`}
        </p>
      )}
      {decisions.length > 0 && (
        <section aria-labelledby={reviewTitleId} className="grid gap-2">
          <h3 id={reviewTitleId} className="font-semibold text-ink">
            Decisões para a importação
          </h3>
          {renderRows(decisions)}
        </section>
      )}
      {followUp.length > 0 && (
        <details className="rounded-md border border-border px-3 pb-2">
          <summary className="min-h-11 cursor-pointer content-center font-medium text-ink">
            Dados e filiações a conferir ({followUp.length})
          </summary>
          {renderRows(followUp)}
        </details>
      )}
      {remaining.length > 0 && (
        <details className="rounded-md border border-border px-3 pb-2">
          <summary className="min-h-11 cursor-pointer content-center font-medium text-ink">
            Demais familiares ({remaining.length})
          </summary>
          {renderRows(remaining)}
        </details>
      )}
    </div>
  );
}
