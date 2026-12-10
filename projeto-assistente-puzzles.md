# Assistente de Puzzles (sem nome): currículo, especificação e arquitetura

Versão 9 · 2026-12-10 · Status: desenho, sem código.

Fonte canônica: **Lichess** (nomes e chaves de tema, base de puzzles CC0). O estudo do usuário é a base metodológica. Marcações: **[Divergência]** = difere do estudo; **[Projeto]** = decisão própria, sem fonte externa.

---

## 0. Fatos de base (verificados em 2026-12-10)

| Item | Fato | Fonte |
|---|---|---|
| Tamanho | 6.217.718 puzzles, `lichess_db_puzzle.csv.zst`, atualizado em 2026-12-02 | database.lichess.org |
| Licença | CC0 | database.lichess.org |
| Colunas | PuzzleId, FEN, Moves, Rating, RatingDeviation, Popularity, NbPlays, Themes, GameUrl, OpeningTags, DailyDate | database.lichess.org |
| `Moves` | UCI. O 1º lance é do **adversário**; a FEN é a posição antes dele. Lances do jogador são "únicos lances"; qualquer lance que dê mate vence | database.lichess.org |
| Mate alternativo | O Lichess aceita qualquer lance que dê mate, em qualquer ponto da linha | lila `ui/puzzle/src/moveTest.ts` |
| Roque | O Lichess trata "rei captura torre" (ex.: e1h1) como roque equivalente | lila `moveTest.ts` |
| `Popularity` | −100 a 100, votos ponderados | database.lichess.org |
| Rating | Glicko-2 (tentativa = partida jogador × puzzle) | database.lichess.org |
| Chaves e nomes | `translation/source/puzzleTheme.xml` (EN) e `translation/dest/puzzleTheme/pt-BR.xml` | GitHub lichess-org/lila |

Limitação: o download da base foi bloqueado pela rede deste ambiente. As contagens por tema vêm da página oficial de temas. Limiares e metas de pacote são **propostas**, calibradas pelo build com o critério de aceitação de 4.3.

---

## 1. Correções ao estudo (nomes Lichess)

| Estudo | Chave Lichess | Rótulo Lichess PT-BR | Observação |
|---|---|---|---|
| Ataque duplo (garfo) | `fork` | Garfo (ou duplo) | No Lichess, "fork" = **uma** peça ataca duas ou mais peças. Ataque duplo com duas peças só tem tag quando nasce de uma descoberta (`discoveredAttack`). |
| Cravada | `pin` | Cravada | Uma tag só; absoluta × relativa é anotada no build (3.7). |
| Espeto (Raio-X) | `skewer` | **Raio X** | **[Divergência]** Espeto e raio-X são temas diferentes. A confusão vem da tradução PT-BR do Lichess, que chama `skewer` de "Raio X". No app: "Espeto · skewer". |
| Raio-X | `xRayAttack` | Ataque em raio X | Atacar/defender uma casa **através** de uma peça. Raro (22.430). |
| Sobrecarga | `deflection` | Desvio | **[Divergência]** Sem tag própria. A descrição **em inglês** de `deflection` diz 'Sometimes also called "overloading"' (a PT-BR não diz). Sobrecarga é treinada dentro de Desvio. |
| Eliminação da defesa | `capturingDefender` | Capture o defensor | — |
| Desobstrução | `clearance` | Lance útil | Tradução ruim; no app: "Desobstrução · clearance". |
| Lance silencioso | `quietMove` | Lance de preparação | — |
| Treino misto | `mix` (só na interface) | Combinação saudável | Não existe no CSV; definido em 2.6. |

Regra de UI: sempre **rótulo PT-BR claro + chave Lichess**.

---

## 2. Currículo

### 2.1 O que as fontes dizem
- **Método Steps** (Brunia e van Wijgerden; sumários da New in Chess). Passo 1: captura e mate. Passo 2: ataque duplo (dama; cavalo; torre, bispo, dama e rei), cravada, eliminação da defesa, ataque descoberto, mate em 2, mate com a torre, defesa contra mate. Passo 3: ataque descoberto e xeque duplo, ataque à peça cravada, eliminação da defesa, raio-X, defesa contra ataque duplo e contra cravada, ameaças. Passo 4: interferência, atrair ("Luring"), ímã ("The magnet"), bloquear, pensar à frente, "colocar a peça da frente e a de trás", eliminação da defesa, perseguir e mirar, desobstruir.
- **chess.com, plano iniciante:** a tarefa 1 começa por garfo/ataque duplo, cravada, espeto e ataque descoberto e indica a lição "Capturing Pieces" (apoia o Bloco 0). **Plano intermediário:** lições de desobstrução, ataque duplo, cravada e espeto, e mate sufocado.
- **Guia GM (ChessMood, no blog do Lichess):** um motivo por vez, depois padrões de mate, depois treino misto, revisando os próprios erros.
- **Contagem de puzzles por tema** no Lichess: só desempate. **[Crítica]** É um proxy fraco de frequência em partidas, porque as tags vêm de um gerador automático e se sobrepõem.
- **Perfil do usuário:** joga, mas é inconsistente. Por isso começa com segurança (peças penduradas, mate em 1), que é o passo 1 do Steps.

A sequência abaixo segue o Steps, com a ordem interna desempatada pelo chess.com. Cada desvio está justificado na linha.

### 2.2 Sequência

| # | Bloco | Tema (chave) | Puzzles Lichess | Dias | Fonte da posição | Pré-condições a reconhecer |
|---|---|---|---|---|---|---|
| 1 | 0 Segurança | `hangingPiece` | 252.603 | 3 | Steps 1 | Peça sem defensor ou atacada mais vezes do que defendida. |
| 2 | 0 Segurança | `mateIn1` | 912.293 | 3 | Steps 1 | Rei sem casas de fuga; xeques disponíveis. |
| 3 | 1 Básicos | `fork` | 836.007 | 7 | Steps 2; chess.com (1º) | Dois alvos sem defesa (ou Rei + peça) no alcance de uma peça; Rei e Dama em casas da mesma cor (cavalo). |
| 4 | 1 Básicos | `pin` | 385.905 | 7 | Steps 2; chess.com | Duas peças inimigas alinhadas; a de trás mais valiosa. |
| 5 | 1 Básicos | `skewer` | 142.862 | 5 | chess.com (iniciante, junto da cravada). [Projeto] antecipado em relação ao Steps, que o trata no passo 4 ("peça da frente e de trás"); a lição "X-ray" do passo 3 pode cobrir o espeto, mas seu conteúdo não foi verificado | Alinhamento com a peça da frente mais valiosa (frequente com Rei em xeque). |
| 6 | 1 Básicos | `capturingDefender` | 43.176 | 5 | Steps 2 (eliminação da defesa) | Alvo defendido por uma única peça capturável. |
| 7 | 1 Básicos | `discoveredAttack` | 329.114 | 7 | Steps 2; chess.com | Peça própria bloqueando linha de peça de longo alcance; a que sai cria segunda ameaça. |
| 8 | 1 Básicos | `backRankMate` | 209.848 | 5 | Steps 2 ("mate com a torre", "defesa contra mate") | Rei na 1ª/8ª fileira preso pelos próprios peões. |
| 9 | 1 Básicos | `mateIn2` | 825.000 | 7 | Steps 2; ChessMood (padrões de mate após os motivos) | Xeque forçante que tira casas de fuga; variantes `smotheredMate`, `anastasiaMate`, `arabianMate`. |
| 10 | 2 Intermediário | `doubleCheck` + `discoveredCheck` | 33.284 / 108.803 | 5 | Steps 3 | Ataque descoberto com xeque; xeque duplo obriga o Rei a mover. |
| 11 | 2 Intermediário | `xRayAttack` | 22.430 | 5 | [Projeto] depois do espeto, mesma geometria de linha; possivelmente coberto pela lição "X-ray" do Steps 3 (não verificado) | Peça de longo alcance que age através de peça inimiga. |
| 12 | 2 Intermediário | `trappedPiece` | 73.694 | 5 | [Projeto] sem lição identificada no Steps; depende só de visão de casas seguras | Peça sem casas seguras (bispo/cavalo na borda, dama infiltrada). |
| 13 | 3 Preparação | `attraction` | 227.251 | 5 | Steps 4 ("Luring", "The magnet") | Casa onde a peça inimiga (geralmente o Rei) fica vulnerável a garfo/mate. |
| 14 | 3 Preparação | `deflection` (inclui sobrecarga) | 274.988 | 7 | Steps 2–4 (no Steps, o desvio está dentro de "eliminação da defesa"); vem depois por ser a forma com sacrifício preparatório | Defensor com duas tarefas ou que pode ser forçado a sair. |
| 15 | 3 Preparação | `interference` | 23.459 | 5 | Steps 4 | Duas peças inimigas que se defendem por linha onde se pode interpor. |
| 16 | 3 Preparação | `clearance` | 82.468 | 5 | Steps 4; chess.com intermediário | Peça própria ocupando casa/linha necessária para outra tática. |
| 17 | 3 Preparação | `intermezzo` | 78.906 | 5 | [Projeto] exige checar lances forçantes antes da recaptura; pressupõe o hábito CCA formado | Recaptura "óbvia" esperada; existe lance forçante maior antes. |
| 18 | 4 Profundidade | `quietMove` | 261.064 | 5 | Steps 4 ("pensar à frente"), aproximado | Ameaça imparável sem xeque/captura. |
| 19 | 4 Profundidade | `defensiveMove` | 380.771 | 5 | Steps 2–3 (defesa contra mate, contra ataque duplo e contra cravada; "Threats"). Além do tema dedicado, entra como **cota de 15% desde o Bloco 1** (3.1) | Ameaça adversária concreta; só um lance segura. |
| 20 | 4 Profundidade | `zugzwang` | 64.599 | 5 | [Projeto] tema de final, mais abstrato | Final com poucos lances legais; qualquer lance piora. |

**Tema 10, tag-alvo composta:** `doubleCheck` e `discoveredCheck` juntas contam como a tag-alvo na regra de pureza. **Deduplicação:** puzzle com `doubleCheck` conta como xeque duplo, mesmo que também tenha `discoveredCheck`. A sessão sorteia 50% "xeque duplo" e 50% "xeque descoberto sem xeque duplo", sem repetir id.

Fora do currículo: `sacrifice`, `exposedKing`, `kingsideAttack`, `queensideAttack`, `advancedPawn`, `attackingF2F7` (contexto, não mecanismo), `collinearMove` (raro, 7.736), fases e aberturas (ficam como filtros opcionais). `promotion` (151.178): fora como tema próprio, porque o mecanismo que leva à promoção (desvio, interferência, atração, peão avançado) já é treinado nos temas; aparece no `mix`. [Crítica] Se o diagnóstico mostrar erros recorrentes de promoção, vira tema de 5 dias no Bloco 2. Os demais padrões de mate do Lichess (`hookMate`, `bodenMate`, `dovetailMate`, `cornerMate` etc.) e `mateIn3`+ entram só como variante `v` dos temas de mate e no `mix`.

**[Divergência]** O estudo prevê 5–7 dias por tema, com as três fases. O Bloco 0 usa 3 dias e não tem Aprofundamento, porque são padrões de 1 lance. O avanço antecipado (3.2) permite ciclos de 3 dias, abaixo dos 5 do estudo.

### 2.3 Duração
- Temas: 2×3 + 5×7 + 13×5 = **106 dias de fase nominais**. Mínimo com avanço antecipado: 2×2 + 14×3 + 4×5 = 66 (os 4 temas raros não têm avanço antecipado, ver 4.3).
- Woodpecker após os Blocos 1 a 4: 4–6 dias cada, ou seja, 16–24 dias.
- Total nominal ≈ 126 dias de fase (≈ 21 semanas a 6 por semana, ≈ 5 meses). Mínimo ≈ 82.
- **Duração esperada com a escada (3.2):** supondo +1 dia de extensão em metade dos temas e 1 repetição de ciclo em 3 temas, ≈ 126 + 10 + 18 ≈ **154 dias (≈ 6 meses)**. O app mostra a projeção real a partir do histórico.
- Depois: **Fase de Simulação** (`mix`), por tempo indefinido.

### 2.4 Faixas de dificuldade (por tema)

Cada tema tem seu próprio `R_t`, iniciado com o `R` global no 1º dia do tema (`R_t0`). **A faixa Básica é congelada em `R_t0`** durante todo o ciclo do tema, para que a métrica de avanço use uma dificuldade fixa, como o estudo pressupõe (se fosse móvel, o Elo levaria o acerto sempre para ≈ 92% sozinho). **Consequência assumida:** o acerto esperado já é ≈ 92% no início, então a métrica é na prática um teste de **fluência** (acertar rápido o nível básico), que é exatamente o que o estudo pede para a fase de imersão. Intermediário e Difícil usam o `R_t` atual. O treino misto usa `R`.

Acerto esperado pela fórmula Elo `1/(1+10^((Rp−R)/400))`, que aproxima o Glicko-2 com RD baixo:

| Nível | Faixa | Acerto esperado | Uso |
|---|---|---|---|
| Básico (congelada) | R_t0−600 a R_t0−300 | ≈ 97% a 85% (no início) | Imersão, reteste; métrica de avanço |
| Woodpecker | R−300 a R−100 | ≈ 85% a 64% | Conjuntos Woodpecker |
| Intermediário | R_t−200 a R_t | ≈ 76% a 50% | Aprofundamento |
| Difícil | R_t a R_t+250 | ≈ 50% a 19% | Aprofundamento (poucos e longos) |

Exemplo de faixas absolutas no 1º dia de qualquer tema:

| R | Básico | Intermediário | Difícil |
|---|---|---|---|
| 1.200 | 600–900 | 1.000–1.200 | 1.200–1.450 |
| 1.600 | 1.000–1.300 | 1.400–1.600 | 1.600–1.850 |
| 2.000 | 1.400–1.700 | 1.800–2.000 | 2.000–2.250 |

**Obtenção de R:** (a) o usuário informa o rating de **puzzles** do Lichess (não o de partidas; as duas escalas são diferentes e não se deve misturá-las) [Projeto]; ou (b) nivelamento adaptativo com 20 puzzles do pacote `mix`: começa em 1.200, ajusta ±200 nos 5 primeiros e ±100 depois; `R` = média do rating dos 10 últimos.
**Atualização:** Elo em que sucesso = acerto (o tempo não entra; vale só para a métrica). Atualizam R e R_t apenas as **primeiras tentativas em puzzles inéditos** (inclui o ciclo 1 do Woodpecker; exclui Leitner e ciclos ≥ 2). K de R: 32 nas 50 primeiras, depois 16. K de R_t: 32 nas 20 primeiras do tema, depois 16. Piso de 400. Mudar R manualmente afeta só temas ainda não iniciados.

**Inédito** = puzzle nunca tentado neste dispositivo/log, por id, em qualquer tema. Só tentativas em inéditos contam para a métrica e para o Elo. Reuso (3.6) é permitido, mas a tentativa fica marcada `reuse`.

**Clamp de faixa:** o manifesto traz, por tema, `minB` = menor degrau com ≥ 60 puzzles do perfil B. A faixa Básica vira `[max(R_t0−600, minB), max(R_t0−300, minB+300)]`. O mesmo vale para a faixa deslocada do passo 3 da escada (3.2). **Se o clamp tirar a faixa do nível básico** (topo acima de R_t0−200): primeiro aplica o afrouxamento do perfil B nesse tema; se ainda assim o topo passar de R_t0−200, a meta de acerto do tema passa a ser o acerto esperado no centro da faixa menos 5 pontos (mantendo o critério de tempo), e o app mostra "meta ajustada".

### 2.5 Filtros e pureza (propostos; calibrar no build)

| Filtro | Perfil B (básico) | Perfil G (geral) |
|---|---|---|
| `Popularity` | ≥ 80 | ≥ 70 |
| `NbPlays` | ≥ 1.000 | ≥ 300 |
| `RatingDeviation` | ≤ 90 | ≤ 100 |
| Comprimento | `oneMove` ou `short` | qualquer |
| Pureza | tag-alvo + no máximo 1 outra tag de mecanismo | tag-alvo |

No pacote `mix` não se aplica pureza (não há tag-alvo).

**Tags de mecanismo:** `fork pin skewer discoveredAttack discoveredCheck doubleCheck capturingDefender deflection attraction interference intermezzo clearance xRayAttack quietMove defensiveMove zugzwang trappedPiece hangingPiece collinearMove promotion underPromotion`. Nos temas que não são de mate, o perfil B também exclui puzzles com `mate`. Nos temas de mate, vale a mesma regra de no máximo 1 tag de mecanismo. Fases, comprimento, objetivo, origem e tags de contexto não contam.

**Afrouxamento** (temas raros), nesta ordem: NbPlays → Popularity → comprimento (aceita `long`) → pureza, até no mínimo NbPlays 100 e Popularity 50. Fica registrado no manifesto. No tema 10, o perfil B **não** exclui `mate`, porque xeque duplo e xeque descoberto costumam terminar em mate.

**[Crítica]** As tags do Lichess são automáticas e têm falsos positivos. A pureza mitiga, e o botão "tema não corresponde" exclui o puzzle.

### 2.6 Treino misto (`mix`)
Pacote próprio, amostrado de toda a base com o perfil G. Na Fase de Simulação, cada sessão sorteia 80% dos temas já estudados, com peso `(1 − m) + 0,1`, em que `m` é a taxa de acerto nas últimas 50 primeiras tentativas do tema (qualquer nível), em dobro para temas pendentes, e 20% do pacote `mix`. Não mostra o tema. A faixa é Intermediário e Difícil sobre `R`.

---

## 3. Especificação do app

### 3.1 Fases e cotas

| Duração | Imersão | Aprofundamento | Consolidação |
|---|---|---|---|
| 7 dias | 1–3 | 4–5 | 6–7 |
| 5 dias | 1–2 | 3–4 | 5 |
| 3 dias | 1–2 | — | 3 |

| Fase | Conteúdo | Cota para o dia contar |
|---|---|---|
| Imersão | Básicos, perfil B; cronômetro visível; modo cálculo opcional ([Divergência]: o estudo manda calcular a linha toda sempre; nos puzzles de 1–2 lances da Imersão o cálculo é curto, e o bloqueio custaria um toque por puzzle) | 50 primeiras tentativas |
| Aprofundamento | 70% Intermediário, 30% Difícil, perfil G; modo cálculo obrigatório; sem meta de tempo | 15 primeiras tentativas |
| Consolidação | (1) **Reteste:** 30 Básicos inéditos do tema, perfil B, faixa congelada; (2) erros do tema: fichas Leitner do tema, vencidas ou não, até 15, as mais antigas primeiro; (3) 15 puzzles do tema de pior métrica entre **todos os já estudados** [Projeto], perfil G, faixa Intermediário do R_t daquele tema, inéditos. No tema 1, o item 3 vira 15 Básicos inéditos do próprio tema | Reteste (30) + item 3 (15). Erros não contam para a cota |

- **Cota de defesa** (Blocos 1 a 3): 15% dos puzzles de Imersão e Aprofundamento são `defensiveMove` (perfil B, faixa Básica de R), além da cota do tema e sem contar para a métrica dele. Justificativa: o Steps treina defesa desde o passo 2, a falha típica de quem é inconsistente é ignorar ameaças, e o diagnóstico já tem a categoria "Defesa ignorada".
- **Dia de fase:** só conta quando a cota é cumprida. Pode somar várias sessões, mas conta no máximo 1 dia de fase por dia de calendário, para manter o espaçamento.
- **Teto da sessão** (45–90 min, configurável): ao atingir, a sessão encerra. Se a cota não foi cumprida, o dia continua aberto na próxima sessão.
- **Revisões Leitner** não contam para a cota. Uma sessão só de revisão não conta como dia de fase.
- **Dia de calendário:** fuso local do dispositivo no momento do evento, com virada às 04:00 [Projeto]; cada evento guarda o deslocamento de fuso.
- **Pausa de mais de 2 dias de calendário:** a próxima sessão começa com 15 min de revisão do tema atual.

### 3.2 Regra de avanço
- **Métrica** (duas condições sobre um bloco de 30 Básicos inéditos): (1) **acerto ≥ 90%** (≥ 27/30); (2) **≥ 80% dos acertos abaixo do corte de tempo**. Corte = **20 s** (estudo) para puzzles de 1 lance e 30 s para 2 lances.
  [Divergência] Exigir os dois ao mesmo tempo puzzle a puzzle ("≥ 90% corretos e < 20 s") derruba a chance de passar para ≈ 8% com 92% de acerto e 85% dos acertos rápidos, o que tornaria a escada a regra. O corte de 30 s para 2 lances também diverge do estudo, que fala só em "20 s" sem distinguir comprimento.
- **Janelas:** blocos consecutivos e fixos de 30 Básicos inéditos, contados desde o início do tema. Avanço antecipado: os 2 últimos blocos completos passam. Fim da Imersão nominal: decide o último bloco completo. Consolidação: decide o bloco do reteste.
- **Registro separado:** o app guarda e mostra acerto e taxa abaixo do corte separados, e diz qual dos dois reprovou.
- **Calibração do corte** [Projeto]: no Bloco 0 (puzzles de 1 lance), o app mede o percentil 80 dos tempos de acerto. Se passar de 20 s, propõe corte = esse valor, limitado a 30 s (e ×1,5 para 2 lances), registrado como `settingSet`. Depois dos 2 primeiros temas do Bloco 1, se mais de 50% das checagens reprovarem só pelo tempo, propõe nova revisão.
- **Ruído:** com n = 30, o desvio padrão de uma proporção de 90% é de ≈ 5,5 pontos. Por isso o avanço antecipado exige a métrica em **duas janelas seguidas e disjuntas de 30**; a checagem da Consolidação usa o reteste de 30. Com acerto real de 92%, a chance de ≥ 27/30 é ≈ 0,78, e de duas janelas seguidas ≈ 0,62, antes do critério de tempo; com a condição de tempo, o avanço antecipado será incomum, e isso é aceito. Se o reteste não tiver 30 inéditos mesmo após alargar a faixa para baixo (3.6), vale com n ≥ 20; abaixo disso, a checagem é adiada até haver inéditos (próxima versão de pacote).
- **Tempo:** conta de quando a posição fica jogável até o último lance do jogador, **incluindo o tempo de cálculo** do modo "calcule antes de mover". Fica pausado durante as respostas automáticas do adversário e com a aba oculta. [Crítica] Há tensão entre os 20 s e "calcular a linha toda": no nível básico, calcular rápido é o objetivo; o cálculo sem pressa fica no Aprofundamento, que não tem meta de tempo.
- **Avanço antecipado:** se a métrica vier antes do fim da Imersão, a Imersão termina. Aprofundamento (≥ 1 dia de fase, exceto nos temas de 3 dias, que não o têm) e Consolidação (≥ 1 dia) continuam obrigatórios.
- **Se a métrica não vier**, a escada tem fim [Projeto]:
  1. Imersão +1 dia, até +2.
  2. Segue o ciclo; a métrica é checada de novo no reteste da Consolidação (30 Básicos inéditos).
  3. Ainda falhando: repete o ciclo uma vez, com a faixa Básica descendo 100 pontos (R_t0−700 a R_t0−400, com o clamp de 2.4). Nesse ciclo repetido, se faltarem inéditos, a Imersão usa reuso (não conta para a métrica) e só o reteste decide.
  4. Ainda falhando: avança, com o tema marcado como **pendente**. Temas pendentes recebem peso dobrado no treino misto e entram com prioridade no Woodpecker do bloco.

### 3.3 Acerto, falha e modo cálculo
- Qualquer lance do jogador fora da solução = **falha**, em qualquer ponto da linha. Exceções, como no Lichess: (a) qualquer lance que dê mate é acerto; (b) roque: o lance do usuário e o da solução são normalizados para a mesma forma (o chessops usa internamente "rei captura torre") antes de comparar.
- **Modo "calcule antes de mover":** peças bloqueadas até tocar em "Calculei a linha", que registra o tempo de cálculo. Opcional: digitar a linha em SAN; o app compara e marca "completo", "parcial" ou "errado". Lembrete escondível: **Xeques · Capturas · Ameaças**.
- Sem "tentar de novo" na mesma tentativa.

### 3.4 Diagnóstico de erro (obrigatório após falha)
Categorias: **Visualização** · **Padrão desconhecido** · **Defesa ignorada** · **Pressa**.
[Divergência] "Pressa" (moveu sem calcular até o fim) foi adicionada. É o erro descrito na seção de cálculo do estudo, e as três categorias originais não o cobrem.
Depois: solução passo a passo, card de pré-condições, link "analisar no Lichess" (FEN).

### 3.5 Revisão espaçada (Leitner)
- Qualquer puzzle errado (Imersão, Aprofundamento, Consolidação, misto; exceto nivelamento e Woodpecker, que já repete o conjunto) → caixa 1. Intervalos: 1, 3, 7 e 21 dias.
- Ficha revista antes de vencer (na Consolidação): acerto não muda a caixa nem a data; erro volta para a caixa 1.
- Acerto sobe uma caixa; erro volta à caixa 1. Sai depois de acertar na caixa de 21 dias (Básicos exigem tempo abaixo do corte).
- A revisão vem primeiro e ocupa no máximo 30% do teto da sessão. O excedente passa para o dia seguinte, os mais antigos primeiro. Acúmulo maior que 3 tetos (convertido em fichas pela mediana do tempo por ficha revisada; antes de haver histórico, 40 fichas por teto): a próxima sessão é só de revisão (não conta como dia de fase).

### 3.6 Algoritmo do seletor (por sessão)
1. Fila Leitner vencida, até 30% do teto.
2. Conteúdo da fase atual até a cota, nesta ordem: (a) **inéditos** do pacote do tema, com o perfil exigido, na faixa do nível, não excluídos; (b) alargamento da faixa; (c) reuso dos acertados há mais tempo e não vistos há 30 dias, marcado `reuse`.
3. Dentro do conjunto elegível, alterna as variantes (3.7) em round-robin, priorizando a variante de menor cobertura; desempate aleatório.
4. Alargamento: na faixa **Básica, só para baixo** (−100, −200, −300; para cima no máximo +50), para não fugir dos ≈ 92% de acerto esperado. Nas demais, ±100 até ±300.
5. Cota cumprida e ainda há tempo: oferece continuar, até 20 puzzles a mais por dia (contam para a métrica, não para dias).

### 3.7 Variações geométricas
O build anota em cada puzzle `v = [peça, setor, subtipo]`. **Lance-chave** = 1º lance do jogador. Peça: `P N B R Q K`. Setor pela coluna de destino: `q` a–c, `c` d–e, `k` f–h. Subtipo: `abs`/`rel` em `pin`; `chk` em ataque descoberto com xeque; `dbl`/`disc` no tema 10; nos temas de mate, o padrão (`backRank`, `smothered`, `anastasia`, `arabian`, `hook`, `other`…); vazio nos demais. [Projeto] "Variações geométricas" foi interpretado como cobertura por peça, setor e subtipo; espelhamento ou troca de cores não são gerados, porque os puzzles reais já variam nisso. A tela de progresso mostra a cobertura por peça e setor.

### 3.8 Woodpecker (por bloco)
- Conjunto fixo de **80 puzzles inéditos** dos temas do bloco (prioridade para temas pendentes), na faixa Woodpecker, perfil G. Congelado no dispositivo, com cópia completa. Os puzzles ficam marcados como vistos; o ciclo 1 atualiza R e R_t, mas nenhuma tentativa Woodpecker entra na métrica de avanço.
- Ciclo 1 sem limite (≈ 1,5–2 h). Um ciclo pode atravessar sessões e dias, com o tempo somado; o teto da sessão continua valendo. No máximo 1 ciclo concluído por dia de calendário. Meta de cada ciclo seguinte: ≤ 50% do tempo do anterior.
- Tempo do ciclo = soma dos tempos de todos os puzzles; um puzzle errado soma o tempo gasto até o erro mais 30 s de penalidade [Projeto], para que chutar não reduza o tempo.
- Encerra quando o conjunto for resolvido numa única sessão com ≥ 90% de acerto, ou quando o ganho entre ciclos ficar abaixo de 10% **com acerto ≥ 85% no último ciclo** [Projeto]. Duração típica: 4–6 dias. Na prática, a saída normal será o platô (< 10%): resolver 80 puzzles numa sessão de 45 min exige ≤ 34 s por puzzle.
- [Divergência] O método original usa conjuntos de centenas de puzzles. Aqui o conjunto foi reduzido para caber em sessões de 45–90 min.

### 3.9 Telas
1. **Hoje:** tema, fase, dia X/N, cota, revisões pendentes.
2. **Treino:** tabuleiro, cronômetro, modo cálculo, lembrete CCA.
3. **Pós-erro:** diagnóstico, solução, pré-condições.
4. **Card de tema:** pré-condições, variações, 3 exemplos-modelo.
5. **Progresso:** por tema (métrica, R_t, cobertura, pendente), erros por categoria, evolução de R.
6. **Woodpecker:** conjunto, ciclo, tempo × meta.
7. **Configurações:** R, teto de sessão, exportar/importar.

Fora de escopo na v1: engine, análise das próprias partidas, contas, multiusuário.

---

## 4. Arquitetura (custo zero)

### 4.1 Visão geral
```
GitHub (repo PÚBLICO, licença GPL-3.0)
 ├─ tools/build_packs.py               (Python)
 ├─ app/                               (Vite + TypeScript + Preact)
 ├─ .github/workflows/packs.yml     (cron mensal + manual)
 │    (permissions: contents: write, para criar a Release)
 │    1. HEAD no CSV do Lichess → data pelo Last-Modified;
 │       plano B: data impressa na página da base ou hash do arquivo
 │    2. se for mais nova que a última Release "packs-AAAA-MM-DD":
 │       baixa, roda build_packs.py e publica os pacotes (zip)
 │       como asset de uma nova Release com essa tag
 └─ .github/workflows/deploy.yml    (push na main, workflow_dispatch e
      workflow_call no fim do packs.yml; eventos criados com
      GITHUB_TOKEN não disparam outros workflows)
      1. baixa o asset da Release de pacotes mais recente
      2. npm ci && npm run build
      3. publica app/dist no GitHub Pages (actions/deploy-pages)
                │
                ▼
GitHub Pages ──HTTPS──> navegador (PWA, celular e PC)
                          ├─ Service Worker: cache offline do app e dos pacotes
                          └─ IndexedDB: log de eventos e caches derivados
```
Os pacotes **não são commitados** nem dependem do cache do Actions (que expira): ficam versionados como asset de Release. Permissões: o job do `packs.yml` que cria a Release usa `contents: write`; o job que chama o deploy por `workflow_call` declara `contents: read, pages: write, id-token: write` (um workflow chamado não recebe mais permissão que o job chamador); o `deploy.yml` declara o mesmo, e o ambiente `github-pages` aceita deploy só da branch padrão. Só o `packs.yml` regera pacotes, e um push comum nunca troca a versão dos dados. **[Crítica]** O GitHub desativa workflows agendados em repositório público depois de 60 dias sem atividade. Se isso acontecer, os pacotes continuam válidos; basta reativar o cron ou rodar o `packs.yml` à mão. O app mostra a data da base (manifesto) nas Configurações.

### 4.2 Escolhas

| Decisão | Escolha | Por quê | Alternativa |
|---|---|---|---|
| Licença | GPL-3.0, repo público | chessground e chessops são GPL-3.0-or-later. Servir o JS ao público conta como distribuição, o que exige oferecer o código. Repo público cumpre isso de graça e é requisito do GitHub Pages grátis | Repo privado + Cloudflare Pages (oferecendo o código a quem pedir, ou site fechado com Cloudflare Access; verificar o plano grátis) |
| Hospedagem | GitHub Pages | Grátis com repo público; 1 GB de site, 100 GB/mês de banda (soft); deploy via Actions | Cloudflare Pages (20.000 arquivos, 25 MiB/arquivo) |
| CI | GitHub Actions | Runners padrão gratuitos em repo público | Rodar o build local |
| Tabuleiro | chessground | Tabuleiro do Lichess, bom no celular | — |
| Regras | chessops | Também da organização lichess-org (autor Niklas Fiekas; o chessground é de Thibault Duplessis), mesma licença GPL; UCI/SAN; normalização de roque | chess.js (BSD-2): exige adaptar o roque |
| UI | Preact + TS + Vite | Leve no celular | React: mais pesado |
| Persistência | IndexedDB (`idb`) | Volume e índices | localStorage: limite baixo, síncrono |
| Offline | PWA (vite-plugin-pwa) | Treino offline e instalação. Precache só do app (o padrão do plugin limita 2 MiB por arquivo); `manifest.json` em NetworkFirst; `{tema}.json` em CacheFirst num cache com o nome da versão do manifesto, e as versões antigas são apagadas | — |

O conteúdo publicado não é sensível: os puzzles são CC0 e o progresso fica só no dispositivo.

### 4.3 Pipeline de dados
1. Stream do `.csv.zst` (`zstandard` + `csv`), sem descompactar em disco.
2. Para cada tema e para `mix`: aplica os perfis B e G, agrupa em **12 degraus de 200 pontos** (400–600, …, 2.600–2.800) e amostra de forma estratificada. A semente muda a cada versão da base, para trazer variedade. Os puzzles já usados ficam copiados no dispositivo.
3. **Metas por degrau:** perfil B 300, perfil G 100 (`mix`: G 800; `defensiveMove`: B 900, porque também abastece a cota de defesa de 15% dos Blocos 1–3, ≈ 500 Básicos inéditos, e o tema 19 reserva no início dele os seus 30 de reteste). A faixa Básica cobre cerca de 1,5 degrau, ou ≈ 450 puzzles. Consumo de Básicos inéditos num tema de 7 dias: ciclo normal = Imersão 3 × 50 + "continuar" até 3 × 20 + reteste 30 ≈ 240; com as 2 extensões (+140) ≈ 380, mais o reteste da faixa deslocada (30), que se sobrepõe 200 pontos à faixa original e por isso também consome inéditos dela. A repetição do ciclo (passo 3 da escada) usa a faixa deslocada e, se faltar, reuso; só o reteste dela exige inéditos (≥ 20). A faixa Intermediário/Difícil cobre cerca de 2 degraus (≈ 200).
4. Anota as variantes com `python-chess`.
5. Grava `{tema}.json` e `manifest.json`.
6. **Clamp e falha:** o build calcula `minB` por tema (2.4) e só falha se um tema tiver, no total, menos de 300 puzzles B ou 300 G. Degraus vazios não travam o deploy; ficam registrados no manifesto.
7. **Critério de aceitação** (para recalibrar os limiares com as contagens reais): nos degraus de 400 a 2.000 (cobre a faixa Básica de R entre ≈ 1.000 e 2.300), o perfil B precisa de ≥ 200 por degrau nos temas comuns (≈ 300 na faixa, acima do ciclo normal de 240) e ≥ 80 nos raros (`capturingDefender`, `interference`, `xRayAttack`, `doubleCheck`), depois do afrouxamento. Abaixo disso, o build emite **alerta de recalibração** (a falha é só a do item 6). Fora dessa faixa, só aviso.
   **Regra dos temas raros:** ≈ 120 Básicos na faixa não cobrem o ciclo normal (2 × 50 + 2 × 20 + 30 = 170), muito menos a escada completa (≈ 340). Por isso, nesses quatro temas, a Imersão pode usar reuso desde o início e a métrica é medida **só no reteste** (30 inéditos reservados no início do tema, com os ids gravados em `themeStarted` e os dados copiados no store `puzzles`, imunes à troca de pacote; n ≥ 20 se não houver 30).

**Esquema de `{tema}.json`:**
```json
{ "theme": "fork", "version": "2026-12-02", "fields": ["id","fen","moves","rating","plays","len","prof","tags","v"],
  "rows": [["<id>","<FEN>","<lances UCI>",1450,2300,2,"BG",["fork"],["N","k",""]]] }   // linha ilustrativa
```
`len` = número de lances do jogador. `prof` = `"B"`, `"G"` ou `"BG"`. `tags` = só as de mecanismo. `v` = variante (3.7).

**`manifest.json`:** `{ version, dbDate, seed, generatedAt, themes: { fork: { file, bytes, minB, counts: {B:[12 degraus], G:[12]}, relaxed: {...} } } }`.

**Variedade na Fase de Simulação:** ≈ 1.800 puzzles de `mix` na faixa I/D de um usuário (450 pontos ≈ 2,25 degraus × 800), mais os G dos temas estudados, duram alguns meses. A variedade de longo prazo vem da semente nova a cada versão mensal da base.

**Tema 10:** um pacote combinado `discoveredCheck+doubleCheck.json`, com `v[2]` = `dbl` ou `disc` (regra de deduplicação em 2.2). São 20 pacotes de tema, um por linha do currículo.

**Tamanho:** 20 pacotes × 12 × 400 + 12 × 800 (`mix`) + 12 × 600 (B extra de `defensiveMove`) ≈ 113 mil registros × ≈ 140 bytes ≈ 16 MB brutos (≈ 5–6 MB com gzip). Por tema ≈ 670 KB, carregados sob demanda. Temas raros terão menos.

### 4.4 Modelo de dados local (IndexedDB)

Todo estado do usuário é um **evento imutável** no store `events`: `{id: UUID, deviceId, ts, type, payload}`.

| type | payload |
|---|---|
| `attempt` | puzzleId, theme, phase, level (`B`/`I`/`D`/`W`/`L`/`M`/`N` = básico, intermediário, difícil, Woodpecker, Leitner, misto, nivelamento), reuse, calcMode, timeMs, calcMs, success, wrongMoveIdx, puzzleRating, userRatingBefore (R_t), tzOffset |
| `errorTagged` | attemptId, category |
| `settingSet` | key, value (inclui R manual e teto de sessão) |
| `placementDone` | R |
| `woodpeckerCreated` | setId, block, puzzles **com dados completos** |
| `woodpeckerCycleDone` | setId, cycle, totalMs, acertos |
| `puzzleExcluded` | puzzleId, motivo |
| `themeStarted` | theme, R_t0, faixa Básica congelada (após clamp), meta (90% ou ajustada), corte de tempo, ids reservados para o reteste (todos os temas, com dados copiados no store `puzzles`) |
| `phaseDecision` | theme, decisão (avançar de fase, estender, repetir ciclo, marcar pendente, avançar de tema) |

- O estado atual (tema, fase, dia, R, R_t, Leitner, métricas) é o **fold** dos eventos ordenados por `(ts, id)`, guardado em cache no store `derived` e sempre recalculável.
- **Fatos fixos:** `themeStarted` e `phaseDecision` são decisões tomadas; o fold as aplica como estão e nunca as reavalia. Assim, juntar logs depois não muda R_t0, a faixa nem fases já decididas. Só o que ainda está aberto (dia de fase atual, métrica corrente, Leitner) é recalculado.
- **Uso paralelo nos dois aparelhos** (offline, antes de sincronizar): é permitido. Na união, um puzzle tentado nos dois conta como inédito só na tentativa de menor `(ts, id)`; a outra vira `reuse` e sai da métrica. Se os dois aparelhos tiverem decisões conflitantes para o mesmo tema (ex.: um avançou, o outro estendeu), vale a de menor `ts` e a outra fica registrada como ignorada. [Crítica] O jeito simples de evitar isso é sincronizar (exportar/importar) ao trocar de aparelho, e o app lembra disso ao abrir.
- Store `puzzles`: cópia dos puzzles já usados. Revisão e Woodpecker não dependem da versão do pacote.
- Conflito de configuração: vence o evento mais recente.

### 4.5 Celular ↔ PC
- v1: exportar/importar um JSON com os eventos e os puzzles copiados. O merge é a união por `id`, sem conflito de eventos; os efeitos sobre o estado seguem as regras de 4.4. Lembrete se o último backup tiver mais de 7 dias.
- v2 (opcional, grátis): endpoint de sync em Cloudflare Worker + D1/KV, com o mesmo merge. Verificar os limites do plano grátis antes.

### 4.6 Riscos técnicos

| Risco | Mitigação |
|---|---|
| **iPhone/Safari:** a ITP do WebKit apaga dados gravados por script de sites não visitados em 7 dias de uso; o app na tela inicial tem armazenamento e contagem próprios; há também despejo por LRU | No iOS, o treino **só roda instalado** (`display-mode: standalone`). Na aba do Safari, só aparece a instrução de instalar. `navigator.storage.persist()` (Safari 17+). Lembrete de backup |
| Tags erradas | Pureza + "tema não corresponde" |
| Tema raro com poucos puzzles | Afrouxamento registrado; alargamento de faixa |
| Atualização de pacote | Puzzles usados copiados localmente |
| Roque e mate alternativo | Normalização e regra de mate, como no Lichess |

---

## 5. Próximos passos
1. Você revisa este documento.
2. Rodar o workflow e recalibrar os limiares pelo critério de 4.3.
3. Protótipo vertical do tema `fork` (Imersão, diagnóstico, progresso, export).

## Fontes
- Base e formato: https://database.lichess.org/
- Temas e contagens: https://lichess.org/training/themes
- Chaves, PT-BR e regras de lance: https://github.com/lichess-org/lila (translation/source/puzzleTheme.xml; translation/dest/puzzleTheme/pt-BR.xml; ui/puzzle/src/moveTest.ts)
- Steps: https://newinchess.com/manual-for-chess-trainers-step-2 · https://www.newinchess.com/manual-for-chess-trainers-step-3 · https://www.newinchess.com/manual-for-chess-trainers-step-4
- chess.com: https://www.chess.com/article/view/study-plan-for-beginners-tactics2 · https://www.chess.com/article/view/study-plan-for-intermediate-players-tactics2
- Guia GM: https://lichess.org/@/Avetik_ChessMood/blog/grandmaster-guide-to-learn-and-improve-chess-tactics/OWiLGU7I
- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- Cloudflare Pages: https://developers.cloudflare.com/pages/platform/limits/
- chessground: https://www.npmjs.com/package/chessground
- WebKit: https://webkit.org/?p=14403 e o post "Full Third-Party Cookie Blocking and More" (2020, limite de 7 dias)
