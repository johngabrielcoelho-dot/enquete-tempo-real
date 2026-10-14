import { randomInt, randomUUID } from 'node:crypto';

// Quiz no estilo Kahoot: o apresentador controla o ritmo e os jogadores
// respondem pelo celular. O estado do jogo fica em memória.

export interface QuizQuestion {
  text: string;
  options: string[];
  correctIndex: number;
}

/** lobby → question → reveal → question → … → finished */
export type QuizPhase = 'lobby' | 'question' | 'reveal' | 'finished';

interface Answer {
  option: number;
  points: number;
}

export interface Player {
  id: string;
  name: string;
  score: number;
  /** Respostas por índice da pergunta */
  answers: Map<number, Answer>;
  /** Socket atual do jogador, para mandar o estado só para ele */
  socketId?: string;
}

export interface Quiz {
  id: string;
  pin: string;
  hostToken: string;
  title: string;
  questions: QuizQuestion[];
  phase: QuizPhase;
  current: number;
  questionStartedAt: number;
  players: Map<string, Player>;
}

export const MAX_NAME_LENGTH = 20;

const quizzes = new Map<string, Quiz>();
const idByPin = new Map<string, string>();

/** Quem acerta na hora ganha 1000 pontos; o valor cai até 500 em 20 segundos e para aí. */
export function pointsFor(elapsedMs: number): number {
  return Math.round(Math.max(500, 1000 - Math.max(0, elapsedMs) / 40));
}

function newPin(): string {
  let pin: string;
  do {
    pin = String(randomInt(100000, 1000000));
  } while (idByPin.has(pin));
  return pin;
}

export function createQuiz(title: string, questions: QuizQuestion[]): Quiz {
  const quiz: Quiz = {
    id: randomUUID(),
    pin: newPin(),
    hostToken: randomUUID(),
    title,
    questions,
    phase: 'lobby',
    current: -1,
    questionStartedAt: 0,
    players: new Map(),
  };
  quizzes.set(quiz.id, quiz);
  idByPin.set(quiz.pin, quiz.id);
  return quiz;
}

export function getQuiz(id: string): Quiz | undefined {
  return quizzes.get(id);
}

export function findByPin(pin: string): Quiz | undefined {
  const id = idByPin.get(pin);
  return id ? quizzes.get(id) : undefined;
}

/** Devolve o jogador novo ou uma mensagem de erro. */
export function addPlayer(quiz: Quiz, rawName: string): Player | string {
  const name = rawName.trim();
  if (name === '') return 'Escolha um apelido.';
  if (name.length > MAX_NAME_LENGTH) return `O apelido pode ter até ${MAX_NAME_LENGTH} letras.`;
  if (quiz.phase === 'finished') return 'Este quiz já terminou.';
  const taken = [...quiz.players.values()].some((p) => p.name.toLowerCase() === name.toLowerCase());
  if (taken) return 'Esse apelido já está em uso. Escolha outro.';

  const player: Player = { id: randomUUID(), name, score: 0, answers: new Map() };
  quiz.players.set(player.id, player);
  return player;
}

function openQuestion(quiz: Quiz, index: number, now: number) {
  quiz.phase = 'question';
  quiz.current = index;
  quiz.questionStartedAt = now;
}

/** Ações do apresentador. Devolvem uma mensagem de erro ou null. */
export function start(quiz: Quiz, now = Date.now()): string | null {
  if (quiz.phase !== 'lobby') return 'O quiz já começou.';
  if (quiz.players.size === 0) return 'Espere pelo menos um jogador entrar.';
  openQuestion(quiz, 0, now);
  return null;
}

export function close(quiz: Quiz): string | null {
  if (quiz.phase !== 'question') return 'Não há pergunta aberta.';
  quiz.phase = 'reveal';
  return null;
}

export function next(quiz: Quiz, now = Date.now()): string | null {
  if (quiz.phase !== 'reveal') return 'Encerre a pergunta antes de avançar.';
  if (quiz.current + 1 < quiz.questions.length) openQuestion(quiz, quiz.current + 1, now);
  else quiz.phase = 'finished';
  return null;
}

export function answer(quiz: Quiz, player: Player, option: number, now = Date.now()): string | null {
  if (quiz.phase !== 'question') return 'Esta pergunta não está aberta.';
  const question = quiz.questions[quiz.current];
  if (!Number.isInteger(option) || option < 0 || option >= question.options.length) return 'Opção inválida.';
  if (player.answers.has(quiz.current)) return 'Você já respondeu esta pergunta.';

  const points = option === question.correctIndex ? pointsFor(now - quiz.questionStartedAt) : 0;
  player.answers.set(quiz.current, { option, points });
  player.score += points;
  return null;
}

export function answeredCount(quiz: Quiz): number {
  return [...quiz.players.values()].filter((p) => p.answers.has(quiz.current)).length;
}

export function allAnswered(quiz: Quiz): boolean {
  return quiz.players.size > 0 && answeredCount(quiz) === quiz.players.size;
}

export function ranking(quiz: Quiz): { name: string; score: number }[] {
  return [...quiz.players.values()]
    .map((p) => ({ name: p.name, score: p.score }))
    .sort((a, b) => b.score - a.score);
}

/** Empates ficam na mesma posição. */
export function rankOf(quiz: Quiz, player: Player): number {
  return 1 + [...quiz.players.values()].filter((p) => p.score > player.score).length;
}

function currentQuestion(quiz: Quiz) {
  const q = quiz.questions[quiz.current];
  return { text: q.text, options: q.options };
}

/** O que a tela do apresentador recebe. A resposta certa só aparece depois que a pergunta é encerrada. */
export function hostView(quiz: Quiz) {
  const showQuestion = quiz.phase === 'question' || quiz.phase === 'reveal';
  const reveal = quiz.phase === 'reveal';
  return {
    id: quiz.id,
    pin: quiz.pin,
    title: quiz.title,
    phase: quiz.phase,
    players: [...quiz.players.values()].map((p) => p.name),
    questionNumber: quiz.current + 1,
    totalQuestions: quiz.questions.length,
    question: showQuestion ? currentQuestion(quiz) : null,
    answered: showQuestion ? answeredCount(quiz) : 0,
    correctIndex: reveal ? quiz.questions[quiz.current].correctIndex : null,
    counts: reveal
      ? quiz.questions[quiz.current].options.map(
          (_, i) => [...quiz.players.values()].filter((p) => p.answers.get(quiz.current)?.option === i).length,
        )
      : null,
    ranking: reveal || quiz.phase === 'finished' ? ranking(quiz) : null,
  };
}

/** O que o celular de cada jogador recebe. Nunca inclui a resposta certa: só se ele acertou. */
export function playerView(quiz: Quiz, player: Player) {
  const mine = player.answers.get(quiz.current);
  return {
    phase: quiz.phase,
    title: quiz.title,
    name: player.name,
    score: player.score,
    rank: rankOf(quiz, player),
    totalPlayers: quiz.players.size,
    questionNumber: quiz.current + 1,
    totalQuestions: quiz.questions.length,
    question: quiz.phase === 'question' ? currentQuestion(quiz) : null,
    answered: mine !== undefined,
    result: quiz.phase === 'reveal' ? { answered: mine !== undefined, correct: (mine?.points ?? 0) > 0, points: mine?.points ?? 0 } : null,
  };
}
