const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { WebSocket } = require('ws');
const { createGameServer } = require('../server');
const { categories, cardText, avatars } = require('../data');

async function setup(t, options) {
    const app = createGameServer(options);
    app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening');
    const origin = `http://127.0.0.1:${app.server.address().port}`;
    t.after(() => app.close());
    async function client() {
        const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws', { origin });
        const history = [];
        ws.on('message', raw => history.push(JSON.parse(raw)));
        await once(ws, 'open');
        return { ws, history, send: (type, fields = {}) => ws.send(JSON.stringify({ type, ...fields })),
            wait: async predicate => {
                const end = Date.now() + 3000;
                while (Date.now() < end) {
                    const msg = history.find(predicate);
                    if (msg) return msg;
                    await new Promise(resolve => setTimeout(resolve, 5));
                }
                throw Error('Timed out waiting for message: ' + JSON.stringify(history));
            }, clear: () => { history.length = 0; } };
    }
    return { origin, client };
}
function roomOfThree(client) {
    return roomOfPlayers(client, 3);
}
async function roomOfPlayers(client, size) {
    const clients = [await client()];
    clients[0].send('create', { name: 'Host', avatar: '🤡' });
    const session = await clients[0].wait(m => m.type === 'session');
    for (let i = 1; i < size; i++) {
        clients.push(await client());
        clients[i].send('join', { code: session.code, name: `Player ${i}`, avatar: 'not an avatar' });
        await clients[i].wait(m => m.type === 'session');
    }
    await clients[0].wait(m => m.type === 'state' && m.players.length === size);
    return { clients, code: session.code };
}

async function submitRequiredGuess(clients) {
    const waiting = await Promise.all(clients.map(c => c.wait(m => m.awaitingGuess)));
    const impostor = clients[waiting.findIndex(s => s.ownCard.role === 'imposter')];
    impostor.send('guess', { round: waiting[0].round, answer: 'Тест' });
    const pending = await impostor.wait(m => m.guess);
    assert.equal(pending.awaitingGuess, false);
    assert.equal(pending.majority, null);
    return clients.filter(c => c !== impostor);
}

async function finishFullVote(clients, target) {
    const caught = (await target.wait(m => m.phase === 'playing')).ownCard.role === 'imposter';
    const outcome = await target.wait(m => m.players?.every(p => p.voteId));
    assert.equal(outcome.phase, caught ? 'playing' : 'revealed');
    assert.equal(outcome.awaitingGuess, caught);
    if (caught) {
        assert.equal(outcome.results, null);
        for (const c of await submitRequiredGuess(clients)) c.send('judgeGuess', { round: 1, correct: false });
    }
}

test('suspicions and votes are public and a majority on the final vote follows the target role', async t => {
    const { client, origin } = await setup(t);
    const { clients, code } = await roomOfThree(client);
    const [host, guest] = clients;
    const hasMeasuredPings = m => m.phase === 'lobby' && m.players.length === 3 &&
        m.players.every(p => Number.isInteger(p.latencyMs) && p.latencyMs > 0);
    await Promise.all([host.wait(hasMeasuredPings), guest.wait(hasMeasuredPings)]);
    for (const type of ['start', 'reset', 'category']) {
        guest.clear(); guest.send(type, { category: 'actors' });
        assert.match((await guest.wait(m => m.type === 'error')).message, /хосту/);
    }
    host.send('category', { category: 'games' });
    await host.wait(m => m.type === 'state' && m.category === 'games');
    host.send('start');
    const states = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing')));
    assert.notDeepEqual(states[0].playerOrder, states[0].players.map(player => player.id));
    assert.deepEqual([...states[0].playerOrder].sort(), states[0].players.map(player => player.id).sort());
    assert.ok(states.every(state => state.playerOrder.join() === states[0].playerOrder.join()));
    assert.equal(states.filter(s => s.ownCard.role === 'imposter').length, 1);
    const civilians = states.filter(s => s.ownCard.role === 'civilian');
    assert.equal(civilians[0].ownCard.word, civilians[1].ownCard.word);
    assert.ok(categories.find(c => c.id === 'games').cards.some(card => cardText(card, 'ru') === civilians[0].ownCard.word));
    for (const s of states) {
        assert.equal(s.results, null);
        assert.equal(s.winner, null);
        assert.equal(s.players[0].avatar, '🤡');
        assert.equal(new Set(s.players.map(p => p.avatar)).size, 3);
        assert.ok(s.players.every(p => avatars.includes(p.avatar)));
        assert.deepEqual(Object.keys(s.ownCard).sort(), s.ownCard.role === 'imposter' ? ['role'] : ['role', 'word']);
        for (const p of s.players) assert.deepEqual(Object.keys(p).sort(), ['avatar', 'id', 'latencyMs', 'name', 'online', 'suspectIds', 'voteId']);
        assert.ok(!JSON.stringify(s).includes('token'));
    }
    const outsider = await client();
    outsider.send('join', { code, name: 'Late' });
    assert.match((await outsider.wait(m => m.type === 'error')).message, /идёт/);
    outsider.send('resume', { code, token: 'fake' });
    await outsider.wait(m => m.type === 'sessionExpired');
    const ids = states.map(state => state.selfId);
    guest.clear(); guest.send('reveal', { round: 1 });
    await guest.wait(m => m.type === 'error');
    for (const [targetId, round] of [[ids[0], 999], [ids[1], 1], ['unknown', 1]]) {
        guest.clear(); guest.send('vote', { round, targetId });
        await guest.wait(m => m.type === 'error');
    }

    for (const [targetId, expected] of [[ids[0], [ids[0]]], [ids[2], [ids[0], ids[2]]], [ids[2], [ids[0]]], [ids[0], []]]) {
        host.clear();
        guest.send('suspect', { round: 1, targetId });
        const publicState = await host.wait(m => m.phase === 'playing' && m.players[1].suspectIds.join() === expected.join());
        assert.equal(publicState.results, null);
        assert.equal(publicState.players[1].voteId, null);
    }

    host.clear();
    guest.send('vote', { round: 1, targetId: ids[0], playerId: ids[2] });
    const firstVote = await host.wait(m => m.phase === 'playing' && m.players[1].voteId === ids[0]);
    assert.equal(firstVote.players[2].voteId, null);
    assert.equal(firstVote.results, null);

    guest.clear(); guest.send('vote', { round: 1, targetId: ids[2] });
    assert.match((await guest.wait(m => m.type === 'error')).message, /зафиксирован/);

    host.send('vote', { round: 1, targetId: ids[1] });
    const secondVote = await host.wait(m => m.phase === 'playing' && m.players[0].voteId === ids[1]);
    assert.equal(secondVote.results, null);
    clients[2].send('vote', { round: 1, targetId: ids[0] });
    await finishFullVote(clients, host);
    for (const c of clients) {
        const s = await c.wait(m => m.phase === 'revealed');
        assert.equal(s.wordPool, null);
        assert.equal(s.results.length, 3);
        assert.equal(s.results.filter(p => p.role === 'imposter').length, 1);
        assert.deepEqual(s.results.map(p => p.votes), [2, 1, 0]);
        assert.equal(s.winner, states[0].ownCard.role === 'imposter' ? 'players' : 'imposter');
        assert.equal(s.results[0].avatar, '🤡');
    }

    // Completed results remain intact when someone leaves before the next round.
    host.clear(); clients[2].send('leave');
    const afterLeave = await host.wait(m => m.phase === 'revealed' && m.players.length === 2);
    assert.deepEqual(afterLeave.results.map(p => p.votes), [2, 1, 0]);
    assert.deepEqual(afterLeave.results[0].voters.map(p => p.name), ['Player 1', 'Player 2']);
    host.clear(); host.send('reset');
    const reset = await host.wait(m => m.phase === 'lobby');
    assert.equal(reset.ownCard, null); assert.equal(reset.results, null);
    assert.ok(reset.players.every(p => p.voteId === null && p.suspectIds.length === 0));
    for (const file of ['/server.js', '/package.json', '/test/server.test.js', '/.env']) {
        assert.equal((await fetch(origin + file)).status, 404);
    }
    assert.equal((await fetch(origin + '/health')).status, 200);
});

test('reconnect restores only own role; host migration and departure cancel round', async t => {
    const { client } = await setup(t, { disconnectGrace: 500 });
    const { clients, code } = await roomOfThree(client);
    const [host, guest, other] = clients;
    const session = host.history.find(m => m.type === 'session');
    host.send('start');
    const before = await host.wait(m => m.phase === 'playing');
    host.send('vote', { round: 1, targetId: before.players[1].id });
    await guest.wait(m => m.phase === 'playing' && m.players[0].voteId === before.players[1].id);
    host.ws.close(); await once(host.ws, 'close');
    const reconnecting = await guest.wait(m => m.phase === 'playing' && m.hostId === m.selfId);
    assert.equal(reconnecting.players[0].online, false);
    assert.equal(reconnecting.players[0].latencyMs, null);
    const resumed = await client(); resumed.send('resume', { code, token: session.token });
    const restored = await resumed.wait(m => m.phase === 'playing');
    assert.deepEqual(restored.wordPool, before.wordPool);
    assert.deepEqual(restored.ownCard, before.ownCard); assert.equal(restored.results, null);
    assert.equal(restored.players[0].voteId, before.players[1].id);
    guest.clear();
    other.ws.close(); await once(other.ws, 'close');
    const reset = await guest.wait(m => m.phase === 'lobby' && m.players.length === 2);
    assert.equal(reset.ownCard, null); assert.equal(reset.results, null);
    assert.ok(reset.players.every(p => p.voteId === null && p.suspectIds.length === 0));
    guest.clear(); guest.send('start');
    assert.match((await guest.wait(m => m.type === 'error')).message, /3 до 8/);
});

test('room isolation, capacity, input validation and origin enforcement', async t => {
    const { client, origin } = await setup(t);
    const a = await client();
    a.send('create', { name: '' }); await a.wait(m => m.type === 'error');
    a.send('create', { name: '<b>Guest</b>' });
    const session = await a.wait(m => m.type === 'session');
    for (let i = 1; i < 8; i++) {
        const c = await client(); c.send('join', { name: 'Guest', code: session.code });
        await c.wait(m => m.type === 'session');
    }
    const ninth = await client(); ninth.send('join', { name: 'Ninth', code: session.code });
    assert.match((await ninth.wait(m => m.type === 'error')).message, /8 игроков/);
    ninth.send('create', { name: 'Other room' });
    const own = await ninth.wait(m => m.type === 'state');
    assert.notEqual(own.code, session.code); assert.equal(own.players.length, 1);
    a.clear(); a.send('category', { category: '__proto__' }); await a.wait(m => m.type === 'error');
    a.clear(); a.ws.send('{broken'); await a.wait(m => m.type === 'error');
    const bad = new WebSocket(origin.replace('http:', 'ws:') + '/ws', { origin: 'https://evil.example' });
    const [err] = await once(bad, 'error'); assert.match(err.message, /403/);
});

test('players independently see translations of the same secret card', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfThree(client);
    const [host, guest] = clients;
    const defaultLanguage = await host.wait(m => m.phase === 'lobby');
    assert.equal(defaultLanguage.language, 'ru');

    host.send('category', { category: 'drinks' });
    await host.wait(m => m.category === 'drinks');
    guest.send('language', { language: 'en' });
    await guest.wait(m => m.phase === 'lobby' && m.language === 'en');
    host.send('start');

    const states = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing')));
    assert.deepEqual(states.map(state => state.language), ['ru', 'en', 'ru']);
    const drinks = categories.find(category => category.id === 'drinks').cards;
    for (const state of states) {
        assert.deepEqual(state.wordPool, drinks.map(card => cardText(card, state.language)));
    }
    const civilians = states.filter(state => state.ownCard.role === 'civilian');
    const card = drinks.find(entry => civilians.every(state => cardText(entry, state.language) === state.ownCard.word));
    assert.ok(card, 'The words must come from the same card in both languages.');

    const index = states.findIndex(state => state === civilians[0]);
    const newLanguage = civilians[0].language === 'en' ? 'ru' : 'en';
    clients[index].send('language', { language: newLanguage });
    const switched = await clients[index].wait(m => m.phase === 'playing' && m.language === newLanguage);
    assert.equal(switched.round, states[index].round);
    assert.equal(switched.ownCard.word, cardText(card, newLanguage));
    assert.deepEqual(switched.wordPool, drinks.map(entry => cardText(entry, newLanguage)));
    assert.equal(switched.results, null);
});

test('each theme uses a single catalog of distinct cards with both translations', () => {
    for (const { id, cards } of categories) {
        const russian = cards.map(card => cardText(card, 'ru'));
        const english = cards.map(card => cardText(card, 'en'));
        assert.equal(russian.length, english.length, id);
        assert.ok(russian.every(Boolean) && english.every(Boolean), id);
        assert.equal(new Set(russian).size, cards.length, id);
        assert.equal(new Set(english).size, cards.length, id);
    }
    const heroes = categories.find(c => c.id === 'dota-heroes').cards;
    assert.ok(heroes.includes('Pudge') && heroes.every(card => typeof card === 'string'));
    const awkward = categories.find(c => c.id === 'awkward');
    assert.equal(awkward.cards.length, 58);
    assert.ok(awkward.cards.some(card => cardText(card, 'ru') === 'Пердануть в лифте'));
});

test('world brands keep their original names and food cards pair Russian and English dishes', () => {
    const brands = categories.find(c => c.id === 'world-brands');
    const food = categories.find(c => c.id === 'food');
    assert.deepEqual([brands.name, brands.englishName], ['Мировые бренды', 'World Brands']);
    assert.deepEqual([food.name, food.englishName], ['Еда', 'Food']);
    assert.ok(brands.cards.includes('H&M') && brands.cards.every(card => typeof card === 'string'));
    assert.ok(food.cards.every(card => Array.isArray(card) && card.length === 2));
    assert.ok(food.cards.some(([ru, en]) => ru === 'Пицца' && en === 'Pizza'));
});

test('only the host sets the pool size and everyone sees the same round pool', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfThree(client);
    const [host, guest] = clients;
    const catalog = categories[0].cards;
    guest.send('wordLimit', { count: 3 });
    assert.match((await guest.wait(m => m.type === 'error')).message, /хосту/);
    host.send('wordLimit', { count: catalog.length + 1 });
    assert.match((await host.wait(m => m.type === 'error')).message, /пределах/);
    for (const [round, count] of [[1, null], [2, 3]]) {
        host.send('wordLimit', { count });
        host.send('start');
        const states = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing' && m.round === round)));
        const pool = states.find(state => state.ownCard.role === 'imposter').wordPool;
        assert.equal(pool.length, count ?? catalog.length);
        assert.equal(new Set(pool).size, pool.length);
        assert.ok(pool.every(word => catalog.includes(word)));
        for (const civilian of states.filter(state => state.ownCard.role === 'civilian')) {
            assert.deepEqual(civilian.wordPool, pool);
            assert.ok(pool.includes(civilian.ownCard.word));
        }
        host.send('reset');
        const lobby = await host.wait(m => m.phase === 'lobby' && m.round === round);
        assert.equal(lobby.wordPool, null);
    }
});

test('without a strict majority a full vote still resolves a tie or a unique leader immediately', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfPlayers(client, 4);
    const [host] = clients;
    const cases = [
        { winner: 'players', mode: 'imposter' },
        { winner: 'imposter', mode: 'tie' },
        { winner: 'imposter', mode: 'civilian' }
    ];

    for (const [i, { winner, mode }] of cases.entries()) {
        const round = i + 1;
        host.send('start');
        const states = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing' && m.round === round)));
        const target = states.findIndex(state => state.ownCard.role === mode);
        const ids = states.map(state => state.selfId);
        for (const [index, player] of clients.entries()) {
            // A cycle ties 1–1–1–1. Otherwise two players vote for the leader and two split their votes.
            const split = target === -1 || index === target || index === (target + 1) % clients.length;
            const choice = split ? (index + 1) % clients.length : target;
            player.send('vote', { round, targetId: ids[choice] });
        }
        const final = await host.wait(m => m.phase === 'revealed' && m.round === round);
        assert.equal(final.awaitingGuess, false);
        assert.equal(final.guess, null);
        assert.equal(final.majority, null);
        assert.equal(final.winner, winner);
        assert.equal(final.results.reduce((sum, player) => sum + player.votes, 0), clients.length);
        host.send('reset');
        const reset = await host.wait(m => m.phase === 'lobby' && m.round === round);
        assert.equal(reset.winner, null);
    }
});

function ballotClock() {
    let now = 1_700_000_000_000;
    const timers = new Set();
    return {
        now: () => now,
        setTimeout(fn, delay) {
            const timer = { fn, at: now + delay };
            timers.add(timer);
            return timer;
        },
        clearTimeout: timer => timers.delete(timer),
        get pending() { return timers.size; },
        advance(ms, runTimers = true) {
            now += ms;
            if (!runTimers) return;
            for (const timer of timers) {
                if (timer.at > now) continue;
                timers.delete(timer);
                timer.fn();
            }
        }
    };
}

async function votingMajority(client, size, targetRole = 'imposter') {
    const { clients } = await roomOfPlayers(client, size);
    const [host] = clients;
    host.send('start');
    const states = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing')));
    const target = states.find(s => s.ownCard.role === targetRole);
    const targetId = target.selfId;
    const voters = clients.filter((_, i) => states[i] !== target);
    const needed = Math.floor(size / 2) + 1;
    if (size === 3 || size === 8) {
        // Make the last vote decisive in a room of three, and test a 4–1 split in a room of eight.
        const dissenter = size === 3 ? clients[states.indexOf(target)] : voters.at(-1);
        dissenter.send('vote', { round: 1, targetId: states.find(s => s !== target).selfId });
        await host.wait(m => m.players?.some(p => p.voteId));
    }
    for (const c of voters.slice(0, needed)) c.send('vote', { round: 1, targetId });
    const tally = count => host.wait(m => m.players?.filter(p => p.voteId === targetId).length === count);
    const before = await tally(needed - 1);
    assert.equal(before.phase, 'playing');
    assert.equal(before.awaitingGuess, false);
    const outcome = await tally(needed);
    assert.equal(outcome.phase, targetRole === 'imposter' ? 'playing' : 'revealed');
    assert.equal(outcome.awaitingGuess, targetRole === 'imposter');
    return { clients, states, targetId, needed };
}

for (const size of [3, 4, 6, 8]) {
    test(`a majority against the impostor in a room of ${size} requires a guess without a deadline`, async t => {
        const clock = ballotClock();
        const { client } = await setup(t, { majorityClock: clock });
        const { clients, states, targetId, needed } = await votingMajority(client, size);
        for (const [i, c] of clients.entries()) {
            const waiting = await c.wait(m => m.awaitingGuess);
            assert.equal(waiting.phase, 'playing');
            assert.equal(waiting.guess, null);
            assert.equal(waiting.majority, null);
            assert.equal(waiting.results, null);
            assert.equal(waiting.winner, null);
            assert.deepEqual(waiting.ownCard, states[i].ownCard);
            assert.deepEqual(Object.keys(waiting).sort(), Object.keys(states[i]).sort());
            assert.ok(waiting.players.every(p => !('role' in p || 'word' in p || 'token' in p)));
        }
        assert.equal(clock.pending, 0);
        clock.advance(86_400_000);
        clients[0].send('language', { language: 'en' });
        assert.equal((await clients[0].wait(m => m.language === 'en')).awaitingGuess, true);
        for (const c of await submitRequiredGuess(clients)) c.send('judgeGuess', { round: 1, correct: false });
        const result = await clients[0].wait(m => m.phase === 'revealed');
        assert.equal(result.awaitingGuess, false);
        assert.equal(result.winner, 'players');
        assert.equal(result.results.find(p => p.id === targetId).votes, needed);
        assert.equal(clock.pending, 0);
    });

    test(`a majority against a civilian in a room of ${size} immediately wins the round for the impostor`, async t => {
        const clock = ballotClock();
        const { client } = await setup(t, { majorityClock: clock });
        const { clients, states, targetId, needed } = await votingMajority(client, size, 'civilian');
        const voters = states[0].players.filter(p => p.id !== targetId).slice(0, needed);
        for (const c of clients) {
            const result = await c.wait(m => m.phase === 'revealed');
            for (const m of c.history.filter(m => m.phase === 'playing')) {
                assert.equal(m.awaitingGuess, false);
                assert.equal(m.winner, null);
                assert.equal(m.results, null);
                assert.ok(m.players.every(p => !('role' in p || 'word' in p)));
            }
            assert.equal(result.winner, 'imposter');
            assert.equal(result.awaitingGuess, false);
            assert.equal(result.guess, null);
            assert.equal(result.majority, null);
            const target = result.results.find(p => p.id === targetId);
            assert.equal(target.role, 'civilian');
            assert.equal(target.votes, needed);
            assert.deepEqual(target.voters.map(p => p.name), voters.map(p => p.name));
        }
        assert.equal(clock.pending, 0);
        clock.advance(60_000);
        const impostor = clients[states.findIndex(s => s.ownCard.role === 'imposter')];
        impostor.send('guess', { round: 1, answer: 'Поздний ответ' });
        await impostor.wait(m => m.type === 'error');
        const [host] = clients;
        host.send('start');
        await host.wait(m => m.phase === 'playing' && m.round === 2);
        host.send('vote', { round: 1, targetId: states[1].selfId });
        host.send('language', { language: 'en' });
        const next = await host.wait(m => m.language === 'en');
        assert.equal(next.phase, 'playing');
        assert.equal(next.guess, null);
        assert.ok(next.players.every(p => p.voteId === null));
        assert.equal(host.history.filter(m => m.phase === 'revealed').length, 1);
    });
}

test('waiting for the impostor freezes votes, suspicions and bonds until reset', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfPlayers(client, 4);
    const [host] = clients;
    host.send('start');
    const states = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing')));
    const index = states.findIndex(s => s.ownCard.role === 'imposter');
    const impostor = clients[index];
    const d = states[index].selfId;
    const civilians = clients.filter(c => c !== impostor);
    const [a, b, c] = states.filter(s => s.selfId !== d).map(s => s.selfId);
    civilians[0].send('offerBond', { round: 1, targetId: d });
    await impostor.wait(m => m.bondOfferFrom === a);
    impostor.send('answerBond', { round: 1, targetId: a, accept: true });
    await host.wait(m => m.bonds?.length);
    civilians[1].send('offerBond', { round: 1, targetId: d });
    await impostor.wait(m => m.bondOfferFrom === b);
    for (const voter of civilians) voter.send('vote', { round: 1, targetId: d });
    const waiting = await impostor.wait(m => m.awaitingGuess);
    assert.equal(waiting.bondOfferFrom, null);
    for (const [type, targetId] of [['vote', a], ['suspect', a], ['offerBond', c], ['answerBond', b], ['removeBond', a]]) {
        impostor.clear();
        impostor.send(type, { round: 1, targetId, accept: true });
        assert.match((await impostor.wait(m => m.type === 'error')).message, /Дождитесь ответа/);
    }
    const [civilian] = civilians;
    civilian.clear();
    civilian.send('guess', { round: 1, answer: 'Тест' });
    assert.match((await civilian.wait(m => m.type === 'error')).message, /только импостер/);
    impostor.send('language', { language: 'en' });
    const frozen = await impostor.wait(m => m.language === 'en');
    assert.equal(frozen.awaitingGuess, true);
    assert.deepEqual(frozen.bonds, [[a, d]]);
    assert.equal(frozen.players[index].voteId, null);
    assert.deepEqual(frozen.players[index].suspectIds, []);
    host.send('reset');
    assert.equal((await host.wait(m => m.phase === 'lobby' && m.round === 1)).awaitingGuess, false);
    host.send('start');
    const next = await host.wait(m => m.phase === 'playing' && m.round === 2);
    assert.equal(next.awaitingGuess, false);
    assert.ok(next.players.every(p => p.voteId === null));
});

test('host migration and resume preserve the required guess and locked votes until a player leaves', async t => {
    const { client } = await setup(t);
    const { clients, states, targetId } = await votingMajority(client, 4);
    const [host, guest, third] = clients;
    const { code, token } = host.history.find(m => m.type === 'session');
    host.ws.close();
    const migrated = await guest.wait(m => m.phase === 'playing' && m.hostId === m.selfId);
    assert.equal(migrated.awaitingGuess, true);
    const resumed = await client();
    resumed.send('resume', { code, token });
    const restored = await resumed.wait(m => m.phase === 'playing');
    assert.equal(restored.awaitingGuess, true);
    assert.equal(restored.majority, null);
    assert.deepEqual(restored.ownCard, states[0].ownCard);
    assert.deepEqual(restored.players.map(p => p.voteId), migrated.players.map(p => p.voteId));
    assert.equal(restored.players.filter(p => p.voteId === targetId).length, 3);
    third.send('leave');
    const cancelled = await guest.wait(m => m.phase === 'lobby' && m.round === 1);
    assert.equal(cancelled.awaitingGuess, false);
    assert.ok(cancelled.players.every(p => p.voteId === null));
});

for (const [correct, finishEarly] of [[true, false], [false, false], [false, true], [true, true]]) {
    test(`required guess with three ${correct ? 'yes' : 'no'} decisions and ${finishEarly ? 'all responses' : 'a timeout'}`, async t => {
        const clock = ballotClock();
        const { client } = await setup(t, { majorityClock: clock });
        const { clients, states, targetId } = await votingMajority(client, 6);
        const impostor = clients[states.findIndex(s => s.ownCard.role === 'imposter')];
        const civilians = await submitRequiredGuess(clients);
        assert.equal(clock.pending, 0);
        const judge = (i, choice) => civilians[i].send('judgeGuess', { round: 1, correct: choice });
        judge(0, correct); judge(1, correct);
        assert.equal((await impostor.wait(m => m.guess?.reviewed === 2)).majority, null);
        if (finishEarly) {
            judge(2, !correct);
            assert.equal((await impostor.wait(m => m.guess?.reviewed === 3)).majority, null);
        }
        const reviewed = finishEarly ? 4 : 3;
        judge(reviewed - 1, correct);
        const pending = await impostor.wait(m => m.guess?.reviewed === reviewed);
        assert.deepEqual(pending.guess, { text: 'Тест', reviewed, total: 5, decided: false });
        assert.deepEqual(pending.majority, { deadline: clock.now() + 10_000, serverNow: clock.now() });
        clock.advance(9_999);
        impostor.send('language', { language: 'en' });
        const active = await impostor.wait(m => m.language === 'en');
        assert.equal(active.phase, 'playing');
        assert.equal(active.majority.deadline, pending.majority.deadline);
        if (finishEarly) judge(4, !correct);
        else clock.advance(1);
        const result = await impostor.wait(m => m.phase === 'revealed');
        assert.equal(result.winner, correct ? 'imposter' : 'players');
        assert.equal(result.results.find(p => p.id === targetId).votes, 4);
        assert.equal(result.guess.reviewed, finishEarly ? 5 : 3);
        assert.equal(result.majority, null);
        assert.equal(clock.pending, 0);
    });
}

async function reviewMajority(client, size) {
    const { clients } = await roomOfPlayers(client, size);
    clients[0].send('start');
    const states = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing')));
    const impostor = clients[states.findIndex(s => s.ownCard.role === 'imposter')];
    const civilians = clients.filter(c => c !== impostor);
    impostor.send('guess', { round: 1, answer: 'Тест' });
    await impostor.wait(m => m.guess);
    const needed = Math.floor(civilians.length / 2) + 1;
    for (const c of civilians.slice(0, needed)) c.send('judgeGuess', { round: 1, correct: true });
    const { majority } = await clients[0].wait(m => m.majority);
    return { clients, civilians, majority };
}

test('a voluntary guess keeps its review deadline across host migration and reconnect', async t => {
    const clock = ballotClock();
    const { client } = await setup(t, { majorityClock: clock });
    const { clients: [host, guest], majority } = await reviewMajority(client, 6);
    const { code, token } = host.history.find(m => m.type === 'session');
    clock.advance(3_000);
    host.ws.close();
    const migrated = await guest.wait(m => m.phase === 'playing' && m.hostId === m.selfId);
    assert.deepEqual(migrated.majority, { deadline: majority.deadline, serverNow: clock.now() });
    clock.advance(2_000);
    const resumed = await client();
    resumed.send('resume', { code, token });
    const restored = await resumed.wait(m => m.phase === 'playing');
    assert.deepEqual(restored.majority, { deadline: majority.deadline, serverNow: clock.now() });
    assert.equal(restored.awaitingGuess, false);
    clock.advance(5_000);
    assert.equal((await resumed.wait(m => m.phase === 'revealed')).winner, 'imposter');
});

test('a late review cannot change an expired decision while its timeout is queued', async t => {
    const clock = ballotClock();
    const { client } = await setup(t, { majorityClock: clock });
    const { civilians } = await reviewMajority(client, 6);
    const last = civilians.at(-1);
    clock.advance(10_000, false);
    last.send('judgeGuess', { round: 1, correct: false });
    const result = await last.wait(m => m.phase === 'revealed');
    assert.equal(result.guess.reviewed, 3);
    assert.equal(result.winner, 'imposter');
    assert.equal(result.majority, null);
    assert.equal(clock.pending, 0);
    clock.advance(10_000);
    last.send('judgeGuess', { round: 1, correct: false });
    await last.wait(m => m.type === 'error');
    assert.equal(last.history.filter(m => m.phase === 'revealed').length, 1);
});

test('reset and departure cancel the countdown only in the affected room', async t => {
    const clock = ballotClock();
    const { client } = await setup(t, { majorityClock: clock });
    const { clients: [host] } = await reviewMajority(client, 4);
    clock.advance(1_000);
    const { clients: [other, guest], majority } = await reviewMajority(client, 6);
    assert.equal(clock.pending, 2);
    host.send('reset');
    assert.equal((await host.wait(m => m.phase === 'lobby' && m.round === 1)).majority, null);
    assert.equal(clock.pending, 1);
    host.send('start');
    await host.wait(m => m.phase === 'playing' && m.round === 2);
    clock.advance(9_000);
    host.send('language', { language: 'en' });
    const next = await host.wait(m => m.language === 'en');
    assert.equal(next.phase, 'playing');
    assert.equal(next.majority, null);
    other.send('language', { language: 'en' });
    assert.equal((await other.wait(m => m.language === 'en')).majority.deadline, majority.deadline);
    guest.send('leave');
    const cancelled = await other.wait(m => m.phase === 'lobby' && m.round === 1);
    assert.equal(cancelled.majority, null);
    assert.equal(clock.pending, 0);
});

test('the second avatar sheet extends the original selection and survives reconnects', async t => {
    assert.deepEqual(avatars.slice(0, 20), [
        '🐱', '🐶', '🦊', '🐻', '🐼', '🐸', '🦝', '🐰', '🦉', '🐥',
        '🦆', '🐙', '🦔', '🦈', '🦭', '🤡', '👻', '💀', '🗿', '🐲'
    ]);
    assert.equal(avatars.length, 40);
    assert.equal(new Set(avatars).size, avatars.length);
    const { client, origin } = await setup(t);
    const sheet = await fetch(origin + '/party-avatars-2.png');
    assert.equal(sheet.status, 200);
    assert.equal(sheet.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await sheet.arrayBuffer());
    assert.equal(png.readUInt32BE(16) / 5, png.readUInt32BE(20) / 4);

    const host = await client();
    host.send('create', { name: 'Host', avatar: 'pig' });
    const { code, token } = await host.wait(m => m.type === 'session');
    const guest = await client();
    guest.send('join', { code, name: 'Guest', avatar: 'unicorn' });
    await guest.wait(m => m.type === 'session');
    host.ws.close();
    await once(host.ws, 'close');
    const replacement = await client();
    replacement.send('resume', { code, token });
    const state = await replacement.wait(m => m.type === 'state');
    assert.deepEqual(state.players.map(p => p.avatar), ['pig', 'unicorn']);
});

test('avatar availability is public and updates when a competing player joins or leaves', async t => {
    const { client } = await setup(t);
    const [host, guest, watcher] = [await client(), await client(), await client()];
    host.send('create', { name: 'Host', avatar: '🤡' });
    const { code } = await host.wait(message => message.type === 'session');
    watcher.send('watchAvatars', { code });
    const first = await watcher.wait(message => message.type === 'avatars');
    assert.deepEqual(first, { type: 'avatars', code, taken: ['🤡'] });

    guest.send('join', { code, name: 'Guest', avatar: '🦊' });
    await guest.wait(message => message.type === 'session');
    await watcher.wait(message => message.type === 'avatars' && message.taken.includes('🦊'));

    watcher.send('join', { code, name: 'Watcher', avatar: '🦊' });
    assert.match((await watcher.wait(message => message.type === 'error')).message, /занят/);

    watcher.clear();
    guest.send('leave');
    await watcher.wait(message => message.type === 'avatars' && !message.taken.includes('🦊'));
    watcher.send('join', { code, name: 'Watcher', avatar: '🦊' });
    const joined = await watcher.wait(message => message.type === 'state');
    assert.equal(joined.players.find(player => player.id === joined.selfId).avatar, '🦊');
});

test('changing the next theme preserves the current round, card and vote', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfThree(client);
    const [host, guest] = clients;
    host.send('category', { category: 'drinks' });
    await host.wait(message => message.category === 'drinks');
    host.send('start');
    const before = await host.wait(message => message.phase === 'playing');
    host.send('vote', { round: before.round, targetId: before.players[1].id });
    await host.wait(message => message.players?.[0].voteId === before.players[1].id);
    guest.send('category', { category: 'actors' });
    assert.match((await guest.wait(message => message.type === 'error')).message, /хосту/);

    host.send('category', { category: 'actors' });
    const changed = await host.wait(message => message.category === 'actors');
    assert.equal(changed.round, before.round);
    assert.equal(changed.roundCategory, 'drinks');
    assert.deepEqual(changed.wordPool, before.wordPool);
    assert.deepEqual(changed.ownCard, before.ownCard);
    assert.equal(changed.players[0].voteId, before.players[1].id);

    host.send('reset');
    await host.wait(message => message.phase === 'lobby' && message.category === 'actors');
    host.send('start');
    const next = await host.wait(message => message.phase === 'playing' && message.round === before.round + 1);
    assert.equal(next.roundCategory, 'actors');
    assert.ok(next.players.every(player => player.voteId === null));
});

test('abstaining is rejected and voting does not lock suspicions', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfThree(client);
    const [host, guest, third] = clients;
    host.send('start');
    const playing = await host.wait(message => message.phase === 'playing');
    const [hostId, guestId] = playing.players.map(player => player.id);
    guest.send('abstain', { round: playing.round, targetId: hostId });
    assert.match((await guest.wait(message => message.type === 'error')).message, /Неизвестное действие/);
    guest.send('vote', { round: playing.round, targetId: hostId });
    await host.wait(message => message.players?.[1]?.voteId === hostId);
    guest.send('suspect', { round: playing.round, targetId: hostId });
    await host.wait(message => message.players?.[1]?.suspectIds.includes(hostId));
    host.send('vote', { round: playing.round, targetId: guestId });
    third.send('vote', { round: playing.round, targetId: guestId });
    await finishFullVote(clients, guest);
    const done = await host.wait(message => message.phase === 'revealed');
    assert.deepEqual(done.results.map(result => result.votes), [1, 2, 0]);
    guest.clear();
    guest.send('start');
    assert.match((await guest.wait(message => message.type === 'error')).message, /хосту/);
    host.send('start');
    const next = await host.wait(message => message.phase === 'playing' && message.round === playing.round + 1);
    assert.equal(next.results, null);
    assert.equal(next.winner, null);
    assert.notDeepEqual(next.playerOrder, playing.playerOrder);
    assert.ok(next.players.every(player => player.voteId === null && player.suspectIds.length === 0));
});

test('the impostor can enter one guess and the civilians decide the winner', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfThree(client);
    const [host] = clients;
    for (const [round, choices, winner] of [[1, [true, true], 'imposter'], [2, [true, false], 'players']]) {
        host.send('start');
        const dealing = await Promise.all(clients.map(c => c.wait(m => m.phase === 'playing' && m.round === round)));
        const impostorIndex = dealing.findIndex(state => state.ownCard.role === 'imposter');
        const impostor = clients[impostorIndex];
        const civilians = clients.filter(c => c !== impostor);
        // A lone vote against a civilian must not overrule the review of a voluntary guess.
        const targetId = round === 1 ? dealing[impostorIndex].selfId : dealing[clients.indexOf(civilians[1])].selfId;
        assert.equal(dealing[impostorIndex].guess, null);
        civilians[0].clear();
        civilians[0].send('guess', { round, answer: 'Тест' });
        assert.match((await civilians[0].wait(m => m.type === 'error')).message, /только импостер/);
        civilians[0].send('vote', { round, targetId });
        await host.wait(m => m.phase === 'playing' && m.round === round && m.players.some(p => p.voteId === targetId));

        impostor.send('guess', { round, answer: ' Тест ' });
        const pending = await impostor.wait(m => m.phase === 'playing' && m.round === round && m.guess?.text === 'Тест');
        assert.deepEqual(pending.guess, { text: 'Тест', reviewed: 0, total: 2, decided: false });
        assert.deepEqual(pending.ownCard, { role: 'imposter' });
        assert.equal(pending.results, null);
        impostor.clear();
        impostor.send('guess', { round, answer: 'Другой ответ' });
        assert.match((await impostor.wait(m => m.type === 'error')).message, /уже отправлен/);
        impostor.clear();
        impostor.send('judgeGuess', { round, correct: true });
        assert.match((await impostor.wait(m => m.type === 'error')).message, /только мирные/);
        civilians[1].clear();
        civilians[1].send('vote', { round, targetId: dealing[impostorIndex].selfId });
        assert.match((await civilians[1].wait(m => m.type === 'error')).message, /оцените ответ/);

        civilians[0].clear();
        civilians[0].send('judgeGuess', { round, correct: choices[0] });
        await civilians[0].wait(m => m.phase === 'playing' && m.guess?.decided && m.guess.reviewed === 1);
        civilians[0].send('judgeGuess', { round, correct: false });
        assert.match((await civilians[0].wait(m => m.type === 'error')).message, /зафиксировано/);
        civilians[1].send('judgeGuess', { round, correct: choices[1] });
        for (const c of clients) {
            const result = await c.wait(m => m.phase === 'revealed' && m.round === round);
            assert.equal(result.winner, winner);
            assert.equal(result.guess.text, 'Тест');
            assert.equal(result.results.reduce((sum, player) => sum + player.votes, 0), 1);
        }
    }
});

test('only the invited player can answer a bond offer, and accepted bonds are public for one round', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfThree(client);
    const [host, guest, observer] = clients;
    host.send('start');
    const [hostId, guestId, observerId] = await Promise.all(clients.map(async c =>
        (await c.wait(m => m.phase === 'playing')).selfId
    ));
    clients.forEach(c => c.clear());
    host.send('offerBond', { round: 1, targetId: guestId });
    const offered = await Promise.all(clients.map(c => c.wait(m => m.type === 'state')));
    assert.deepEqual(offered.map(m => [m.bondOfferFrom, m.bondOfferTo, m.bonds]), [
        [null, guestId, []], [hostId, null, []], [null, null, []]
    ]);

    observer.send('answerBond', { round: 1, targetId: hostId, accept: true });
    await observer.wait(m => m.type === 'error');
    observer.clear();
    guest.send('offerBond', { round: 1, targetId: hostId });
    await guest.wait(m => m.type === 'error');

    guest.send('answerBond', { round: 1, targetId: hostId, accept: false });
    await host.wait(m => m.type === 'state' && m.bondOfferTo === null);
    observer.send('offerBond', { round: 1, targetId: guestId });
    await guest.wait(m => m.bondOfferFrom === observerId);
    guest.send('answerBond', { round: 1, targetId: observerId, accept: true });
    for (const c of clients) {
        const state = await c.wait(m => m.bonds?.length === 1);
        assert.deepEqual(state.bonds, [[observerId, guestId]]);
        assert.equal(state.bondOfferFrom, null);
        assert.equal(state.bondOfferTo, null);
    }
    host.clear();
    host.send('removeBond', { round: 1, targetId: guestId });
    await host.wait(m => m.type === 'error');
    host.send('reset');
    await host.wait(m => m.phase === 'lobby');
    host.send('start');
    assert.deepEqual((await host.wait(m => m.phase === 'playing' && m.round === 2)).bonds, []);
});

test('parallel offers stay private, queue for each recipient and allow removing just one bond', async t => {
    const { client } = await setup(t);
    const { clients } = await roomOfThree(client);
    const [host, guest, third] = clients;
    host.send('start');
    const [a, b, c] = await Promise.all(clients.map(async user =>
        (await user.wait(m => m.phase === 'playing')).selfId
    ));
    host.send('offerBond', { round: 1, targetId: b });
    host.send('offerBond', { round: 1, targetId: c });
    await host.wait(m => m.bondOfferToIds?.length === 2);
    third.send('offerBond', { round: 1, targetId: b });
    await third.wait(m => m.bondOfferToIds?.includes(b));
    const invite = await guest.wait(m => m.bondOfferFrom === a);
    assert.deepEqual(invite.bondOfferToIds, []);
    guest.send('answerBond', { round: 1, targetId: a, accept: true });
    await guest.wait(m => m.bondOfferFrom === c);
    guest.send('answerBond', { round: 1, targetId: c, accept: true });
    third.send('answerBond', { round: 1, targetId: a, accept: true });
    await Promise.all(clients.map(user => user.wait(m => m.bonds?.length === 3)));
    for (const [type, targetId, round] of [['offerBond', b, 1], ['removeBond', a, 1], ['removeBond', c, 0]]) {
        host.clear();
        host.send(type, { targetId, round });
        await host.wait(m => m.type === 'error');
    }
    clients.forEach(user => user.clear());
    guest.send('removeBond', { round: 1, targetId: a });
    for (const user of clients) {
        const state = await user.wait(m => m.bonds?.length === 2);
        assert.deepEqual(new Set(state.bonds), new Set([[c, b], [a, c]]));
    }
});
