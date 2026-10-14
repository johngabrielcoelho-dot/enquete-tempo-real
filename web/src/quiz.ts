import { io, type Socket } from 'socket.io-client';
import { API_URL, request } from './api';

export type QuizPhase = 'lobby' | 'question' | 'reveal' | 'finished';

export interface QuestionInput {
  text: string;
  options: string[];
  correctOption: number;
}

export interface QuizQuestion {
  text: string;
  options: string[];
}

export interface RankingEntry {
  name: string;
  score: number;
}

export interface HostState {
  id: string;
  pin: string;
  title: string;
  phase: QuizPhase;
  players: string[];
  questionNumber: number;
  totalQuestions: number;
  question: QuizQuestion | null;
  answered: number;
  correctIndex: number | null;
  counts: number[] | null;
  ranking: RankingEntry[] | null;
}

export interface PlayerState {
  phase: QuizPhase;
  title: string;
  name: string;
  score: number;
  rank: number;
  totalPlayers: number;
  questionNumber: number;
  totalQuestions: number;
  question: QuizQuestion | null;
  answered: boolean;
  result: { answered: boolean; correct: boolean; points: number } | null;
}

export interface AckResponse {
  error?: string;
  playerId?: string;
}

export const SHAPES = ['▲', '◆', '●', '■'];

export function createQuiz(title: string, questions: QuestionInput[]) {
  return request<{ id: string; pin: string; hostToken: string }>('/api/quizzes', {
    method: 'POST',
    body: JSON.stringify({ title, questions }),
  });
}

export function findQuiz(pin: string) {
  return request<{ pin: string; title: string; phase: QuizPhase }>(`/api/quizzes/pin/${encodeURIComponent(pin)}`);
}

export function connectQuiz(): Socket {
  return API_URL ? io(API_URL) : io();
}

export function emit(socket: Socket, event: string, data: object): Promise<AckResponse> {
  return socket.timeout(5000).emitWithAck(event, data);
}

export function playUrl(pin: string): string {
  return new URL(`play.html?pin=${encodeURIComponent(pin)}`, window.location.href).href;
}

export function pluralPoints(n: number): string {
  return n === 1 ? '1 ponto' : `${n.toLocaleString('pt-BR')} pontos`;
}

function readStorage(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage: () => Storage, key: string, value: string | null): boolean {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export const hostToken = {
  get: (quizId: string) => readStorage(() => localStorage, `quiz:host:${quizId}`),
  set: (quizId: string, token: string) => writeStorage(() => localStorage, `quiz:host:${quizId}`, token),
};

export const playerId = {
  get: (pin: string) => readStorage(() => sessionStorage, `quiz:jogador:${pin}`),
  set: (pin: string, id: string | null) => writeStorage(() => sessionStorage, `quiz:jogador:${pin}`, id),
};

export function setStatus(pill: HTMLElement, state: 'connecting' | 'live' | 'offline') {
  const labels = { connecting: 'Conectando…', live: 'Ao vivo', offline: 'Reconectando…' };
  pill.dataset.state = state;
  pill.textContent = labels[state];
}
