import type express from 'express';
import type { Server, Socket } from 'socket.io';
import {
  addPlayer,
  allAnswered,
  answer,
  close,
  createQuiz,
  findByPin,
  getQuiz,
  hostView,
  next,
  playerView,
  start,
  type Quiz,
  type QuizQuestion,
} from './quiz';

const MAX_QUESTIONS = 50;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;

type Ack = (response: { error?: string; playerId?: string }) => void;

const hostRoom = (quizId: string) => `quiz:${quizId}:host`;

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function parseQuestions(raw: unknown): QuizQuestion[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_QUESTIONS) return null;
  const questions: QuizQuestion[] = [];
  for (const q of raw) {
    const options = q?.options;
    const valid =
      isText(q?.text) &&
      Array.isArray(options) &&
      options.length >= MIN_OPTIONS &&
      options.length <= MAX_OPTIONS &&
      options.every(isText) &&
      Number.isInteger(q.correctOption) &&
      q.correctOption >= 0 &&
      q.correctOption < options.length;
    if (!valid) return null;
    questions.push({
      text: q.text.trim(),
      options: options.map((o: string) => o.trim()),
      correctIndex: q.correctOption,
    });
  }
  return questions;
}

export function registerQuiz(app: express.Express, io: Server) {
  // Cada um recebe a sua visão do jogo: o apresentador vê tudo, o jogador só o que é dele
  function broadcast(quiz: Quiz) {
    io.to(hostRoom(quiz.id)).emit('quiz:state', hostView(quiz));
    for (const player of quiz.players.values()) {
      if (player.socketId) io.to(player.socketId).emit('quiz:state', playerView(quiz, player));
    }
  }

  app.post('/api/quizzes', (req, res) => {
    const { title, questions } = req.body ?? {};
    const parsed = parseQuestions(questions);
    if (!parsed || (title !== undefined && typeof title !== 'string')) {
      res.status(400).json({
        error: `Envie de 1 a ${MAX_QUESTIONS} "questions", cada uma com "text", de ${MIN_OPTIONS} a ${MAX_OPTIONS} "options" e "correctOption".`,
      });
      return;
    }
    const quiz = createQuiz(title?.trim() || 'Quiz', parsed);
    // O hostToken é a "senha" do apresentador: só quem criou recebe
    res.status(201).json({ id: quiz.id, pin: quiz.pin, hostToken: quiz.hostToken });
  });

  app.get('/api/quizzes/pin/:pin', (req, res) => {
    const quiz = findByPin(req.params.pin);
    if (!quiz) {
      res.status(404).json({ error: 'Quiz não encontrado. Confira o PIN.' });
      return;
    }
    res.json({ pin: quiz.pin, title: quiz.title, phase: quiz.phase });
  });

  io.on('connection', (socket: Socket) => {
    socket.on('host:join', (data: { quizId?: unknown; hostToken?: unknown }, ack?: Ack) => {
      const quiz = typeof data?.quizId === 'string' ? getQuiz(data.quizId) : undefined;
      if (!quiz || data.hostToken !== quiz.hostToken) return ack?.({ error: 'Quiz não encontrado.' });
      socket.join(hostRoom(quiz.id));
      ack?.({});
      socket.emit('quiz:state', hostView(quiz));
    });

    socket.on('host:action', (data: { quizId?: unknown; hostToken?: unknown; action?: unknown }, ack?: Ack) => {
      const quiz = typeof data?.quizId === 'string' ? getQuiz(data.quizId) : undefined;
      if (!quiz || data.hostToken !== quiz.hostToken) return ack?.({ error: 'Quiz não encontrado.' });
      const actions: Record<string, (q: Quiz) => string | null> = { start, close, next };
      const run = typeof data.action === 'string' ? actions[data.action] : undefined;
      const error = run ? run(quiz) : 'Ação desconhecida.';
      if (error) return ack?.({ error });
      ack?.({});
      broadcast(quiz);
    });

    socket.on('player:join', (data: { pin?: unknown; name?: unknown; playerId?: unknown }, ack?: Ack) => {
      const quiz = typeof data?.pin === 'string' ? findByPin(data.pin) : undefined;
      if (!quiz) return ack?.({ error: 'Quiz não encontrado. Confira o PIN.' });

      // Quem recarrega a página volta com o mesmo jogador
      let player = typeof data.playerId === 'string' ? quiz.players.get(data.playerId) : undefined;
      if (!player) {
        if (typeof data.name !== 'string') return ack?.({ error: 'Escolha um apelido.' });
        const added = addPlayer(quiz, data.name);
        if (typeof added === 'string') return ack?.({ error: added });
        player = added;
      }
      player.socketId = socket.id;
      ack?.({ playerId: player.id });
      broadcast(quiz);
    });

    socket.on('player:answer', (data: { pin?: unknown; playerId?: unknown; option?: unknown }, ack?: Ack) => {
      const quiz = typeof data?.pin === 'string' ? findByPin(data.pin) : undefined;
      const player = quiz && typeof data.playerId === 'string' ? quiz.players.get(data.playerId) : undefined;
      if (!quiz || !player) return ack?.({ error: 'Jogador não encontrado.' });

      const error = answer(quiz, player, typeof data.option === 'number' ? data.option : NaN);
      if (error) return ack?.({ error });
      // Como no Kahoot: quando todo mundo responde, a pergunta encerra sozinha
      if (allAnswered(quiz)) close(quiz);
      ack?.({});
      broadcast(quiz);
    });
  });
}
