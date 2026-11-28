import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ChevronDown } from "lucide-react";
import { DocumentHeader } from "@/components/ui/document-header";

export const Route = createFileRoute("/_authenticated/app/guia")({
  head: () => ({
    meta: [
      { title: "Guia de tarefas — GENEALIZ" },
      {
        name: "description",
        content: "Passo a passo para cadastrar, vincular, salvar, importar e conduzir sessões.",
      },
      { property: "og:title", content: "Guia de tarefas — GENEALIZ" },
      {
        property: "og:description",
        content: "Como realizar cada tarefa do atendimento na GENEALIZ.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GuiaPage,
});

type Task = {
  id: string;
  title: string;
  steps: string[];
  note?: string;
  to:
    | "/app/clientes"
    | "/app/genossociogramas"
    | "/app/agenda"
    | "/app/linha-do-tempo"
    | "/app/ia-clinica"
    | "/app/biblioteca";
  action: string;
};

const TASKS: Task[] = [
  {
    id: "cadastrar",
    title: "Cadastrar um caso",
    steps: [
      "Em Clientes, use “Novo cliente” e preencha nome e consentimento.",
      "O cliente entra no mapa como pessoa de referência (geração 0).",
      "Abra o dossiê: as abas Visão geral, Genossociograma, Planilha, Anamnese, Linha do tempo e Sessões pertencem a esse caso.",
    ],
    to: "/app/clientes",
    action: "Abrir clientes",
  },
  {
    id: "vincular",
    title: "Adicionar familiares e vincular pais",
    steps: [
      "No Genossociograma, use “Adicionar pessoa” para cadastrar um familiar com nome completo e parentesco.",
      "Na ficha da pessoa, use “Definir filiação” para vincular os genitores já cadastrados ou “Revisar filiação” para corrigir um vínculo. A filiação registrada tem prioridade sobre o parentesco digitado.",
      "Meios-irmãos: vincule cada um ao pai/mãe correto; o mapa cria uniões separadas.",
      "Quando a filiação estiver em aberto, consulte as pendências do mapa e registre a fonte ao revisar.",
    ],
    note: "Orientação fixa do mapa: consultante e irmãos de sangue no topo; pais logo abaixo; avós abaixo dos pais; cada geração anterior desce mais um nível.",
    to: "/app/genossociogramas",
    action: "Abrir genossociogramas",
  },
  {
    id: "salvar",
    title: "Salvar e recuperar o layout do mapa",
    steps: [
      "Arraste as pessoas para ajustar o layout. O mapa salva as posições automaticamente após 2 s. Use “Salvar layout agora” no menu de ferramentas para adiantar o envio.",
      "Desfazer/Refazer valem só para posições — remover pessoas não é desfeito.",
      "Se a conexão cair, mantenha a página aberta e tente salvar novamente. As edições pendentes ficam nesta página.",
      "“Organizar” pede confirmação, porque substitui as posições salvas.",
    ],
    to: "/app/genossociogramas",
    action: "Ir ao mapa",
  },
  {
    id: "mapa-3d",
    title: "Explorar e editar a árvore em 3D",
    steps: [
      "Alterne entre 2D e 3D sem perder os familiares nem os vínculos.",
      "Use “Separar vínculos” para examinar cruzamentos. Abra a lista de vínculos para selecionar uma linha pelo teclado.",
      "Selecione um familiar e use “Abrir uniões” para inspecionar cada união e os filhos associados.",
    ],
    to: "/app/genossociogramas",
    action: "Abrir genossociogramas",
  },
  {
    id: "importar",
    title: "Importar a planilha do clã",
    steps: [
      "Na aba Planilha, use “Importar CSV/XLSX” e escolha o arquivo. A planilha familiar de uma aba pode ser usada como está.",
      "Na prévia do modelo de uma aba, confira as conexões propostas a partir dos parentescos e das observações. Abra a origem de cada proposta e selecione as que deseja gravar.",
      "Um bloco de irmãos usa a ficha imediatamente acima como referência. Confira a irmandade proposta antes de gravar. Os genitores seguem para revisão pelas informações de filiação.",
      "Confira também as pendências de data e as possíveis correspondências com fichas existentes.",
      "Acrescente ou atualize familiares pela prévia. A opção de substituição aparece quando os vínculos existentes permitem. O cadastro do consultante é preservado.",
      "A gravação é tudo-ou-nada: se falhar, a planilha anterior permanece intacta.",
    ],
    to: "/app/clientes",
    action: "Escolher um caso",
  },
  {
    id: "sessao",
    title: "Conduzir e registrar uma sessão",
    steps: [
      "Na Agenda, abra o atendimento para acessar a sessão. Use o caminho Agenda no dossiê para voltar à mesma visão.",
      "Escreva e salve em “Notas da sessão”. Use “Registrar sessão sem áudio” para criar um registro avulso.",
      "Registre separadamente as autorizações para gravar e processar com IA. Depois de parar a gravação, guarde o áudio no dossiê. O processamento exige uma confirmação de envio.",
      "O texto gerado fica provisório até você usar “Li e revisei este texto”.",
      "Ajuste o estado clínico (Agendada → Em atendimento → Registro pendente → Concluída).",
    ],
    to: "/app/agenda",
    action: "Abrir agenda",
  },
  {
    id: "anamnese",
    title: "Registrar respostas e fontes na Anamnese",
    steps: [
      "No dossiê, use “Primeira sessão” para as perguntas iniciais ou “Anamnese completa” para abrir todas as seções.",
      "Abra o controle de fonte abaixo da pergunta para registrar situação, origem e referência. Use “Respostas sem fonte própria” para localizar lacunas ou “Retomar última pergunta” para continuar.",
      "Quando duas abas editarem a mesma informação, compare a versão anterior, a versão salva e seu rascunho antes de escolher qual manter.",
      "Para transformar um relato em acontecimento, confira o familiar, a data e a origem. Se houver um registro semelhante, confirme apenas se for outra ocorrência.",
    ],
    to: "/app/clientes",
    action: "Escolher um caso",
  },
  {
    id: "cronologia",
    title: "Ler e conferir a linha do tempo",
    steps: [
      "Escolha o caso. Em telas menores, alterne “Lista” e “Panorama” para ver os mesmos acontecimentos.",
      "No panorama, aproxime a década em foco, abra os marcadores agrupados e use “Voltar ao intervalo anterior” quando precisar.",
      "Selecione um acontecimento para ler a data e a fonte. Use os atalhos para conferir o registro no mapa, na planilha ou na Anamnese.",
    ],
    to: "/app/linha-do-tempo",
    action: "Abrir linha do tempo",
  },
  {
    id: "hipoteses",
    title: "Revisar hipóteses com base em evidências",
    steps: [
      "Em Evidências e hipóteses, escolha o caso e marque as evidências que deseja considerar.",
      "Abra “Registros consultados” para verificar a ficha ou o vínculo usado como fonte.",
      "Registre a revisão (faz sentido / contestada / faltam dados). Quando outra aba já tiver registrado uma revisão, confira a decisão mais recente antes de salvar a sua.",
    ],
    to: "/app/ia-clinica",
    action: "Abrir evidências",
  },
  {
    id: "consultar",
    title: "Consultar a biblioteca durante o caso",
    steps: [
      "No dossiê, o botão “Biblioteca” abre a consulta sem sair do caso.",
      "Busque por conceito, autor ou termo; cada verbete mostra a fonte cadastrada.",
      "Conteúdos marcados “ilustrativo” são exemplos, não citações.",
    ],
    to: "/app/biblioteca",
    action: "Abrir biblioteca",
  },
];

function GuiaPage() {
  return (
    <div className="archive-guide-page pb-16">
      <DocumentHeader
        title="Guia de tarefas"
        subtitle="O que fazer, passo a passo, em cada etapa do atendimento."
      />
      <section className="container-liz mb-8" aria-labelledby="guia-exercicio">
        <div className="archive-guide-practice">
          <div>
            <h2 id="guia-exercicio" className="text-lg font-semibold text-forest">
              Pratique com uma família fictícia
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              Localize um familiar, confirme e desfaça uma filiação e compare as vistas 2D, 3D e a
              linha do tempo.
            </p>
          </div>
          <Link
            to="/"
            hash="caso-ficticio"
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-forest underline underline-offset-4"
          >
            Abrir exercício <ArrowRight size={16} aria-hidden />
          </Link>
          <img
            className="archive-guide-art"
            src="/assets/genealiz/acervo/raizes.webp"
            alt=""
            decoding="async"
          />
        </div>
      </section>
      <div className="container-liz grid gap-10 lg:grid-cols-[220px_minmax(0,760px)]">
        <nav
          aria-label="Tarefas"
          className="hidden space-y-1 self-start lg:sticky lg:top-6 lg:block"
        >
          {TASKS.map((t) => (
            <a
              key={t.id}
              href={`#${t.id}`}
              onClick={() => {
                const item = document.getElementById(t.id);
                if (item instanceof HTMLDetailsElement) item.open = true;
              }}
              className="flex min-h-11 items-center rounded-md px-3 text-[15px] text-foreground hover:bg-secondary"
            >
              {t.title}
            </a>
          ))}
        </nav>
        <div>
          {TASKS.map((t) => (
            <details
              id={t.id}
              key={t.id}
              name="guia-tarefas"
              className="group scroll-mt-8 border-b border-border"
            >
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-3 text-base font-semibold text-primary [&::-webkit-details-marker]:hidden">
                {t.title}
                <ChevronDown
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  aria-hidden
                />
              </summary>
              <div className="pb-6">
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-[16px] leading-7 text-foreground">
                  {t.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                {t.note && (
                  <p className="mt-4 rounded-md border border-forest/30 bg-forest/5 p-3 text-[15px] font-semibold">
                    {t.note}
                  </p>
                )}
                <Link
                  to={t.to}
                  className="mt-5 inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-forest"
                >
                  {t.action} <ArrowRight size={16} aria-hidden />
                </Link>
              </div>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}
