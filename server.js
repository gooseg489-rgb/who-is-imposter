'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomInt, randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { categories, cardText, avatars, shuffleRoundOrder } = require('./data');

const MAJORITY_MS = 10_000;

function createGameServer({ disconnectGrace = 60000, majorityClock = { now: Date.now, setTimeout, clearTimeout } } = {}) {
    const rooms = new Map();
    const avatarWatchers = new Map();
    const files = { '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'],
        '/style.css': ['style.css', 'text/css'], '/home-cat-background.jpg': ['home-cat-background.jpg', 'image/jpeg'],
        '/party-background.jpg': ['party-background.jpg', 'image/jpeg'], '/script.js': ['script.js', 'text/javascript'],
        '/party-avatars.png': ['party-avatars.png', 'image/png'], '/party-avatars-2.png': ['party-avatars-2.png', 'image/png'],
        '/i18n.js': ['i18n.js', 'text/javascript'], '/online.js': ['online.js', 'text/javascript'], '/data.js': ['data.js', 'text/javascript'] };
    const server = http.createServer((req, res) => {
        const pathname = new URL(req.url, 'http://localhost').pathname;
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        if (pathname === '/health') { res.writeHead(200); return res.end('ok'); }
        const file = files[pathname];
        if (!file || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404); return res.end('Not found'); }
        res.setHeader('Content-Type', file[1].startsWith('text/') ? `${file[1]}; charset=utf-8` : file[1]);
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(path.join(__dirname, file[0])).pipe(res);
    });
    const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
    server.on('upgrade', (req, socket, head) => {
        let allowed = false;
        try {
            const origin = new URL(req.headers.origin);
            allowed = ['http:', 'https:'].includes(origin.protocol) && origin.host === req.headers.host;
            if (process.env.PUBLIC_ORIGIN) allowed = origin.origin === new URL(process.env.PUBLIC_ORIGIN).origin;
        } catch {}
        if (req.url !== '/ws' || !allowed || wss.clients.size >= 2000) {
            socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
        }
        wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
    });
    const send = (ws, data) => {
        if (ws?.readyState === WebSocket.OPEN) {
            if (ws.bufferedAmount > 65536) return ws.terminate();
            ws.send(JSON.stringify(data));
        }
    };
    function visibleCard(card, language) {
        return card.role === 'imposter'
            ? { role: 'imposter' }
            : { role: 'civilian', word: cardText(card.word, language) };
    }

    function sendState(room, recipient) {
        // Other cards are sent only when the round ends.
        const { language } = recipient;
        const offers = room.phase === 'playing' ? room.bondOffers : [];
        const outgoing = offers.filter(([from]) => from === recipient.id).map(([, to]) => to);
        send(recipient.ws, {
            type: 'state', code: room.code, hostId: room.hostId,
            phase: room.phase, round: room.round, category: room.category, roundCategory: room.roundCategory, language,
            notice: room.notice, selfId: recipient.id, wordLimit: room.wordLimit ?? null,
            wordPool: room.phase === 'playing'
                ? room.roundPool.map(card => cardText(card, language)) : null,
            playerOrder: room.phase === 'lobby' ? null : room.playerOrder,
            bonds: room.phase === 'playing' ? room.bonds : [],
            bondOfferTo: outgoing[0] ?? null,
            bondOfferToIds: outgoing,
            bondOfferFrom: offers.find(([, to]) => to === recipient.id)?.[0] ?? null,
            players: room.players.map(p => ({
                id: p.id, name: p.name, avatar: p.avatar, online: !!p.ws,
                latencyMs: p.ws?.latencyMs ?? null, suspectIds: p.suspectIds, voteId: p.voteId
            })),
            ownCard: room.phase === 'lobby' ? null : visibleCard(recipient.card, language),
            awaitingGuess: room.phase === 'playing' && !!room.requiredTargetId && !room.guess,
            majority: room.majority ? { deadline: room.majority.deadline, serverNow: majorityClock.now() } : null,
            guess: room.guess ? {
                text: room.guess.text,
                reviewed: room.guess.decisions.size,
                total: room.guess.total,
                decided: room.guess.decisions.has(recipient.id)
            } : null,
            results: room.results?.map(({ id, name, avatar, card, votes, voters }) => ({
                id, name, avatar, votes, voters, ...visibleCard(card, language)
            })) ?? null,
            winner: room.winner
        });
    }

    function sendAvatarAvailability(ws, code) {
        const taken = rooms.get(code)?.players.map(player => player.avatar) ?? [];
        send(ws, { type: 'avatars', code, taken });
    }

    function publishAvatarAvailability(code) {
        for (const [ws, watchedCode] of avatarWatchers) {
            if (watchedCode === code) sendAvatarAvailability(ws, code);
        }
    }

    function broadcast(room) {
        for (const player of room.players) sendState(room, player);
    }
    function resetPlayerRound(player) {
        player.card = null;
        player.suspectIds = [];
        player.voteId = null;
    }

    function clearMajority(room) {
        if (room.majority) majorityClock.clearTimeout(room.majority.timer);
        room.majority = null;
    }

    function recordVote(room, player, targetId) {
        if (player.voteId) throw Error('Голос уже зафиксирован.');
        player.voteId = targetId;
        // Check the newly voted target first, even if this was the last vote.
        const votes = room.players.filter(p => p.voteId === targetId).length;
        if (votes > room.players.length / 2) {
            room.requiredTargetId = targetId;
            room.bondOffers = [];
        } else if (room.players.every(p => p.voteId)) {
            finishRound(room);
        }
    }

    function updateGuessReview(room) {
        const { decisions, total } = room.guess;
        const yes = [...decisions.values()].filter(Boolean).length;
        const no = decisions.size - yes;
        if (decisions.size === total) return finishRound(room, yes > no ? 'imposter' : 'players');
        let leader = null;
        if (yes > total / 2) leader = 'imposter';
        if (no > total / 2) leader = 'players';

        if (!leader) return clearMajority(room);
        const now = majorityClock.now();
        const active = room.majority;
        if (active && active.leader === leader && active.guess === room.guess) {
            if (now >= active.deadline) finishRound(room, leader);
            return;
        }
        clearMajority(room);
        const ballot = { round: room.round, guess: room.guess, leader, deadline: now + MAJORITY_MS };
        room.majority = ballot;
        function expire() {
            if (room.majority !== ballot || room.phase !== 'playing' || room.round !== ballot.round || room.guess !== ballot.guess) return;
            const remaining = ballot.deadline - majorityClock.now();
            if (remaining > 0) {
                ballot.timer = majorityClock.setTimeout(expire, remaining);
                return;
            }
            updateGuessReview(room);
            broadcast(room);
        }
        ballot.timer = majorityClock.setTimeout(expire, MAJORITY_MS);
    }

    function finishRound(room, guessWinner = null) {
        clearMajority(room);
        const votersByTarget = new Map();
        for (const { voteId, name, avatar } of room.players) {
            if (voteId === null) continue;
            if (!votersByTarget.has(voteId)) votersByTarget.set(voteId, []);
            votersByTarget.get(voteId).push({ name, avatar });
        }
        room.results = room.players.map(({ id, name, avatar, card }) => {
            const voters = votersByTarget.get(id) ?? [];
            return { id, name, avatar, card, votes: voters.length, voters };
        });
        const mostVotes = Math.max(...room.results.map(result => result.votes));
        const leaders = room.results.filter(result => result.votes === mostVotes);
        const voteWinner = leaders.length === 1 && leaders[0].card.role === 'imposter' ? 'players' : 'imposter';
        // A forced guess can save a caught impostor. Voting out a civilian still loses.
        const target = room.results.find(p => p.id === room.requiredTargetId);
        room.winner = target?.card.role === 'civilian' ? 'imposter' : (guessWinner ?? voteWinner);
        room.phase = 'revealed';
    }

    function remove(room, player) {
        clearMajority(room);
        clearTimeout(player.timer);
        room.players = room.players.filter(p => p !== player);
        if (!room.players.length) {
            rooms.delete(room.code);
            publishAvatarAvailability(room.code);
            return;
        }
        if (room.hostId === player.id) room.hostId = (room.players.find(p => p.ws) || room.players[0]).id;
        if (room.phase === 'playing') {
            room.phase = 'lobby';
            room.roundCategory = null;
            room.requiredTargetId = null;
            room.guess = null;
            room.notice = 'Игрок вышел. Раунд отменён, хост может начать новый.';
            room.players.forEach(resetPlayerRound);
        }
        broadcast(room);
        publishAvatarAvailability(room.code);
    }
    function ping(ws) {
        if (ws.readyState !== WebSocket.OPEN) return;
        ws.pingSentAt = performance.now();
        const payload = Buffer.alloc(8);
        payload.writeDoubleBE(ws.pingSentAt);
        ws.ping(payload);
    }

    wss.on('connection', ws => {
        let room, player;
        let windowStart = Date.now(), messages = 0;
        ws.alive = true;
        ws.on('pong', payload => {
            if (payload.length !== 8 || payload.readDoubleBE() !== ws.pingSentAt) return;
            ws.alive = true;
            const latencyMs = Math.max(1, Math.round(performance.now() - ws.pingSentAt));
            ws.pingSentAt = null;
            if (ws.latencyMs === latencyMs) return;
            ws.latencyMs = latencyMs;
            if (player?.ws === ws && room.phase === 'lobby') broadcast(room);
        });
        ws.on('error', () => {});
        ws.on('message', raw => {
            try {
                if (Date.now() - windowStart > 10000) { windowStart = Date.now(); messages = 0; }
                if (++messages > 40) { ws.close(1008, 'Too many messages'); return; }
                const msg = JSON.parse(raw.toString());
                if (!msg || typeof msg !== 'object' || Array.isArray(msg)) throw Error('Некорректное сообщение.');
                if (msg.type === 'watchAvatars') {
                    if (player) return;
                    if (typeof msg.code === 'string' && /^[A-F0-9]{6}$/.test(msg.code)) {
                        avatarWatchers.set(ws, msg.code);
                        sendAvatarAvailability(ws, msg.code);
                    } else {
                        avatarWatchers.delete(ws);
                    }
                    return;
                }
                if (msg.type === 'resume') {
                    if (player) throw Error('Вы уже в комнате.');
                    const target = rooms.get(msg.code);
                    const found = target?.players.find(p => p.token === msg.token);
                    if (!found) { send(ws, { type: 'sessionExpired' }); return; }
                    if (found.ws) throw Error('Эта сессия уже открыта в другой вкладке.');
                    room = target; player = found; avatarWatchers.delete(ws); clearTimeout(player.timer); player.ws = ws;
                    if (['ru', 'en'].includes(msg.language)) player.language = msg.language;
                    broadcast(room);
                    ping(ws);
                    return;
                }
                if (msg.type === 'create' || msg.type === 'join') {
                    if (player) throw Error('Сначала выйдите из комнаты.');
                    if (typeof msg.name !== 'string' || !msg.name.trim() || msg.name.trim().length > 24) throw Error('Введите имя длиной от 1 до 24 символов.');
                    if (msg.type === 'create') {
                        if (rooms.size >= 500) throw Error('Сервер заполнен. Попробуйте позже.');
                        let code;
                        do { code = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
                        room = { code, players: [], phase: 'lobby', category: categories[0].id, roundCategory: null, round: 0, notice: '', results: null, winner: null, guess: null };
                        rooms.set(code, room);
                    } else {
                        room = rooms.get(typeof msg.code === 'string' ? msg.code.toUpperCase() : '');
                        if (!room) throw Error('Комната не найдена.');
                        if (room.phase !== 'lobby') throw Error('Раунд уже идёт. Дождитесь лобби.');
                        if (room.players.length >= 8) throw Error('В комнате уже 8 игроков.');
                    }
                    const availableAvatars = avatars.filter(avatar => !room.players.some(p => p.avatar === avatar));
                    if (avatars.includes(msg.avatar) && !availableAvatars.includes(msg.avatar)) {
                        throw Error('Этот аватар уже занят.');
                    }
                    player = {
                        id: randomUUID(), token: randomBytes(32).toString('hex'),
                        name: msg.name.trim(), ws, card: null, suspectIds: [], voteId: null,
                        avatar: avatars.includes(msg.avatar) ? msg.avatar : availableAvatars[randomInt(availableAvatars.length)],
                        language: msg.language === 'en' ? 'en' : 'ru'
                    };
                    avatarWatchers.delete(ws);
                    room.players.push(player);
                    publishAvatarAvailability(room.code);
                    room.hostId ||= player.id;
                    send(ws, { type: 'session', code: room.code, token: player.token });
                    broadcast(room);
                    ping(ws);
                    return;
                }
                if (!player || player.ws !== ws) throw Error('Сначала войдите в комнату.');
                if (msg.type === 'leave') {
                    player.ws = null; remove(room, player); player = null; room = null;
                    send(ws, { type: 'left' }); return;
                }
                if (['category', 'wordLimit', 'start', 'reset'].includes(msg.type) && room.hostId !== player.id) throw Error('Это действие доступно только хосту.');
                // A socket message can run before an already due timeout in the same event-loop turn.
                if (room.majority && majorityClock.now() >= room.majority.deadline && msg.type === 'judgeGuess') {
                    updateGuessReview(room);
                    broadcast(room);
                    return;
                }
                switch (msg.type) {
                    case 'category': {
                        const category = categories.find(c => c.id === msg.category);
                        if (!category) throw Error('Неизвестная тема.');
                        room.category = category.id;
                        if (room.wordLimit > category.cards.length) room.wordLimit = null;
                        break;
                    }
                    case 'wordLimit': {
                        const max = categories.find(c => c.id === room.category).cards.length;
                        if (msg.count !== null && (!Number.isInteger(msg.count) || msg.count < 1 || msg.count > max)) {
                            throw Error('Количество слов должно быть в пределах выбранной темы.');
                        }
                        room.wordLimit = msg.count;
                        break;
                    }
                    case 'language':
                        if (!['ru', 'en'].includes(msg.language)) throw Error('Неизвестный язык слов.');
                        player.language = msg.language;
                        sendState(room, player);
                        return;
                    case 'start': {
                        if (room.phase === 'playing') throw Error('Раунд уже начат.');
                        if (room.players.length < 3 || room.players.some(p => !p.ws)) throw Error('Нужны от 3 до 8 подключённых игроков.');
                        clearMajority(room);
                        room.roundCategory = room.category;
                        room.playerOrder = shuffleRoundOrder(room.players.map(player => player.id), room.playerOrder, randomInt);
                        const cards = categories.find(c => c.id === room.roundCategory).cards;
                        const pool = room.wordLimit && room.wordLimit < cards.length
                            ? shuffleRoundOrder(cards, [], randomInt).slice(0, room.wordLimit) : cards;
                        room.roundPool = pool;
                        const word = pool[randomInt(pool.length)], imposter = randomInt(room.players.length);
                        room.players.forEach((p, i) => {
                            resetPlayerRound(p);
                            p.card = i === imposter ? { role: 'imposter' } : { role: 'civilian', word };
                        });
                        room.results = null;
                        room.winner = null;
                        room.guess = null;
                        room.requiredTargetId = null;
                        room.bonds = [];
                        room.bondOffers = [];
                        room.phase = 'playing'; room.round++; room.notice = ''; break;
                    }
                    case 'offerBond':
                    case 'removeBond':
                    case 'answerBond': {
                        if (room.phase !== 'playing' || msg.round !== room.round) throw Error('Этот раунд уже завершён.');
                        if (room.guess) throw Error('Сначала оцените ответ импостера.');
                        if (room.requiredTargetId) throw Error('Дождитесь ответа импостера.');
                        const other = room.players.find(p => p.id === msg.targetId && p !== player);
                        if (!other) throw Error('Выбери другого игрока.');
                        const matchesPair = pair => pair.includes(player.id) && pair.includes(other.id);
                        const bond = room.bonds.findIndex(matchesPair);
                        if (msg.type === 'removeBond') {
                            if (bond < 0) throw Error('Сейчас бонд недоступен.');
                            room.bonds.splice(bond, 1);
                        } else if (msg.type === 'offerBond') {
                            if (!other.ws || bond >= 0 || room.bondOffers.some(matchesPair)) {
                                throw Error('Сейчас бонд недоступен.');
                            }
                            room.bondOffers.push([player.id, other.id]);
                        } else {
                            const offer = room.bondOffers.findIndex(([from, to]) => from === other.id && to === player.id);
                            if (typeof msg.accept !== 'boolean' || offer < 0) {
                                throw Error('Предложение бонда недоступно.');
                            }
                            room.bondOffers.splice(offer, 1);
                            if (msg.accept) room.bonds.push([other.id, player.id]);
                        }
                        break;
                    }
                    case 'guess':
                    case 'judgeGuess': {
                        if (room.phase !== 'playing' || msg.round !== room.round) throw Error('Этот раунд уже завершён.');
                        if (msg.type === 'guess') {
                            if (player.card.role !== 'imposter') throw Error('Ответ может дать только импостер.');
                            if (room.guess) throw Error('Ответ уже отправлен.');
                            const answer = typeof msg.answer === 'string' ? msg.answer.trim() : '';
                            if (!answer || answer.length > 80) throw Error('Введи ответ длиной от 1 до 80 символов.');
                            room.guess = { text: answer, decisions: new Map(), total: room.players.length - 1 };
                        } else {
                            if (!room.guess || player.card.role !== 'civilian' || typeof msg.correct !== 'boolean') throw Error('Ответ могут оценивать только мирные.');
                            const { decisions } = room.guess;
                            if (decisions.has(player.id)) throw Error('Решение уже зафиксировано.');
                            decisions.set(player.id, msg.correct);
                            updateGuessReview(room);
                        }
                        break;
                    }
                    case 'suspect':
                    case 'vote': {
                        if (room.phase !== 'playing' || msg.round !== room.round) throw Error('Этот раунд уже завершён.');
                        if (room.guess) throw Error('Сначала оцените ответ импостера.');
                        if (room.requiredTargetId) throw Error('Дождитесь ответа импостера.');
                        if (msg.targetId === player.id || !room.players.some(p => p.id === msg.targetId)) {
                            throw Error('Выбери другого игрока.');
                        }
                        if (msg.type === 'suspect') {
                            if (player.suspectIds.includes(msg.targetId)) {
                                player.suspectIds = player.suspectIds.filter(id => id !== msg.targetId);
                            } else {
                                player.suspectIds.push(msg.targetId);
                            }
                        } else {
                            recordVote(room, player, msg.targetId);
                        }
                        break;
                    }
                    case 'reset':
                        clearMajority(room);
                        room.phase = 'lobby'; room.notice = ''; room.results = null; room.winner = null; room.roundCategory = null;
                        room.guess = null;
                        room.requiredTargetId = null;
                        room.players.forEach(resetPlayerRound); break;
                    default: throw Error('Неизвестное действие.');
                }
                broadcast(room);
            } catch (error) { send(ws, { type: 'error', message: error instanceof SyntaxError ? 'Некорректный JSON.' : error.message }); }
        });
        ws.on('close', () => {
            avatarWatchers.delete(ws);
            if (!player || player.ws !== ws) return;
            player.ws = null;
            if (room.hostId === player.id) room.hostId = (room.players.find(p => p.ws) || player).id;
            const oldRoom = room, oldPlayer = player;
            player.timer = setTimeout(() => remove(oldRoom, oldPlayer), disconnectGrace);
            player.timer.unref(); broadcast(room);
        });
    });
    const heartbeat = setInterval(() => {
        for (const ws of wss.clients) {
            if (!ws.alive) { ws.terminate(); continue; }
            ws.alive = false;
            ping(ws);
        }
    }, 30000);
    heartbeat.unref();
    return { server, close: () => new Promise(resolve => {
        clearInterval(heartbeat);
        for (const room of rooms.values()) {
            clearMajority(room);
            for (const player of room.players) { clearTimeout(player.timer); player.ws = null; }
        }
        for (const ws of wss.clients) ws.terminate();
        wss.close(() => server.close(resolve));
    }) };
}
if (require.main === module) {
    const app = createGameServer();
    const port = Number(process.env.PORT) || 3000;
    const host = process.env.IMPOSTER_HOST || '0.0.0.0';
    app.server.listen(port, host, () => {
        console.log(`Game server listening at http://${host}:${port}`);
    });
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => app.close().then(() => process.exit(0)));
}
module.exports = { createGameServer };
