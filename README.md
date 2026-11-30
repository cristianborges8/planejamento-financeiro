# Planejamento Financeiro (Cristian & Pedro)

Central de gestão financeira e planejamento de curto, médio e longo prazo para o casal (HTML + CSS + JavaScript puro, sem etapa de build): importação e reconciliação de faturas Itaú (`.xlsx`) com suporte a **múltiplos cartões e cartão encerrado**, extrato bancário/Pix (`.ofx`/`.csv`), acerto mensal via Pix com **descontos automáticos**, controle de financiamentos (ex.: carro), calendário bancário de dias úteis, projetos de vida, simuladores e dossiê anual de IRPF.

Funciona como **PWA** (instalável no celular e desktop, modo escuro glassmórfico padrão com opção clara e navegação dedicada para mobile) e roda no **GitHub Pages**, com sincronização em nuvem via **Supabase** protegida por login e Row Level Security (RLS).

> **Novo no portal (ou enviando para o Pedro)?** Consulte o **[Guia Rápido de Uso (`GUIA_DE_USO.md`)](GUIA_DE_USO.md)** ou clique em **`❓ Guia`** dentro do aplicativo.

---

## Arquitetura e Organização do Projeto

| Arquivo / Pasta | Descrição |
|---|---|
| `index.html`, `style.css`, `app.js` | Interface glassmórfica responsiva (desktop + mobile bottom-nav, tema escuro/claro), motor de projeção, parser `.xlsx`/`.ofx`/`.csv` e toda a lógica (sem framework) |
| `tests/run-tests.mjs` | Suite automatizada de testes de regressão em Node.js (zero dependências externas) |
| `GUIA_DE_USO.md` | Manual prático em linguagem simples para o uso diário do casal |
| `lib/` | Chart.js, SheetJS (`xlsx`) e `supabase-js` empacotados localmente (zero CDN em runtime) |
| `config.js` | URL do Supabase e chave `publishable` / `anon` (pública, protegida por RLS) |
| `supabase.sql` | Criação da tabela `household` (`id = 1`) e policies de RLS para os dois e-mails |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | PWA e cache offline (`fin-v20`, estratégia network-first com atualização imediata) |
| `data.js` | Seed local opcional com dados pessoais. **Está no `.gitignore`; nunca versionar** |

### Estrutura do Documento em Nuvem (`household.data` JSONB)

Os dados ficam em uma única linha (`household`, `id = 1`, coluna `data` em JSONB). O navegador mantém cópia em `localStorage` (`pf_v1`), sincroniza com o Supabase (com detecção de conflitos de edição simultânea) e guarda até **5 pontos de restauração locais** antes de operações críticas:

- `cards[]` — Cadastro de cartões (`id`, `nome`, `final`, `status`: `'ativo'` | `'encerrado'`, `pagoPor`);
- `tx[]` — Lançamentos de cartão e extrato (`id`, `data`, `desc`, `valor`, `tipo`, `cat`, `quem`, `fatura`, `cur`, `tot`, `fim`, `cardId`, `cardNome`, `ativo`, `rev`);
- `off[]` — Receitas, contas fixas e financiamentos (`nome`, `quem`, `pagoPor`: `'Cristian'` | `'Pedro'` | `'Proprio'` | `'Cartao'`, `kind`, `valor`, `venc`, `vencTipo`: `'fixo'` | `'5_util'` | `'ultimo_dia'` | `'ultimo_util'`, `inicio`, `fim`, `freq`, `reaj`, `np`, `antecipadas`, `cat`);
- `settings` — Mês base (`base`), horizonte (`horizon`, `flowEnd`), saldo inicial, FGTS, estimativas futuras opcionais (`varItems`, `includeVar`);
- `rules` — Regras memorizadas por estabelecimento (`key(desc)` → `quem`, `tipo`, `cat`, `fim`);
- `paid` — Status mensal de contas pagas, fatura e registro de acerto (`paid[ym][id|fatura|acerto]`);
- `extras` — Módulos estendidos: `metas`, `reserva`, `inv`, `saques`, `compras`, `projetos`, `cen`, `amort`, `fire`, `closedMonths` (`🔒`), `acertoPix`, `pixConfig`, `irpf` e `auditLog` (últimos 300 eventos);
- `meta` — Metadados de última importação e sincronização (`updatedAt`, `updatedBy`).

---

## Testes Automatizados

O repositório inclui uma suite de regressão sem dependências externas (requer apenas Node.js 18+):

```bash
node --check app.js && node tests/run-tests.mjs
```

A suite cobre:
1. Parser de faturas fechadas (`Valor`) e abertas/parciais (`Valor (parcial)`), preservação de compras com `"Pagamentos"` no nome, créditos/estornos negativos e descarte seletivo de pagamento da fatura anterior;
2. Isolamento por cartão ao substituir fatura, migração de legado (`cardId`) e projeção automática de parcelas de cartões encerrados até a quitação;
3. Acerto mensal do casal (`calcAcerto`) com descontos automáticos (`pagoPor: 'Pedro'`), contas pagas por fora e inversão automática da direção do Pix;
4. Zero dupla contagem para contas marcadas como `pagoPor: 'Cartao'` em todo o motor (`compute`, `flow`, `series`, `monthLiveTotals`, `calcAcerto`, `irpfYearData`, `irpfHealthEdu`, `yearCategoryStats`);
5. Calendário bancário brasileiro (`5º dia útil`, `último dia do mês`, `último dia útil`, anos bissextos e feriados nacionais móveis/fixos);
6. Painel de financiamentos (`loanStats` e antecipação de parcelas);
7. Smoke test de renderização das 14 abas e do Guia Rápido.

---

## Organização da Interface

A navegação foi simplificada para destacar o uso diário sem esconder ferramentas avançadas:

### Dia a dia (5 abas principais)
- **🏠 Resumo do Mês *(tela inicial)*:** layout focado no **Acerto do Mês** (`(+) Cartão`, `(+) Contas pagas por Cristian`, `(−) Descontos / Pago por Pedro`, `(=) Pix líquido`), botão de **WhatsApp** e **Pix Copia e Cola EMV**, alertas de vencimento, barra clicável de progresso de financiamentos, fechamento oficial (`🔒`) e detalhamento sob demanda em acordeões.
- **💳 Cartões & Parcelas:** cartões metálicos interativos (*Iron Cards*) separando cartão ativo e cartão encerrado (clique para abrir os lançamentos filtrados), projeção de parcelas/fixas/assinaturas e estimativas variáveis opcionais.
- **🧾 Contas & Fixas:** painel dedicado de **Financiamentos (ex.: Carro)** com progresso, pagas/faltam, saldo restante, quitação, baixa mensal e antecipação de parcelas; regras de data dinâmica (`5º dia útil`, `Último dia do mês`, `Último dia útil`); campo `Pago por` (incluindo descontos no acerto e `💳 No cartão` sem dupla contagem).
- **📥 Importar / Revisar:** importador de fatura Itaú (`.xlsx`) com **reconciliação automática** (`Total oficial × Lido × Diferença`), gaveta de linhas ignoradas com recuperação em 1 clique (`+ Incluir`), detecção automática de cartão/encerrado, extrato bancário/Pix (`.ofx`/`.csv`) e gerenciador de regras.
- **📅 Previsão & Meses:** 3 cards de horizonte (**Curto Prazo 3 meses**, **Médio Prazo 12 meses** com alívio de parcelas/cartão encerrado, e **Longo Prazo / Patrimônio**), gráficos e tabela detalhada mês a mês.

### Planejamento (3 abas)
- **💰 Fluxo & Patrimônio:** entradas, saídas, sobra mensal, saldo acumulado em conta e evolução do FGTS do casal.
- **🎯 Projetos de Vida:** metas de Imóvel (com FGTS conjunto), Carro e Viagens com barra de progresso e previsão de conclusão (ETA).
- **🛡️ Metas & Reserva:** tetos por categoria (alertas em 80% e 100%) e Reserva de Emergência.

### Ferramentas & Avançado *(grupo recolhível no menu)*
- **🔎 Todos Lançamentos:** filtro por cartão, pessoa, tipo e categoria + edição em lote.
- **📈 Histórico & Inflação:** faturas fechadas (`🔒`), inflação pessoal ano a ano e linha do tempo de auditoria.
- **🏦 Investimentos & FGTS:** aportes programados com juros compostos, saques FGTS e compras futuras parceladas.
- **🧪 Simuladores:** Cenários de Fluxo, Quitação & Amortização de Financiamentos e Independência Financeira (FIRE).
- **📑 Dossiê IRPF:** conciliação fiscal anual (Decred / e-Financeira), modo Reembolso vs Doação (com alerta ITCMD), deduções Saúde/Educação por CPF, saldos 31/12 e exportação `.xlsx` / PDF.
- **⚙️ Configurações:** mês base, guia rápido, backup `.json` e **5 Pontos de Restauração Automáticos**.

---

## Configuração Inicial (Supabase + GitHub Pages)

1. Crie um projeto no **Supabase**.
2. Em **SQL Editor**, execute `supabase.sql` substituindo os e-mails de exemplo pelos e-mails autorizados.
3. Em **Authentication**, crie as duas contas, mantenha **Confirm email** ativado e desative **Allow new users to sign up**.
4. Preencha `config.js` com `SUPABASE_URL` e `SUPABASE_ANON_KEY` (`publishable`). Nunca utilize a chave `service_role`.
5. Publique no **GitHub Pages** (branch `main`, diretório raiz `/`).

Para atualizar o cache no navegador após um deploy, use `Ctrl + F5` (Windows/Linux) ou `Cmd + Shift + R` (Mac).

---

## Atalhos & Segurança

- **Atalhos (PC):** `Alt + N` (novo lançamento) · `Alt + T` (alternar tema escuro/claro) · `Esc` (fechar modal ou limpar seleção).
- **Segurança:** repositório sem dados sensíveis (`data.js` no `.gitignore`); autenticação via Supabase Auth e políticas RLS restritas aos dois e-mails autorizados (sem política de `DELETE`).
- **Prevenção de Conflitos:** antes de salvar na nuvem (`push()`), o app compara `updated_at` remoto; em caso de edição simultânea, cria ponto de restauração automático e permite escolher qual versão manter.
