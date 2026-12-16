# Relatório de Resolução de Dívida Técnica: momai-noticias

Data: 2026-12-16
Repositório: `C:\Users\wesle\dev\00 - Momai Extensions\momai-noticias`
Base inicial: `main` em `67644be` (`v1.4.2`) mais o working tree local não commitado (21 arquivos entre novos e modificados, preservados no commit de snapshot `b14175a`).
Estado final: `main` local com 73 commits à frente de `origin/main` (1 snapshot + 72 commits de correção/merge/integração), sem push.
Validação final executada em `main`:
- `pnpm typecheck` passou sem erros.
- `pnpm test` passou com **73 arquivos e 448 testes verdes** (4 `todo`), contra 35 arquivos e 166 testes no baseline auditado.
- `pnpm audit --audit-level=high` retornou **No known vulnerabilities found**.
- `node build.mjs` concluiu com sucesso (bundles reconstruídos em `dist/`).
- `node ../package-extension.mjs` gerou o ZIP de teste com sucesso (3,44 MB, SHA256 `d7e0d8fe...`); os dois ZIPs gerados no teste foram removidos em seguida para não deixar artefatos soltos.

## Resumo do que foi feito

- Auditoria somente leitura em quatro frentes paralelas com subagentes (runtime/serviços/dados, UI/widgets/hooks, manifesto/docs/locales/build, qualidade/testes/segurança/Git), consolidada em `TECHNICAL_DEBT_AUDIT.md`: **82 achados consolidados** (0 P0, 12 P1, 40 P2, 30 P3; BE-04 e UI-04 cobrem o mesmo fluxo por lados runtime e UI).
- 16 threads criadas no T3 Code, todas em worktree isolado, com commits convencionais e validação própria:
  - **11 complexas** com agente principal `DeepSeek V4.1 Flash 1214` (`opencode-go/deepseek-v4.1-flash`, variante `high`): T-NET (rede/SSRF/parser), T-RANK (ranking/perfil), T-RUNTIME (confiabilidade/estado/erros), T-CONTRACT (contrato de tools/manifesto), T-FEED (eventos/paginação/busca/estados), T-READER (superfície externa/leitor), T-A11Y (acessibilidade/ações/ticker), T-SETTINGS (onboarding/settings/tipos), T-WIDGETS (widget/deep links), T-I18N (i18n runtime/UI), T-TESTS (harness e testes).
  - **5 mais simples** com agente principal `Muse Ember 1.1` (`opencode-go/muse-ember-1.1`, variante `max`): T-DOCS (READMEs/locales/LICENSE), T-META (metadados do manifesto/SKILL), T-DEPS (dependências/audit), T-BUILD (build/watch/minify/CI), T-PERF (performance/memória de UI).
  - Subagentes mantidos na família padrão `Muse Ember 1.1`; quando o modelo gratuito padrão (`opencode-go/muse-ember-1.1-free`) estava indisponível, usado `opencode-go/muse-ember-1.1` (mesma família).
- Todas as 16 threads foram concluídas e seus branches foram mergeados em `main` local, com resolução manual dos conflitos reais listados abaixo.
- Após os merges, a suíte integrada foi estabilizada com um commit de integração (`dd1d319`): ajustes de compatibilidade de runtime (prune de datas futuras, `directResponse` escapado junto dos códigos i18n, motivo de embed), ordem de hooks da página, testes de contrato/UI e setup de fetch/DNS hermético.

## Conflitos de merge e como foram resolvidos

- `src/sdk-shim.d.ts` (T-BUILD x T-SETTINGS): ambos removiam declaração morta `*.png`; conflito resolvido mantendo a remoção.
- `src/page.tsx` (T-WIDGETS x T-READER/T-FEED/T-A11Y/T-I18N/T-PERF): mantidos `sanitizeIncomingArticle`, `consumePendingArticle`/`openArticleFromDeepLink` com foco e retorno de foco, token de sequência/cancelamento de busca, handlers robustos de salvar/curtar, `handleQuoteClick` localizado e movido para antes dos returns condicionais (corrigindo violação de regras de hooks detectada nos testes de deep link).
- `runtime.ts` (T-NET x T-RANK x T-CONTRACT x T-READER x T-I18N x T-RUNTIME): mantidos contrato `tools[]`, códigos i18n de resposta/erro, validação de perfil e embed, e integradas as melhorias de T-NET (validação de URL/redirect/DNS, limites de bytes, parser) com as de T-RUNTIME (caps/LRU, schema `v2`/`fetchedAt`, OG TTL/dedupe/concorrência, orçamento de discovery, backoff 429 separado, fila de escrita/lock, propagação de erro, catálogo validado, shutdown em exceção não tratada). `discoverFeedUrl` e `fetchOgImage` passaram a usar o fetch seguro com redirects e DNS.
- `src/services/market-ticker.ts` (T-I18N x T-RUNTIME): preservado `labelKey`/tipos localizáveis de T-I18N junto da validação de valores finitos, snapshot com `stale`/timestamp real e helpers de T-RUNTIME.
- `src/components/OnboardingModal.tsx` e `SourcesSettingsModal.tsx` (T-SETTINGS x T-FEED): mantida a extração compartilhada (`usePreferencesDraft`, `PreferenceControls`, `OnboardingIcons`) e incorporados salvamento assíncrono com loading/erro, retorno `boolean` e fechamento apenas em sucesso de T-FEED.
- `src/components/NewsTickerBar.tsx` (T-A11Y x T-I18N x T-PERF): adotada a estrutura acessível de T-A11Y (foco visível, pausa por `focus-within`, reduced-motion real, trilha duplicada sem botões focáveis) com memoização de T-PERF e labels/quote labels localizados de T-I18N.
- `ArticleReaderView.tsx`, `NewsLead.tsx`, `NewsListItem.tsx`, `ChatNewsCard.tsx`, `ChatBriefingCard.tsx`, `NewsHeader.tsx` (T-A11Y x T-READER/T-FEED/T-I18N/T-PERF): mantidos overlay button/ArticleActions, aria/foco e imagem reset de T-A11Y, junto de URLs seguras/iframe fail-closed de T-READER, proxy de imagem/estado de imagem, i18n e memoização.
- `src/hooks/useFeedPagination.ts`, `src/panel.tsx`, `src/widgets/hooks/useHeadlineStory.ts`, `locales/it.json`: conflitos pontuais resolvidos combinando imports/estratégias (LRU + filtro de eventos; painel com refetch/erro + URL segura; estado do widget com código de erro `headlines_unavailable`; italiano corrigido + novas chaves `quotes`).
- `package.json`/`pnpm-lock.yaml` (T-DEPS x T-TESTS): mantidos `vitest@^4.1.12`, `fast-xml-parser@^5.12.1`, `react`/`react-dom` em devDependencies, adicionados `@testing-library/react` e `jsdom`, sem reintroduzir `@heroicons/react`; lock regenerado com `pnpm install`.
- Testes duplicados (`tests/i18n.test.ts`, `image-cache.test.ts`, `runtime-network.test.ts`, `runtime-tools.test.ts`, `news-ticker-bar.test.tsx`, `url-safety.test.ts`, `storage-ipc.test.ts`): mantidos os testes específicos das correções do lote principal e o harness de T-TESTS em `tests/helpers`, `tests/setup.ts` e `vitest.config.ts`; testes de storage-ipc combinados; expectativas ajustadas para contratos finais (erro `headlines_unavailable`, `discovery_timeout`, URLs públicas de exemplo, `directResponse` compatível, UI acessível por botão/overlay).
- Estabilização pós-merge: `tests/setup.ts` passou a não sobrescrever `fetch` já mockado por testes e a fornecer DNS público determinístico (fail-closed permanece no runtime; testes de IP privado continuam sobrescrevendo o mock de DNS); `isArticleExpired` passou a desconfiar de datas futuras usando `fetchedAt`; `check_article_embed` distingue esquema inválido de host privado; `directResponse` escapado foi mantido ao lado dos códigos i18n para compatibilidade e defesa contra markdown injection.

## Resultado por frente

### Runtime, rede, dados e segurança (BE: 32 achados)

- SSRF/rede: validação de esquema/credenciais/host privado em toda URL antes do fetch e em cada hop de redirect manual (limite 5), checagem de DNS resolvido com cache e fail-closed, limites de bytes em feed/discovery/OG, timeout mantido até consumir o corpo, `sanitizeUrl` fail-closed, parser XML com teto de itens/bytes, correção de Atom/protocol-relative/imagens e bloqueio de protocolos não-web/privados em proxy de imagens.
- Dependência de produção vulnerável `fast-xml-parser@4.5.7` atualizada para `5.12.1`; `pnpm audit` limpo.
- Ranking/perfil: `decayAffinities` preserva afinidades negativas; `update_profile` com allowlist/coerção centralizada (`sanitizeProfileUpdates`, `clampRetentionDays`); keywords mutadas vazias ignoradas e normalização NFD; categorias sem falso positivo por substring e com regex escapada; datas ausentes/futuras sem frescor infinito e prune usando `fetchedAt`; dedupe de título por correspondência normalizada; prioridade `cached.title || providedTitle`; pipeline de ranking com pré-compilação/cache e sem polimento duplicado.
- Confiabilidade: caches de runtime/afinidades/imagens com tetos LRU; erros logados com contexto e propagados em escritas; fila de escrita/lock também no modo in-process; OG com TTL positivo/negativo, dedupe em voo e concorrência 3; discovery com orçamento total e probes paralelos; backoff de 429 (15 min) separado de erro transitório (60 s); schema `v2` de `feed_cache` com migração preguiçosa e aviso de truncamento; sessões de paginação relidas do storage/fechadas no prune; cotações finitas e `stale`/`updatedAt` reais; `api` com chave profunda, clone de resposta compartilhada e abort; `uncaughtException` encerra o worker; script `diagnose-feed.mjs` reutiliza parser/dedupe de produção, aceita `--lang`, usa UA do manifesto, concorrência limitada e exit code correto; `directResponse` escapa markdown de títulos/fontes.
- Embed: `check_article_embed` aplica de fato `evaluateEmbedPolicy` via checagem de headers (HEAD/fallback GET) com guarda SSRF/redirects e cache; leitor fail-closed (`checking` -> só monta iframe com `embeddable: true`, erro/timeout bloqueado, sandbox/allow reduzidos, `referrerPolicy="no-referrer"`).

### UI, widgets, acessibilidade e i18n (UI: 23 achados)

- Contrato de eventos: shim `momai:events` fiel ao host e filtro de `eventType` dentro dos callbacks; página e paginação deixam de refazer feed/salvos por eventos de outras extensões.
- Paginação/feed: sequência monotônica por request, limpeza correta de loading/syncing, cancelamento de busca e query durante load inicial, correção do feed sem imagens (lista completa e sem repetir lead em "Leia também"), guarda de voo duplo e rollback em salvar/curtir, onboarding/salvar com resultado aguardado e erro visível, painel com refetch/erro+retry e refresh desabilitado na aba Salvos.
- Acessibilidade: abrir matéria por botão real/overlay focável, ações reveladas por `focus-within`, `ArticleActions` único com `aria-label`/`aria-pressed`, inputs/abas/toggles com semântica, ticker com foco visível/pausa em foco/reduced-motion funcional e trilha duplicada sem tab stops, live regions/`aria-busy`/`role=alert` e gestão/restauração de foco nas telas cheias.
- Ações de artigo: cópia e compartilhamento centralizados (`useCopyLink`, `copyTextToClipboard`, `shareArticle`) com await/catch, limpeza de timer, fallback e botão de share apenas quando disponível; estado de imagem reseta por URL/id.
- Widgets/deep links: efeito único de ciclo de história, fila com token/epoch sem sobrescrita entre refresh e avanço, erro transitório preserva história válida; matching de `momai_widget_action` por interseção de ids, limpeza de `pending_article` e remoção de chave morta.
- Onboarding/settings: hooks e componentes compartilhados (`usePreferencesDraft`, `PreferenceControls`, ícones unificados), guardas de idioma/tópicos coerentes, acessibilidade aplicada e remoção de estado/código morto.
- i18n: interpolação `translate` com callback (valores com `$&`, `$$`, `$'` literais), runtime devolve códigos/dados localizáveis e ticker/briefing/widget usam chaves de locale; textos pt-BR hardcoded removidos; paridade dos 6 locales protegida por teste (184 chaves atuais).
- Performance/memória: LRU nos caches de paginação e imagens, lista de salvos incremental, memoização de linhas/handlers, ticker sem clones interativos duplicados, paginação de salvos/busca.
- Testes de UI: infraestrutura `jsdom` + Testing Library configurada por arquivo, `vitest.config.ts` com stubs de host e `tests/setup.ts` hermético, testes de interação para página/deep links, hooks, feed sem imagens, ticker, share, onboarding e acessibilidade.

### Manifesto, docs, locales, build e empacotamento (MD: 17 achados)

- `manifest.json`: `tools[]` exportado pelo runtime e alinhado ao manifesto; `clear_cache`, `get_cache_stats` e `prune_cache` declarados como `uiOnly` com schema real; schemas das `uiOnly` com propriedades/obrigatórios e descrições reais; `locales.<lang>.widgets.headlines` nos 6 idiomas; tags de topo alinhadas; `news_article_feedback` declarado em `storage.locations`; `theme.accent` corrigido para `blue`; tópicos do `get_feed` alinhados aos 10 canônicos; `SKILL.md` com `get_ticker_data` e tópicos corretos.
- Docs e licença: `LICENSE` MIT adicionado; 6 READMEs corrigidos (contagem real de fontes, remoção de fonte inexistente, exemplos por idioma, recursos reais) e strings editoriais de `it`/`de` corrigidas.
- Build/CI: `build.mjs` resolve a raiz do host via `MOMAI_SRC_DIR`/candidatos com erro explícito, assiste e reconstrói o runtime no `--watch`, grava `dist/package.json` CommonJS e minifica por padrão no build de produção; `tsconfig` sem paths mortos; workflow GitHub Actions adicionado com frozen install, typecheck, test, build e audit.
- Tamanhos após minificação (anteção de T-BUILD, ainda acima das metas advisory de 100/50/50 KiB): `dist/page.js` **195,1 KiB** (era ~317,6 KB), `dist/panel.js` **61,7 KiB** (era ~70,7 KB), `dist/widget-headlines.js` **109,1 KiB** (era ~172,6 KB), `dist/runtime.js` **142,1 KiB** (era ~178,3 KB), total 508,1 KiB. O carregamento dinâmico dos 6 locales e a meta de 100 KiB seguem como pendência de decisão de contrato do host.

### Testes, dependências e higiene (QA: 10 achados)

- Dependências: `@heroicons/react` removido, `react`/`react-dom` declarados em devDependencies (peers mantidos), `fast-xml-parser` e `vitest` atualizados, lock regenerado e compatível com `pnpm install` frozen; `pnpm audit` sem vulnerabilidades conhecidas.
- Testes: 35 arquivos/166 testes no baseline passaram a **73 arquivos/448 testes verdes + 4 todo**; testes de contrato de manifesto/rotas/tools/versão/accent/README/widget, paridade de locales, runtime network/SSRF/redirect/limites/timeouts, storage timeout, i18n, decay negativo, image cache e interações de UI; mocks de fetch/DNS herméticos e estado resetado entre testes.
- CI: workflow básico adicionado (não executado em GitHub neste ambiente local).
- Código morto/dead code: aliases/`amp;`/métodos IPC não usados removidos; `FeedSource.enabled` passa a filtrar o sync; `formatEditionDate` com fallback; script `diagnose` registrado no `package.json`.

## Impacto geral

- **Segurança:** redução estrutural de risco. Fechados SSRF em feed/discovery/OG/embed/redirects/DNS, protocolos não-web e credenciais em URLs, iframe fail-closed com sandbox enxuto, validação de URLs em todos os sinks da UI, markdown injection em respostas diretas, mass-assignment em perfil, recursão de share/clipboard e dependência vulnerable de produção. Auditoria de dependências zerada.
- **Integridade e confiabilidade:** menos perda silenciosa de dados (erros propagados/logados), caches limitados e versionados com migração, prune correto de datas ausentes/futuras, ranking sem perder dislikes, ticks/ticker com valores finitos e frescor real, paginação/sessões sem buracos e sincronização com backoff correto.
- **Acessibilidade e experiência:** navegação completa por teclado em matérias e ações, foco visível/restaurado, live regions, ticker pausável e respeitando reduced-motion, onboarding/settings consistentes e compartilhados, i18n correta para runtime/ticker/widget e tradução de 6 locales preservada.
- **Contrato e manutenção:** manifesto/runtime/SKILL/docs/locales passam a contar a mesma história e ganharam testes que impedem regressão de drift; build portátil, watch completo, minify ativo e CI; base de testes quase triplicou (166 -> 452 casos).
- **Peso do pacote:** minificação reduziu os bundles em cerca de 30-37% no total, embora as metas advisory de 100/50/50 KiB ainda não sejam atingidas por `page.js`/`runtime.js`/`panel.js`.

## Pendências e decisões fora deste lote

- **MD-17:** `package-extension.mjs` é compartilhado entre extensões; continua instalando dependências de produção já embutidas no worker bundled, ignora lockfile no staging, grava dois ZIPs e é Windows-only. Requer alteração coordenada fora deste repositório.
- **MD-06 (restante):** `page.js`/`runtime.js`/`panel.js` ainda excedem as metas advisory de tamanho; dividir/carregar locales dinamicamente depende do contrato síncrono de i18n do host e de decisão de arquitetura.
- **QA-07 / release:** a versão permanece `1.4.2` sobre um snapshot com as features locais de onboarding/proxy de imagens/manifesto; bump de versão, changelog e `.gitattributes`/line endings ficam para a decisão de release.
- **QA-05 / QA-06:** higiene completa de `any`/tipos e decomposição estrutural profunda de `runtime.ts` (~2.400 linhas após contrato de tools) e de `page.tsx` foram mitigadas parcialmente por extrações (helpers de perfil, ações, settings, hooks), mas seguem como refatoração ampla planejada.
- **QA-08:** workflow CI foi adicionado, porém lint (ESLint/Prettier) e coverage gates não foram configurados nesta rodada.
- **UI-18 (restante):** `srcSet`/`sizes` e otimizações de imagem condicionadas ao contrato do proxy não foram implementados; LRU, memoização, lista incremental e ticker enxuto foram entregues.
- **Testes `todo`:** restam 4 casos marcados como `todo` no harness de testes (documentação incremental de cenários futuros), sem falhas.

## Arquivos de relatório

- `TECHNICAL_DEBT_AUDIT.md`: auditoria consolidada (descartável, untracked).
- `TECHNICAL_DEBT_RESOLUTION_REPORT.md`: este relatório de execução e impacto (untracked).
