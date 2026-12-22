# AIChess

Treino de táticas de xadrez em três etapas: **entender** (currículo de 20 temas, Steps + chess.com, com métrica de avanço e revisão Leitner dos erros), **automatizar** (método Woodpecker completo ao fim de cada bloco: conjunto fixo, 7 ciclos de 28 a 1 dia, com folga entre eles) e **aplicar** (treino misto sem mostrar o tema). Puzzles da base CC0 do [Lichess](https://database.lichess.org/). PWA que funciona offline no celular e no PC; o progresso fica só no dispositivo.

A especificação completa está em [projeto-assistente-puzzles.md](projeto-assistente-puzzles.md) (as seções citadas no código, como §3.2, referem-se a ela).

## Recursos

- Guia do método na primeira abertura (e em Config → Como funciona o método), com o plano inteiro e o porquê de cada etapa. As telas Hoje e Woodpecker mostram sempre "o que estamos fazendo" e "por quê".
- Woodpecker com montagem guiada (horas por semana → tamanho do conjunto e carga por dia), meta diária, folga entre ciclos, ordem embaralhada a partir do ciclo 2 e registro por ciclo (tempo, média, acertos, erros e esquecidos). O conjunto fica na faixa de 65–85% de acerto esperado no ciclo 1, e o app avisa se o ciclo caminhar para fora dela.
- Apresentação de cada tema antes de começar: por que ele vem agora, a ideia, como reconhecer, como executar, erros comuns e 3 exemplos com solução.
- Modo "calcule antes de mover" no tabuleiro: você joga a linha com os dois lados num rascunho. Só os seus lances decidem o acerto; prever outra defesa não reprova.
- Sincronização entre aparelhos por um Gist secreto do GitHub (token com escopo `gist`, guardado só no aparelho). O merge é a união dos eventos.
- Rating de puzzles importado pelo usuário do Lichess (API pública, sem login) e cores de tabuleiro.

## Aparelhos

Feito e testado para **Firefox** no Android (Samsung S24 Ultra) e no Linux.

- Android: botão voltar fecha o treino, o tema ou o guia em vez de sair do app; tela não apaga durante o treino; vibra ao errar. Instalação: menu ⋮ → *Instalar*.
- PC: tabuleiro e painel lado a lado em telas largas; atalhos `Enter` (próximo / calculei), `1`–`4` (diagnóstico do erro), `Backspace` (desfaz no rascunho).
- Armazenamento persistente: pedido uma vez ao fim do guia (e em Config), para o Firefox não apagar o progresso.
- Offline e instalação exigem HTTPS (GitHub Pages). Pelo IP da rede local (`http://192.168.…`) o app funciona, mas sem modo offline.

## Estrutura

```
tools/build_packs.py     gera os pacotes de puzzles a partir do CSV do Lichess (§4.3)
app/src/core/            regras puras e testadas: currículo, fold dos eventos, avanço, seletor, jogada
app/src/data/            IndexedDB (log de eventos) e carregamento dos pacotes
app/src/ui/              telas (Preact + chessground)
.github/workflows/       packs.yml (mensal: Release packs-AAAA-MM-DD) e deploy.yml (GitHub Pages)
```

## Desenvolvimento

Requer Node 24 (`mise install`) e Python 3.11+.

```sh
# pacotes de puzzles (≈ 300 MB de download, ≈ 2 min)
curl -LO https://database.lichess.org/lichess_db_puzzle.csv.zst
python -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
.venv/bin/python tools/build_packs.py lichess_db_puzzle.csv.zst --version 2026-12-01 --out app/public/packs

# app
cd app && npm ci
npm test          # testes do núcleo
npm run dev       # http://localhost:5173
```

Testes do pipeline: `.venv/bin/pytest tools`.

## Publicação

1. O repositório precisa ser **público** (GitHub Pages grátis; a licença GPL do chessground/chessops exige oferecer o código).
2. Em *Settings → Pages*, escolha **GitHub Actions** como fonte.
3. Rode o workflow **packs** manualmente uma vez. Ele cria a Release `packs-…` e chama o deploy.
4. Depois disso, todo push na `main` publica o app, e o cron mensal atualiza os pacotes quando o Lichess publica uma base nova.

## Licença

GPL-3.0-or-later. Puzzles: Lichess, CC0.
