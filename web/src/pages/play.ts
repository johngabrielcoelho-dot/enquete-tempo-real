import type { Socket } from 'socket.io-client';
import { ApiError } from '../api';
import { connectQuiz, emit, findQuiz, playerId, pluralPoints, setStatus, SHAPES, type PlayerState } from '../quiz';
import { $ } from '../util';

const pinForm = $<HTMLFormElement>('#pin-form');
const nameForm = $<HTMLFormElement>('#name-form');
const errorBox = $('#error');
const sections = ['wait', 'answer', 'sent', 'feedback', 'end'] as const;

let pin = '';
let title = '';
let me: string | null = null;
let socket: Socket | null = null;
let shownQuestion = 0;

function showError(message: string | null) {
  errorBox.textContent = message ?? '';
  errorBox.hidden = message === null;
}

function showForm(form: HTMLFormElement) {
  pinForm.hidden = form !== pinForm;
  nameForm.hidden = form !== nameForm;
  $('#game').hidden = true;
  form.querySelector<HTMLInputElement>('input')!.focus();
}

function showOnly(id: (typeof sections)[number]) {
  pinForm.hidden = true;
  nameForm.hidden = true;
  $('#game').hidden = false;
  sections.forEach((s) => ($(`#${s}`).hidden = s !== id));
}

function askName() {
  $('#name-title').textContent = title;
  document.title = `Entrar: ${title}`;
  showForm(nameForm);
}

function renderQuestion(state: PlayerState) {
  if (state.questionNumber === shownQuestion) return;
  shownQuestion = state.questionNumber;
  const question = state.question!;

  $('#answer-number').textContent = `Pergunta ${state.questionNumber} de ${state.totalQuestions}`;
  $('#answer-text').textContent = question.text;
  $('#answer-options').replaceChildren(
    ...question.options.map((text, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `tile opt-${i}`;
      const shape = document.createElement('span');
      shape.className = 'shape';
      shape.textContent = SHAPES[i];
      shape.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'tile-text';
      label.textContent = text;
      button.append(shape, label);
      button.addEventListener('click', () => sendAnswer(i));
      return button;
    }),
  );
}

async function sendAnswer(option: number) {
  const buttons = $('#answer-options').querySelectorAll<HTMLButtonElement>('button');
  buttons.forEach((b) => (b.disabled = true));
  showError(null);
  try {
    const res = await emit(socket!, 'player:answer', { pin, playerId: me, option });
    if (res.error) throw new Error(res.error);
  } catch (err) {
    showError(err instanceof Error && err.message ? err.message : 'Não deu para enviar. Tente de novo.');
    buttons.forEach((b) => (b.disabled = false));
  }
}

function render(state: PlayerState) {
  $('#me').textContent = state.name;
  document.title = state.title;
  const standing = `${pluralPoints(state.score)} · ${state.rank}º lugar de ${state.totalPlayers}`;

  if (state.phase === 'lobby') return showOnly('wait');

  if (state.phase === 'question') {
    if (state.answered) return showOnly('sent');
    renderQuestion(state);
    return showOnly('answer');
  }

  if (state.phase === 'reveal') {
    const result = state.result!;
    const feedback = $('#feedback');
    feedback.dataset.correct = String(result.correct);
    $('#feedback-title').textContent = !result.answered ? 'Você não respondeu' : result.correct ? 'Acertou!' : 'Errou!';
    $('#feedback-points').textContent = `+${result.points.toLocaleString('pt-BR')}`;
    $('#feedback-score').textContent = standing;
    return showOnly('feedback');
  }

  $('#end-rank').textContent = `${state.rank}º lugar`;
  $('#end-score').textContent = `${pluralPoints(state.score)} · ${state.totalPlayers} ${state.totalPlayers === 1 ? 'jogador' : 'jogadores'}`;
  showOnly('end');
}

function connect(): Socket {
  if (socket) return socket;
  socket = connectQuiz();

  socket.on('connect', async () => {
    if (!me) return;
    try {
      const res = await emit(socket!, 'player:join', { pin, playerId: me });
      if (res.error) {
        playerId.set(pin, null);
        me = null;
        return askName();
      }
      setStatus($('#status'), 'live');
    } catch {
      setStatus($('#status'), 'offline');
    }
  });
  socket.on('disconnect', () => setStatus($('#status'), 'offline'));
  socket.io.on('reconnect_attempt', () => setStatus($('#status'), 'offline'));
  socket.on('quiz:state', (state: PlayerState) => {
    showError(null);
    render(state);
  });
  return socket;
}

async function openPin(value: string) {
  showError(null);
  try {
    const quiz = await findQuiz(value);
    if (quiz.phase === 'finished' && !playerId.get(quiz.pin)) throw new Error('Este quiz já terminou.');
    pin = quiz.pin;
    title = quiz.title;
  } catch (err) {
    $<HTMLInputElement>('#pin').value = value;
    showForm(pinForm);
    const notFound = err instanceof ApiError && err.status === 404;
    return showError(notFound ? 'Quiz não encontrado. Confira o PIN.' : err instanceof Error ? err.message : 'Erro inesperado.');
  }

  history.replaceState(null, '', `?pin=${encodeURIComponent(pin)}`);
  me = playerId.get(pin);
  if (me) connect();
  else askName();
}

pinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $<HTMLInputElement>('#pin').value.replace(/\D/g, '');
  if (value.length !== 6) return showError('O PIN tem 6 números.');
  openPin(value);
});

nameForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $<HTMLInputElement>('#name').value.trim();
  if (name === '') return showError('Escolha um apelido.');

  const submit = nameForm.querySelector<HTMLButtonElement>('button')!;
  submit.disabled = true;
  showError(null);
  try {
    const res = await emit(connect(), 'player:join', { pin, name });
    if (res.error || !res.playerId) throw new Error(res.error);
    me = res.playerId;
    playerId.set(pin, me);
    setStatus($('#status'), 'live');
  } catch (err) {
    showError(err instanceof Error && err.message ? err.message : 'Não deu para entrar. Tente de novo.');
  } finally {
    submit.disabled = false;
  }
});

const fromUrl = new URLSearchParams(window.location.search).get('pin')?.trim();
if (fromUrl) openPin(fromUrl);
else showForm(pinForm);
