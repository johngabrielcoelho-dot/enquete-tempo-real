import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { createServer } from '../src/app';
import { addPlayer, answer, close, createQuiz, next, playerView, pointsFor, rankOf, start } from '../src/quiz';

const { app, httpServer, io } = createServer();
let baseUrl: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const { port } = httpServer.address() as AddressInfo;
  baseUrl = `http://localhost:${port}`;
});

afterAll(async () => {
  sockets.forEach((s) => s.disconnect());
  await io.close();
});

const perguntas = [
  { text: '2 + 2?', options: ['3', '4'], correctOption: 1 },
  { text: 'Capital da França?', options: ['Paris', 'Roma', 'Lima', 'Oslo'], correctOption: 0 },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type State = any;

/** Conecta um cliente que guarda o último estado recebido. */
function client() {
  const socket = connect(baseUrl, { transports: ['websocket'] });
  sockets.push(socket);
  const c = { socket, state: null as State, waiters: [] as ((s: State) => void)[] };
  socket.on('quiz:state', (s) => {
    c.state = s;
    c.waiters.splice(0).forEach((w) => w(s));
  });
  return c;
}

function nextState(c: ReturnType<typeof client>): Promise<State> {
  return new Promise((resolve) => c.waiters.push(resolve));
}

/** Espera até o cliente receber um estado na fase pedida. */
async function untilPhase(c: ReturnType<typeof client>, phase: string): Promise<State> {
  while (c.state?.phase !== phase) await nextState(c);
  return c.state;
}

describe('lógica do quiz', () => {
  it('dá mais pontos para quem responde mais rápido, entre 500 e 1000', () => {
    expect(pointsFor(0)).toBe(1000);
    expect(pointsFor(10_000)).toBe(750);
    expect(pointsFor(20_000)).toBe(500);
    expect(pointsFor(60_000)).toBe(500);
  });

  it('pontua, ranqueia e não revela a resposta certa ao jogador', () => {
    const quiz = createQuiz('Teste', [{ text: 'P?', options: ['a', 'b'], correctIndex: 1 }]);
    const ana = addPlayer(quiz, 'Ana');
    const bia = addPlayer(quiz, 'Bia');
    if (typeof ana === 'string' || typeof bia === 'string') throw new Error('falhou ao entrar');

    expect(addPlayer(quiz, ' ana ')).toEqual(expect.stringContaining('em uso'));
    expect(start(quiz, 0)).toBeNull();
    expect(answer(quiz, ana, 1, 4_000)).toBeNull();
    expect(answer(quiz, ana, 0, 5_000)).toEqual(expect.stringContaining('já respondeu'));
    expect(answer(quiz, bia, 0, 1_000)).toBeNull();

    expect(ana.score).toBe(900);
    expect(bia.score).toBe(0);
    expect(rankOf(quiz, ana)).toBe(1);
    expect(rankOf(quiz, bia)).toBe(2);

    expect(close(quiz)).toBeNull();
    const view = playerView(quiz, bia);
    expect(view.result).toEqual({ answered: true, correct: false, points: 0 });
    expect(JSON.stringify(view)).not.toContain('correctIndex');

    expect(next(quiz)).toBeNull();
    expect(quiz.phase).toBe('finished');
  });
});

describe('POST /api/quizzes', () => {
  it('cria o quiz e devolve PIN de 6 dígitos e o token do apresentador', async () => {
    const res = await request(app).post('/api/quizzes').send({ title: 'Revisão', questions: perguntas });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), pin: expect.stringMatching(/^\d{6}$/), hostToken: expect.any(String) });
  });

  it.each([
    ['sem perguntas', { questions: [] }],
    ['pergunta vazia', { questions: [{ text: ' ', options: ['a', 'b'], correctOption: 0 }] }],
    ['só uma opção', { questions: [{ text: 'P?', options: ['a'], correctOption: 0 }] }],
    ['cinco opções', { questions: [{ text: 'P?', options: ['a', 'b', 'c', 'd', 'e'], correctOption: 0 }] }],
    ['sem resposta certa', { questions: [{ text: 'P?', options: ['a', 'b'] }] }],
    ['resposta certa fora das opções', { questions: [{ text: 'P?', options: ['a', 'b'], correctOption: 2 }] }],
  ])('retorna 400 com %s', async (_caso, body) => {
    const res = await request(app).post('/api/quizzes').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
  });
});

describe('GET /api/quizzes/pin/:pin', () => {
  it('acha o quiz pelo PIN sem expor as perguntas', async () => {
    const { body } = await request(app).post('/api/quizzes').send({ title: 'Revisão', questions: perguntas });
    const res = await request(app).get(`/api/quizzes/pin/${body.pin}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ pin: body.pin, title: 'Revisão', phase: 'lobby' });
  });

  it('retorna 404 para PIN inexistente', async () => {
    const res = await request(app).get('/api/quizzes/pin/000000');
    expect(res.status).toBe(404);
  });
});

describe('jogo pelo Socket.IO', () => {
  it('roda uma partida inteira: sala de espera, perguntas, pontos e pódio', async () => {
    const { body: quiz } = await request(app).post('/api/quizzes').send({ title: 'Revisão', questions: perguntas });

    const host = client();
    expect(await host.socket.emitWithAck('host:join', { quizId: quiz.id, hostToken: 'errado' })).toEqual({
      error: expect.any(String),
    });
    let hostState = nextState(host);
    expect(await host.socket.emitWithAck('host:join', { quizId: quiz.id, hostToken: quiz.hostToken })).toEqual({});
    expect((await hostState).phase).toBe('lobby');

    // Sem jogadores não dá para começar
    expect((await host.socket.emitWithAck('host:action', { quizId: quiz.id, hostToken: quiz.hostToken, action: 'start' })).error).toEqual(
      expect.any(String),
    );

    const ana = client();
    const bia = client();
    hostState = nextState(host);
    const { playerId: anaId } = await ana.socket.emitWithAck('player:join', { pin: quiz.pin, name: 'Ana' });
    await hostState;
    hostState = nextState(host);
    const { playerId: biaId } = await bia.socket.emitWithAck('player:join', { pin: quiz.pin, name: 'Bia' });
    expect((await hostState).players).toEqual(['Ana', 'Bia']);
    expect((await bia.socket.emitWithAck('player:join', { pin: quiz.pin, name: 'ANA' })).error).toContain('em uso');

    // Pergunta 1: jogador vê a pergunta, mas não a resposta
    await host.socket.emitWithAck('host:action', { quizId: quiz.id, hostToken: quiz.hostToken, action: 'start' });
    const q1 = await untilPhase(ana, 'question');
    expect(q1.question).toEqual({ text: '2 + 2?', options: ['3', '4'] });
    expect(JSON.stringify(q1)).not.toContain('correct');

    hostState = nextState(host);
    await ana.socket.emitWithAck('player:answer', { pin: quiz.pin, playerId: anaId, option: 1 });
    expect(await hostState).toMatchObject({ phase: 'question', answered: 1 });

    // Quando o último responde, a pergunta encerra sozinha
    hostState = nextState(host);
    await bia.socket.emitWithAck('player:answer', { pin: quiz.pin, playerId: biaId, option: 0 });
    const reveal = await hostState;
    expect(reveal.phase).toBe('reveal');
    expect(reveal.correctIndex).toBe(1);
    expect(reveal.counts).toEqual([1, 1]);
    expect(reveal.ranking[0].name).toBe('Ana');

    const anaResult = await untilPhase(ana, 'reveal');
    expect(anaResult.result.correct).toBe(true);
    expect(anaResult.result.points).toBeGreaterThanOrEqual(500);
    expect(anaResult.rank).toBe(1);
    const biaResult = await untilPhase(bia, 'reveal');
    expect(biaResult.result).toEqual({ answered: true, correct: false, points: 0 });
    expect(JSON.stringify(biaResult)).not.toContain('correctIndex');

    // Pergunta 2: ninguém responde, o apresentador encerra e termina o jogo
    const acao = async (action: string) => {
      const state = nextState(host);
      expect(await host.socket.emitWithAck('host:action', { quizId: quiz.id, hostToken: quiz.hostToken, action })).toEqual({});
      return state;
    };
    expect((await acao('next')).questionNumber).toBe(2);
    expect((await acao('close')).counts).toEqual([0, 0, 0, 0]);
    expect((await acao('next')).phase).toBe('finished');
    expect(await untilPhase(bia, 'finished')).toMatchObject({ rank: 2 });
  });

  it('quem recarrega a página volta como o mesmo jogador', async () => {
    const { body: quiz } = await request(app).post('/api/quizzes').send({ questions: perguntas });
    const primeira = client();
    const { playerId } = await primeira.socket.emitWithAck('player:join', { pin: quiz.pin, name: 'Caio' });
    primeira.socket.disconnect();

    const segunda = client();
    const state = nextState(segunda);
    expect(await segunda.socket.emitWithAck('player:join', { pin: quiz.pin, playerId })).toEqual({ playerId });
    expect((await state).name).toBe('Caio');
  });
});
