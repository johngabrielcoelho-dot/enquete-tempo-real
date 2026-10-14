import { createQuiz, hostToken, SHAPES, type QuestionInput } from '../quiz';
import { $ } from '../util';

const MAX_QUESTIONS = 50;

const form = $<HTMLFormElement>('#quiz-form');
const list = $<HTMLOListElement>('#questions');
const addButton = $<HTMLButtonElement>('#add-question');
const errorBox = $('#error');

let nextId = 0;

function refresh() {
  const cards = [...list.children];
  addButton.hidden = cards.length >= MAX_QUESTIONS;
  cards.forEach((card, i) => {
    card.querySelector('.question-number')!.textContent = `Pergunta ${i + 1}`;
    card.querySelector<HTMLButtonElement>('.remove')!.disabled = cards.length === 1;
  });
}

function addQuestion(focus = false) {
  const id = nextId++;
  const card = document.createElement('li');
  card.className = 'question-card';

  const head = document.createElement('div');
  head.className = 'question-head';
  const number = document.createElement('strong');
  number.className = 'question-number';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn btn-ghost remove';
  remove.textContent = 'Remover';
  remove.addEventListener('click', () => {
    card.remove();
    refresh();
  });
  head.append(number, remove);

  const text = document.createElement('input');
  text.type = 'text';
  text.className = 'question-text';
  text.maxLength = 200;
  text.placeholder = 'Escreva a pergunta';
  text.setAttribute('aria-label', 'Pergunta');

  const grid = document.createElement('div');
  grid.className = 'answer-inputs';
  SHAPES.forEach((shape, i) => {
    const row = document.createElement('div');
    row.className = `answer-input opt-${i}`;

    const icon = document.createElement('span');
    icon.className = 'shape';
    icon.textContent = shape;
    icon.setAttribute('aria-hidden', 'true');

    const option = document.createElement('input');
    option.type = 'text';
    option.maxLength = 80;
    option.placeholder = i < 2 ? `Resposta ${i + 1}` : `Resposta ${i + 1} (opcional)`;
    option.setAttribute('aria-label', `Resposta ${i + 1}`);

    const correct = document.createElement('input');
    correct.type = 'radio';
    correct.name = `correct-${id}`;
    correct.className = 'correct';
    correct.title = 'Resposta certa';
    correct.setAttribute('aria-label', `Resposta ${i + 1} é a certa`);

    row.append(icon, option, correct);
    grid.append(row);
  });

  const hint = document.createElement('p');
  hint.className = 'muted hint';
  hint.textContent = 'Marque a bolinha da resposta certa.';

  card.append(head, text, grid, hint);
  list.append(card);
  refresh();
  if (focus) text.focus();
}

function readQuestion(card: Element, n: number): QuestionInput | string {
  const text = card.querySelector<HTMLInputElement>('.question-text')!.value.trim();
  const rows = [...card.querySelectorAll('.answer-input')].map((row) => ({
    text: row.querySelector<HTMLInputElement>('input[type="text"]')!.value.trim(),
    correct: row.querySelector<HTMLInputElement>('.correct')!.checked,
  }));
  const filled = rows.filter((r) => r.text !== '');

  if (text === '') return `Pergunta ${n}: escreva a pergunta.`;
  if (filled.length < 2) return `Pergunta ${n}: preencha pelo menos 2 respostas.`;
  if (!rows.some((r) => r.correct)) return `Pergunta ${n}: marque qual resposta é a certa.`;
  if (rows.some((r) => r.correct && r.text === '')) return `Pergunta ${n}: a resposta marcada como certa está vazia.`;

  return { text, options: filled.map((r) => r.text), correctOption: filled.findIndex((r) => r.correct) };
}

function showError(message: string | null) {
  errorBox.textContent = message ?? '';
  errorBox.hidden = message === null;
}

addButton.addEventListener('click', () => addQuestion(true));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const questions: QuestionInput[] = [];
  for (const [i, card] of [...list.children].entries()) {
    const question = readQuestion(card, i + 1);
    if (typeof question === 'string') return showError(question);
    questions.push(question);
  }

  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  submit.disabled = true;
  showError(null);

  try {
    const quiz = await createQuiz($<HTMLInputElement>('#title').value.trim(), questions);
    hostToken.set(quiz.id, quiz.hostToken);
    window.location.href = new URL(`host.html?id=${encodeURIComponent(quiz.id)}`, window.location.href).href;
  } catch (err) {
    showError(err instanceof Error ? err.message : 'Erro inesperado.');
    submit.disabled = false;
  }
});

addQuestion();
$<HTMLInputElement>('#title').focus();
