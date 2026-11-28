// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { smallFamily } from "@/lib/geno/fixtures";
import { RelationshipFormDialog } from "./relationship-form-dialog";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

afterEach(cleanup);

function choose(label: string, option: string | RegExp) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

it.each(["parent", undefined] as const)(
  "requires a child choice before reviewing filiation from a %s seed",
  (type) => {
    const { persons } = smallFamily();
    const [, sister, father, mother] = persons;
    const onReviewParentage = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RelationshipFormDialog
          open
          onOpenChange={vi.fn()}
          clientId="synthetic"
          persons={persons}
          seed={{ from: sister.id, to: father.id, type }}
          onReviewParentage={onReviewParentage}
        />
      </QueryClientProvider>,
    );

    if (!type) choose("Tipo de vínculo", "Filiação");
    const child = screen.getByRole("combobox", { name: "Filho ou filha" });
    const parent = screen.getByRole("combobox", { name: "Pai, mãe ou responsável" });
    const review = screen.getByRole("button", { name: "Revisar no mapa" });
    choose("Natureza da filiação", "Biológico");
    expect(child.textContent).toContain("Selecionar");
    expect(parent.hasAttribute("disabled")).toBe(true);
    expect(review.hasAttribute("disabled")).toBe(true);

    choose("Filho ou filha", /Lia/);
    expect(parent.textContent).toContain(father.full_name);
    choose("Pai, mãe ou responsável", /Mariana/);
    fireEvent.click(review);

    expect(onReviewParentage).toHaveBeenCalledExactlyOnceWith(sister.id, {
      parentId: mother.id,
      kind: "biological",
      note: "",
    });
  },
);
