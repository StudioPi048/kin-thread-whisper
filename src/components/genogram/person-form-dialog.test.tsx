// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { smallFamily } from "@/lib/geno/fixtures";
import { PersonFormDialog } from "./person-form-dialog";

vi.mock("@/integrations/supabase/client", () => import("../../../design/preview/client"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("pede confirmação antes de cadastrar um genitor com o nome de alguém que já existe", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const { persons } = smallFamily();
  const [child, , father, mother] = persons;
  const client = new QueryClient();
  const close = vi.fn();
  const chooseExisting = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <PersonFormDialog
        open
        clientId={child.client_id}
        onOpenChange={close}
        onChooseExistingParent={chooseExisting}
        quickLink={{
          targetId: child.id,
          targetName: child.full_name,
          direction: "parent",
          parents: [],
          expected: [],
        }}
        allPersons={persons}
      />
    </QueryClientProvider>,
  );

  const name = screen.getByLabelText("Nome completo *");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Adicionar à árvore" });
  fireEvent.change(name, { target: { value: "  CARLOS   (FICTICIO)  " } });
  expect(screen.getByText(new RegExp(`^${father.full_name.split(" ")[0]}`))).toBeTruthy();
  expect(save.disabled).toBe(true);

  fireEvent.click(
    screen.getByRole("checkbox", { name: "Estou cadastrando outra pessoa com o mesmo nome" }),
  );
  expect(save.disabled).toBe(false);
  fireEvent.change(name, { target: { value: mother.full_name } });
  expect(save.disabled).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Vincular pais existentes" }));
  expect(close).toHaveBeenCalledWith(false);
  expect(chooseExisting).toHaveBeenCalledOnce();
});
