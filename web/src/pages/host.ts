import {
  connectQuiz,
  emit,
  hostToken,
  playUrl,
  pluralPoints,
  setStatus,
  SHAPES,
  type HostState,
  type RankingEntry,
} from '../quiz';
import { $, copyToClipboard, pollIdFromUrl } from '../util';

const sections = ['lobby', 'round', 'finished'] as const;
const errorBox = $('#error');

function showOnly(id: (typeof sections)[number]) {
  sections.forEach((s) => ($(`#${s}`).hidden = s !== id));
}

function showError(message: string | null) {
  errorBox.textContent = message ?? '';
  errorBox.hidden = message === null;
}

function deny() {
  $('#loading').hidden = true;
  $('#stage').hidden = true;
  $('#denied').hidden = false;
}

function renderRanking(list: HTMLElement, ranking: RankingEntry[], from = 0) {
  list.replaceChildren(
    ...ranking.map((entry, i) => {
      const li = document.createElement('li');
      li.value = from + i + 1;
      const name = document.createElement('span');
      name.textContent = entry.name;
      const score = document.createElement('strong');
      score.textContent = pluralPoints(entry.score);
      li.append(name, score);
      return li;
    }),
  );
}

function renderLobby(state: HostState) {
  $('#lobby-title').textContent = state.title;
  $('#pin').textContent = state.pin;
  const link = playUrl(state.pin);
  $<HTMLInputElement>('#play-link').value = link;
  $('#join-url').textContent = new URL('play.html', link).host + '/play.html';

  const n = state.players.length;
  $('#player-count').textContent = n === 0 ? 'Esperando jogadores…' : n === 1 ? '1 jogador' : `${n} jogadores`;
  $('#players').replaceChildren(
    ...state.players.map((name) => {
      const li = document.createElement('li');
      li.textContent = name;
      return li;
    }),
  );
  $<HTMLButtonElement>('#start').disabled = n === 0;
}

function renderRound(state: HostState) {
  const question = state.question!;
  const reveal = state.phase === 'reveal';

  $('#round-number').textContent = `Pergunta ${state.questionNumber} de ${state.totalQuestions}`;
  $('#round-text').textContent = question.text;
  $('#round-options').classList.toggle('is-reveal', reveal);
  $('#round-options').replaceChildren(
    ...question.options.map((text, i) => {
      const li = document.createElement('li');
      li.className = `tile opt-${i}`;
      if (reveal) li.classList.add(i === state.correctIndex ? 'is-correct' : 'is-wrong');

      const shape = document.createElement('span');
      shape.className = 'shape';
      shape.textContent = SHAPES[i];
      shape.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'tile-text';
      label.textContent = (reveal && i === state.correctIndex ? '✓ ' : '') + text;
      li.append(shape, label);

      if (reveal) {
        const count = state.counts![i];
        const bar = document.createElement('span');
        bar.className = 'tile-count';
        bar.textContent = String(count);
        li.append(bar);
      }
      return li;
    }),
  );

  const players = state.players.length;
  $('#round-answered').textContent = `${state.answered} de ${players} ${players === 1 ? 'jogador respondeu' : 'jogadores responderam'}`;
  $('#close').hidden = reveal;
  $('#scoreboard').hidden = !reveal;
  if (reveal) {
    renderRanking($('#scoreboard-list'), state.ranking!.slice(0, 5));
    $('#next').textContent = state.questionNumber < state.totalQuestions ? 'Próxima pergunta' : 'Ver pódio';
  }
}

function renderFinished(state: HostState) {
  const ranking = state.ranking ?? [];
  const medals = ['1º', '2º', '3º'];
  $('#podium').replaceChildren(
    ...ranking.slice(0, 3).map((entry, i) => {
      const li = document.createElement('li');
      li.className = `podium-${i + 1}`;
      const place = document.createElement('span');
      place.className = 'podium-place';
      place.textContent = medals[i];
      const name = document.createElement('strong');
      name.textContent = entry.name;
      const score = document.createElement('span');
      score.textContent = pluralPoints(entry.score);
      li.append(place, name, score);
      return li;
    }),
  );
  renderRanking($('#final-list'), ranking.slice(3), 3);
}

function render(state: HostState) {
  $('#loading').hidden = true;
  $('#stage').hidden = false;
  $('#head-pin').textContent = state.pin;
  document.title = `Apresentar: ${state.title}`;

  if (state.phase === 'lobby') {
    renderLobby(state);
    showOnly('lobby');
  } else if (state.phase === 'finished') {
    renderFinished(state);
    showOnly('finished');
  } else {
    renderRound(state);
    showOnly('round');
  }
}

function main() {
  const quizId = pollIdFromUrl();
  const token = quizId ? hostToken.get(quizId) : null;
  if (!quizId || !token) return deny();

  const socket = connectQuiz();

  socket.on('connect', async () => {
    try {
      const res = await emit(socket, 'host:join', { quizId, hostToken: token });
      if (res.error) return deny();
      setStatus($('#status'), 'live');
    } catch {
      setStatus($('#status'), 'offline');
    }
  });
  socket.on('disconnect', () => setStatus($('#status'), 'offline'));
  socket.io.on('reconnect_attempt', () => setStatus($('#status'), 'offline'));
  socket.on('quiz:state', render);

  const action = (name: string) => async (event: Event) => {
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    showError(null);
    try {
      const res = await emit(socket, 'host:action', { quizId, hostToken: token, action: name });
      if (res.error) showError(res.error);
    } catch {
      showError('Sem conexão com o servidor. Tente de novo.');
    } finally {
      button.disabled = false;
    }
  };
  $('#start').addEventListener('click', action('start'));
  $('#close').addEventListener('click', action('close'));
  $('#next').addEventListener('click', action('next'));
  $<HTMLButtonElement>('#copy-link').addEventListener('click', (e) =>
    copyToClipboard($<HTMLInputElement>('#play-link').value, e.currentTarget as HTMLButtonElement),
  );
}

main();
