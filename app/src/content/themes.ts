// Apresentação de cada tema (mostrada antes do 1º puzzle do tema). A "transição" explica por
// que o tema vem agora e como ele se apoia no anterior (ordem e fontes no §2.2).

export interface ThemeIntro {
  transition: string;
  idea: string;
  recognize: string[];
  how: string[];
  pitfalls: string[];
}

export const INTROS: Record<string, ThemeIntro> = {
  hangingPiece: {
    transition:
      'Todo o currículo começa pela segurança, como o passo 1 do método Steps. Antes de procurar combinações bonitas, é preciso nunca deixar de ganhar material de graça e nunca entregar o seu. Para quem joga de forma inconsistente, esta é a fonte nº 1 de pontos perdidos.',
    idea: 'Uma peça "pendurada" é uma peça que pode ser capturada sem custo: ou não tem defensor, ou é atacada mais vezes do que é defendida, ou é atacada por uma peça de valor menor (um cavalo defendido, atacado por um peão, continua perdendo material).',
    recognize: [
      'Depois de cada lance do adversário, pergunte: o que ele deixou sem defesa?',
      'Conte atacantes e defensores de cada peça atacada.',
      'Compare valores: peão (1) < cavalo = bispo (3) < torre (5) < dama (9).',
      'Uma peça que acabou de se mover costuma deixar algo para trás sem proteção.',
    ],
    how: [
      'Varra o tabuleiro peça por peça do adversário, não só a região onde está a ação.',
      'Antes de capturar, confira se a captura não deixa a sua própria peça pendurada ou o seu rei exposto.',
      'Se duas capturas são possíveis, prefira a que ganha mais material com segurança.',
    ],
    pitfalls: [
      'Capturar uma peça "pendurada" que é na verdade uma isca (há uma tática por trás).',
      'Olhar só para as capturas com a dama e esquecer peões e peças menores.',
    ],
  },
  mateIn1: {
    transition:
      'Ainda no Bloco 0 (segurança), o segundo padrão de um lance é o mate. Ganhar material importa, mas o mate encerra a partida. Treinar mate em 1 cria o hábito de olhar primeiro para o rei adversário: os Xeques vêm antes no lembrete Xeques · Capturas · Ameaças.',
    idea: 'Um xeque é mate quando o rei não pode fugir, a peça que dá xeque não pode ser capturada e não há como interpor uma peça.',
    recognize: [
      'Rei sem casas de fuga (preso pelas próprias peças, pela borda ou por peças suas).',
      'Liste todos os xeques disponíveis — todos, inclusive os que parecem absurdos ou sacrificam material.',
      'Fileira de trás fraca, rei encurralado na borda, casas escuras/claras sem defesa.',
    ],
    how: [
      'Para cada xeque, verifique as três saídas: fugir, capturar o atacante, interpor.',
      'Se uma das saídas existe, descarte e vá para o próximo xeque.',
      'Comece pelos xeques das peças mais "fortes" perto do rei: dama e torres.',
    ],
    pitfalls: [
      'Esquecer uma casa de fuga na diagonal.',
      'Não perceber que a peça que dá xeque está defendida apenas na aparência (pode ser capturada pelo rei).',
    ],
  },
  fork: {
    transition:
      'Com a segurança em dia, começa o Bloco 1: os motivos táticos básicos. O garfo vem primeiro porque é o mais frequente e porque une os dois hábitos do Bloco 0: atacar o rei (xeque) e ganhar material (a peça que fica sem defesa).',
    idea: 'Garfo é quando uma única peça ataca dois ou mais alvos ao mesmo tempo. O adversário só consegue salvar um. No Lichess, "fork" é sempre uma peça só atacando duas ou mais.',
    recognize: [
      'Dois alvos sem defesa, ou o rei + uma peça, no alcance de uma mesma peça sua.',
      'Cavalo: alvos em casas da mesma cor, a distância de "um salto" de uma casa em comum.',
      'Dama e peões também garfam muito; o rei garfa em finais.',
      'Peças valiosas (rei, dama, torres) em casas da mesma cor, a dois saltos de cavalo uma da outra: existe uma casa que alcança as duas.',
    ],
    how: [
      'Encontre os alvos primeiro; depois procure a casa que ataca os dois.',
      'Verifique se a casa do garfo é segura — ou se vale a pena até sacrificar a peça.',
      'Prefira garfos com xeque: o adversário não tem tempo de reagir.',
    ],
    pitfalls: [
      'O garfo funciona, mas a casa do garfo está defendida e você perde a peça.',
      'O adversário salva um alvo com um xeque ou um contra-ataque (lance intermediário).',
    ],
  },
  pin: {
    transition:
      'O garfo usa uma peça contra duas peças soltas. A cravada usa as linhas: em vez de dois alvos em casas quaisquer, dois alvos alinhados. É o segundo motivo do Steps e do plano do chess.com, e prepara o espeto e o raio X.',
    idea: 'Cravada é quando uma peça não pode (absoluta) ou não deve (relativa) sair do lugar porque exporia uma peça mais valiosa atrás dela. Cravada absoluta: atrás está o rei, e sair é ilegal.',
    recognize: [
      'Duas peças inimigas na mesma coluna, fileira ou diagonal, com a de trás mais valiosa.',
      'Rei e dama na mesma linha que pode ser ocupada por um bispo, torre ou dama sua.',
      'Peças já cravadas são alvos: ataque-as de novo (de preferência com um peão).',
    ],
    how: [
      'Crave e depois ataque a peça cravada mais uma vez: ela não pode fugir.',
      'Use a cravada para remover um defensor: a peça cravada "não defende" de verdade.',
      'Na cravada relativa, confira se o adversário não pode simplesmente sair e aceitar a troca.',
    ],
    pitfalls: [
      'Tratar uma cravada relativa como absoluta — a peça pode sair se isso criar uma ameaça maior.',
      'Cravar com uma peça que pode ser atacada ou trocada imediatamente.',
    ],
  },
  skewer: {
    transition:
      'Logo após a cravada vem o seu "espelho" (como no plano do chess.com). A geometria é a mesma — duas peças alinhadas —, mas invertida: na cravada a peça mais valiosa está atrás; no espeto, está na frente.',
    idea: 'Espeto: você ataca uma peça valiosa que, ao sair da linha, expõe a peça de trás, que é capturada. Na tradução do Lichess o tema aparece como "Raio X", mas raio X é outro motivo (tema 11).',
    recognize: [
      'Rei ou dama na frente, outra peça atrás, na mesma linha.',
      'Muito comum com xeque: o rei precisa sair e a peça de trás cai.',
      'Finais com torres e reis expostos (espeto de torre ao longo da fileira).',
    ],
    how: [
      'Procure linhas que atravessam duas peças inimigas.',
      'Ataque a da frente com uma peça de longo alcance (bispo, torre, dama).',
      'Garanta que a peça que dá o espeto não seja simplesmente capturada.',
    ],
    pitfalls: [
      'Confundir com cravada: se a da frente vale menos, é cravada, não espeto.',
      'O adversário interpõe uma peça defendida na linha.',
    ],
  },
  capturingDefender: {
    transition:
      'Garfos, cravadas e espetos atacam peças. Agora você aprende a atacar a defesa. Se um alvo está protegido por uma única peça, eliminar essa peça deixa o alvo pendurado — de volta ao padrão do tema 1, mas criado por você.',
    idea: 'Capturar (ou trocar) a peça que defende algo importante: depois disso, o que ela defendia fica sem proteção ou o mate passa a funcionar.',
    recognize: [
      'Um alvo atacado por você e defendido por uma única peça.',
      'Um defensor capturável (mesmo que a troca pareça igual ou até perca material).',
      'Peças que defendem casas de mate.',
    ],
    how: [
      'Pergunte "quem defende isto?" e depois "posso capturar quem defende?".',
      'Faça a captura do defensor primeiro; ganhe o alvo no lance seguinte.',
      'Calcule a troca toda: às vezes você entrega uma torre pelo defensor e ganha mais.',
    ],
    pitfalls: [
      'Esquecer que há um segundo defensor.',
      'A recaptura do adversário vem com xeque ou ameaça e você não tem tempo de pegar o alvo.',
    ],
  },
  discoveredAttack: {
    transition:
      'Até aqui cada ameaça vinha de uma peça. No ataque descoberto, um único lance cria duas ameaças vindas de peças diferentes: é a forma de "ataque duplo com duas peças" que o Lichess reconhece. É o motivo mais forte do Bloco 1.',
    idea: 'Uma peça sua está na frente de uma peça de longo alcance (bispo, torre, dama). Ao mover a da frente, a de trás passa a atacar — e a que se moveu pode criar uma segunda ameaça.',
    recognize: [
      'Peça sua bloqueando a linha de uma peça sua de longo alcance que aponta para algo valioso.',
      'A peça da frente tem um lance que também ameaça algo (ou dá xeque).',
    ],
    how: [
      'Identifique a "bateria": peça da frente + peça de trás na mesma linha.',
      'Escolha para a peça da frente o lance mais forte possível: xeque, captura ou ameaça.',
      'O adversário só pode responder a uma das duas ameaças.',
    ],
    pitfalls: [
      'Mover a peça da frente para uma casa onde ela é capturada com tempo.',
      'Não ver o ataque descoberto do adversário contra você (verifique as baterias dele).',
    ],
  },
  backRankMate: {
    transition:
      'O Bloco 1 termina com mate. O mate na última fileira é o padrão de mate mais comum em partidas reais e usa o que você já viu: eliminação da defesa, cravadas e peças sem defesa. Ele também prepara o desvio, que vem no Bloco 3.',
    idea: 'O rei está na 1ª/8ª fileira, preso pelos próprios peões. Uma torre ou dama que chega a essa fileira sem ser capturada dá mate.',
    recognize: [
      'Rei atrás de três peões sem "luft" (nenhum peão avançado para abrir uma casa).',
      'Poucos defensores da última fileira: se você sobrecarregar ou desviar um, a fileira cai.',
    ],
    how: [
      'Conte atacantes e defensores da casa de entrada na última fileira.',
      'Sacrifique para desviar o defensor, se necessário (ex.: troque torres e entre com a dama).',
      'Para se defender: crie luft no momento certo.',
    ],
    pitfalls: [
      'Entrar na fileira e ter a peça capturada porque havia um defensor escondido.',
      'Esquecer que o próprio rei também pode estar com a fileira fraca.',
    ],
  },
  mateIn2: {
    transition:
      'Depois dos motivos, vêm os padrões de mate em 2 lances, como no guia da ChessMood: primeiro motivos isolados, depois combinações forçadas. Aqui você calcula a resposta do adversário pela primeira vez de forma sistemática.',
    idea: 'Um primeiro lance forçante (geralmente xeque ou sacrifício) deixa o adversário com respostas limitadas, e todas perdem para um mate. Padrões clássicos: mate sufocado, mate de Anastasia, mate árabe.',
    recognize: [
      'Rei com poucas casas de fuga e uma peça sua que pode tirar as restantes.',
      'Sufocado: rei cercado pelas próprias peças, cavalo dá o mate.',
      'Anastasia: cavalo + torre/dama na coluna da borda. Árabe: cavalo + torre no canto.',
    ],
    how: [
      'Liste todos os xeques e capturas forçantes.',
      'Para cada um, liste TODAS as respostas legais do adversário.',
      'O lance só funciona se houver mate contra cada resposta.',
    ],
    pitfalls: [
      'Verificar só a resposta "óbvia" e ignorar uma defesa (interposição ou fuga).',
      'Mover rápido no 2º lance sem conferir que ainda é mate (o modo cálculo ajuda).',
    ],
  },
  'discoveredCheck+doubleCheck': {
    transition:
      'O Bloco 2 começa refinando o ataque descoberto do Bloco 1 (passo 3 do Steps). Quando a peça de trás dá xeque, o ataque descoberto vira xeque descoberto; quando as duas dão xeque, é xeque duplo — o lance mais forçante do xadrez.',
    idea: 'Xeque descoberto: a peça que sai é livre para fazer qualquer coisa (até capturar a dama), porque o adversário precisa responder ao xeque. Xeque duplo: duas peças dão xeque; a única resposta é mover o rei.',
    recognize: [
      'Bateria apontando para o rei adversário (peça sua entre a sua peça de longo alcance e o rei).',
      'A peça da frente tem um lance que captura algo grande ou também dá xeque.',
    ],
    how: [
      'No xeque descoberto, use a peça da frente para o maior ganho possível.',
      'No xeque duplo, ignore que as duas peças estão "penduradas": o rei tem que fugir.',
      'Xeque duplo costuma levar a mate — confira as casas de fuga.',
    ],
    pitfalls: [
      'Achar que basta capturar uma das peças contra o xeque duplo (é ilegal).',
      'Usar o xeque descoberto com um lance fraco da peça da frente.',
    ],
  },
  xRayAttack: {
    transition:
      'Depois do espeto, o raio X usa a mesma geometria de linha, mas de forma mais sutil: a peça age através de outra. É o motivo que a tradução do Lichess confunde com o espeto.',
    idea: 'Uma peça de longo alcance ataca ou defende uma casa através de uma peça inimiga que está no caminho. Quando a peça do meio sai ou é capturada, a sua peça passa a agir naquela linha.',
    recognize: [
      'Uma peça inimiga entre a sua torre/bispo/dama e uma casa importante (ex.: sua torre atrás da torre adversária, de olho na última fileira).',
      'Uma casa que parece defendida pelo adversário, mas que a sua peça também controla através da peça dele.',
    ],
    how: [
      'Ao contar atacantes e defensores de uma casa, inclua as peças em raio X.',
      'Force a peça inimiga do meio a sair ou capture-a: a linha se abre e a sua peça passa a agir.',
    ],
    pitfalls: [
      'Contar errado as trocas numa casa por não ver a peça em raio X.',
      'Esquecer o raio X do adversário na sua contagem.',
    ],
  },
  trappedPiece: {
    transition:
      'Até aqui a peça adversária caía porque estava sem defesa. Agora ela cai porque não tem para onde ir. É um padrão de visão de casas seguras, que fecha o Bloco 2.',
    idea: 'Uma peça presa não tem casas seguras: qualquer lance dela leva à captura. Você ataca a peça e ela se perde.',
    recognize: [
      'Bispo ou cavalo na borda ou no canto (poucas casas).',
      'Dama que entrou fundo no seu campo para capturar peões.',
      'Torre presa atrás das próprias peças.',
    ],
    how: [
      'Conte as casas para onde a peça pode ir e se cada uma é segura.',
      'Primeiro tire as casas de fuga, depois ataque (às vezes um peão basta).',
    ],
    pitfalls: [
      'Atacar cedo demais e deixar uma casa de fuga.',
      'A peça presa pode se vender caro capturando algo antes de cair.',
    ],
  },
  attraction: {
    transition:
      'O Bloco 3 é o da preparação: lances que não ganham nada sozinhos, mas criam as condições para os motivos que você já conhece. A atração (no Steps: "atrair", "o ímã") é o primeiro: você leva a peça inimiga para a casa onde o garfo ou o mate funciona.',
    idea: 'Um sacrifício (geralmente) força uma peça inimiga, muitas vezes o rei, a ir para uma casa ruim. Depois vem o golpe: garfo, cravada ou mate.',
    recognize: [
      'Um garfo/mate que funcionaria "se o rei estivesse naquela casa".',
      'Uma captura ou xeque que obriga a peça a ir exatamente para lá.',
    ],
    how: [
      'Imagine primeiro o golpe final; depois procure como trazer o alvo.',
      'O sacrifício precisa ser forçante: o adversário não pode recusar sem perder mais.',
    ],
    pitfalls: [
      'O adversário recusa o sacrifício com um lance intermediário.',
      'Calcular só o golpe final e esquecer que o rei pode não aceitar ir até lá.',
    ],
  },
  deflection: {
    transition:
      'A atração leva uma peça para uma casa ruim. O desvio faz o contrário: tira uma peça de uma casa importante. É a forma com sacrifício da eliminação da defesa (tema 6), e no Lichess inclui a sobrecarga.',
    idea: 'Desvio: forçar um defensor a sair da casa ou linha que defende. Sobrecarga: uma peça defende duas coisas ao mesmo tempo; ataque uma, e a outra cai.',
    recognize: [
      'Uma peça com duas tarefas (defender a última fileira E uma peça, por exemplo).',
      'Um defensor que pode ser atacado ou que é obrigado a capturar.',
    ],
    how: [
      'Liste as tarefas de cada defensor importante.',
      'Ofereça algo que ele é obrigado a aceitar (captura, xeque, ameaça de mate).',
      'Depois do desvio, execute o motivo que ficou livre.',
    ],
    pitfalls: [
      'O defensor não é obrigado a aceitar: ele pode ignorar a isca.',
      'Esquecer que outro defensor pode assumir a tarefa.',
    ],
  },
  interference: {
    transition:
      'Desvio e atração movem peças inimigas. A interferência resolve o mesmo problema — um defensor — de outro jeito: em vez de tirar o defensor, você coloca uma peça no meio da linha de defesa (passo 4 do Steps).',
    idea: 'Duas peças inimigas se defendem (ou defendem uma casa) por uma linha. Você interpõe uma peça nessa linha e corta a comunicação.',
    recognize: [
      'Defensor de longo alcance (torre, bispo, dama) que protege algo à distância.',
      'Uma casa na linha de defesa onde você pode colocar uma peça (muitas vezes com sacrifício).',
    ],
    how: [
      'Desenhe as linhas de defesa do adversário.',
      'Encontre a casa de interseção onde sua peça corta duas linhas de uma vez (é o golpe mais forte).',
    ],
    pitfalls: [
      'A peça interposta é simplesmente capturada e a linha se reabre.',
      'Confundir com bloqueio de xeque (defensivo).',
    ],
  },
  clearance: {
    transition:
      'Até aqui as peças no caminho eram do adversário. Na desobstrução, a peça no caminho é sua. O Lichess traduz como "lance útil"; no Steps é "desobstruir".',
    idea: 'Uma peça sua ocupa a casa ou a linha de que outra peça precisa. Você a move — de preferência com ganho de tempo (xeque, captura, ameaça) — para abrir caminho.',
    recognize: [
      'Uma combinação que funcionaria se uma peça sua "não estivesse ali".',
      'Casa ideal para o cavalo/dama ocupada por uma peça própria.',
    ],
    how: [
      'Ache o golpe que está bloqueado pela sua própria peça.',
      'Mova essa peça com o lance mais forçante possível, até sacrificando-a.',
    ],
    pitfalls: [
      'Liberar a linha devagar demais: o adversário tem tempo de defender.',
    ],
  },
  intermezzo: {
    transition:
      'O lance intermediário fecha o Bloco 3 porque exige o hábito que você vem formando desde o início: procurar xeques, capturas e ameaças antes do lance "óbvio".',
    idea: 'Em vez da recaptura ou resposta esperada, você joga primeiro um lance forçante maior (xeque, ameaça de mate, captura) e só depois recaptura, em condições melhores.',
    recognize: [
      'Situações de troca em que a recaptura parece automática.',
      'Um xeque ou ameaça disponível no meio da sequência.',
    ],
    how: [
      'Antes de qualquer recaptura, faça a varredura Xeques · Capturas · Ameaças.',
      'Garanta que a recaptura continua disponível depois do lance intermediário.',
    ],
    pitfalls: [
      'O lance intermediário dá tempo ao adversário de salvar a peça.',
      'Não perceber o lance intermediário do adversário contra a sua combinação.',
    ],
  },
  quietMove: {
    transition:
      'O Bloco 4 é o da profundidade. Até aqui quase todo golpe começava com xeque ou captura. O lance silencioso é diferente: não ataca nada diretamente, mas cria uma ameaça que não tem defesa ("pensar à frente", no Steps).',
    idea: 'Um lance sem xeque e sem captura que prepara um golpe imparável, tira uma casa de fuga ou coloca uma peça na posição perfeita.',
    recognize: [
      'Nenhum lance forçante funciona, mas o adversário está quase sem defesa.',
      'Uma ameaça de mate que surge com um lance de preparação.',
    ],
    how: [
      'Pergunte: "se fosse a minha vez de novo, o que eu faria?". Depois ache o lance que prepara isso.',
      'Verifique todas as defesas: o lance silencioso dá um tempo ao adversário.',
    ],
    pitfalls: [
      'Esquecer que o adversário tem um lance livre — ele pode atacar ou dar xeque.',
    ],
  },
  defensiveMove: {
    transition:
      'Você treina defesa desde o Bloco 1 (15% dos puzzles). Agora ela vira tema próprio. Em partidas reais, a falha típica de quem é inconsistente é ignorar a ameaça do adversário — por isso existe a categoria de erro "Defesa ignorada".',
    idea: 'O adversário tem uma ameaça concreta (mate, garfo, ganho de material) e só um lance segura a posição.',
    recognize: [
      'Pergunte sempre: "o que o adversário quer fazer no próximo lance?"',
      'Xeques e capturas do adversário contra você.',
    ],
    how: [
      'Liste as ameaças do adversário antes de procurar o seu ataque.',
      'Prefira defesas com ganho de tempo (contra-ameaça, xeque).',
      'Às vezes a melhor defesa é uma troca que elimina o atacante.',
    ],
    pitfalls: [
      'Defender uma ameaça e deixar outra.',
      'Contra-atacar quando a ameaça dele é mais rápida.',
    ],
  },
  zugzwang: {
    transition:
      'O último tema é o mais abstrato e aparece sobretudo em finais: às vezes o problema do adversário não é o que você ameaça, mas o fato de ele ter que jogar.',
    idea: 'Zugzwang: a obrigação de mover piora a posição. Qualquer lance do adversário cede uma casa, uma peça ou o final.',
    recognize: [
      'Finais com poucas peças e poucos lances legais.',
      'Reis em oposição; peões travados.',
    ],
    how: [
      'Pergunte: "se o adversário pudesse passar a vez, ele estaria bem?". Se sim, procure o lance que entrega a vez a ele.',
      'Use lances de espera (de rei ou de peão) para transferir a obrigação de jogar.',
    ],
    pitfalls: [
      'Gastar o lance de espera cedo demais.',
    ],
  },
};

export const WOODPECKER_INTRO = {
  title: 'Woodpecker: repetir para automatizar',
  body: [
    'Você terminou um bloco. Agora vem o método Woodpecker: um conjunto fixo de 80 puzzles dos temas do bloco, resolvido várias vezes, cada ciclo mais rápido.',
    'A ideia é transformar o reconhecimento em reflexo: na primeira volta você calcula; nas seguintes, você reconhece.',
    'Meta de cada ciclo: no máximo metade do tempo do anterior. Errar soma 30 s de penalidade, então chutar não ajuda.',
    'Termina quando você resolve tudo numa sessão com 90% de acerto, ou quando o tempo para de melhorar (menos de 10%) com pelo menos 85% de acerto. Normalmente leva de 4 a 6 dias, um ciclo por dia.',
  ],
};

export const SIMULATION_INTRO = {
  title: 'Fase de Simulação',
  body: [
    'Você completou o currículo. A partir de agora o treino é misto, como numa partida: o tema não é mostrado.',
    '80% dos puzzles vêm dos temas estudados, com mais peso nos que você erra mais e nos que ficaram pendentes; 20% vêm de qualquer tema.',
    'A dificuldade fica entre o nível intermediário e o difícil para o seu rating. Continue usando Xeques · Capturas · Ameaças em todo puzzle.',
  ],
};

/** Explicação do método (tela inicial e "Como funciona"). */
export const METHOD_PAGES: { title: string; body: string[] }[] = [
  {
    title: 'Bem-vindo ao AIChess',
    body: [
      'O AIChess é um treino de táticas organizado como um curso: 20 temas em uma ordem pensada, com teoria, prática e revisão.',
      'Os puzzles vêm da base pública do Lichess (mais de 6 milhões), escolhidos por qualidade e popularidade.',
      'O objetivo não é resolver puzzles ao acaso, e sim reconhecer padrões rápido e calcular com segurança nas suas partidas.',
    ],
  },
  {
    title: 'Por que um tema por vez',
    body: [
      'A ordem segue o método Steps (Brunia e van Wijgerden), usado na formação de jogadores nos Países Baixos, desempatada pelos planos de estudo do chess.com.',
      'Treinadores (como no guia de GM da ChessMood) recomendam estudar um motivo por vez, depois os padrões de mate, depois o treino misto.',
      'Você começa pela segurança (peças penduradas e mate em 1), passa pelos motivos básicos (garfo, cravada…), pela preparação (desvio, atração…) e termina na profundidade (lance silencioso, zugzwang).',
    ],
  },
  {
    title: 'As três fases de cada tema',
    body: [
      'Imersão: muitos puzzles fáceis do tema, com cronômetro. Aqui o objetivo é fluência: ver o padrão rápido.',
      'Aprofundamento: puzzles mais difíceis, sem pressa. Você calcula a linha inteira antes de mover ("Calculei a linha").',
      'Consolidação: um reteste do nível fácil, os erros do tema e um pouco do tema em que você está pior.',
      'Cada tema dura de 3 a 7 dias. Antes de começar, o app apresenta o tema com teoria e exemplos.',
    ],
  },
  {
    title: 'Como você avança',
    body: [
      'Em blocos de 30 puzzles fáceis e inéditos, você precisa de 90% de acerto e de 80% dos acertos abaixo de 20 s (30 s em puzzles de 2 lances).',
      'Se atingir isso cedo, avança antes. Se não, ganha dias extras, depois repete o ciclo com puzzles um pouco mais fáceis. Se ainda assim não vier, o tema fica "pendente" e volta mais vezes no treino misto. Ninguém fica preso.',
      'O seu rating (R) é ajustado a cada puzzle inédito, e cada tema tem o seu próprio rating.',
    ],
  },
  {
    title: 'Erro é material de estudo',
    body: [
      'Depois de cada erro, você diz o que aconteceu: Visualização, Padrão desconhecido, Defesa ignorada ou Pressa. A tela de Progresso mostra onde você mais erra.',
      'Todo puzzle errado volta para revisão em 1, 3, 7 e 21 dias (sistema Leitner). As revisões vêm primeiro em cada sessão.',
      'No fim de cada bloco há o Woodpecker: 80 puzzles repetidos em ciclos cada vez mais rápidos, para automatizar.',
    ],
  },
  {
    title: 'A sua rotina',
    body: [
      'Uma sessão por dia, de 45 a 90 minutos (você escolhe), cerca de 6 dias por semana. O curso completo leva por volta de 5 a 6 meses.',
      'Cada fase pede uma cota diária (por exemplo, 50 puzzles na Imersão). Só conta 1 dia de fase por dia, para dar tempo de assimilar.',
      'Em todo puzzle, antes de mover: Xeques · Capturas · Ameaças — os seus e os do adversário.',
      'O progresso fica no aparelho. Para usar no celular e no PC, ative a sincronização em Config.',
    ],
  },
];
