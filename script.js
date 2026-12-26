function dismissPickerOutside(root, close) {
    root.addEventListener('focusout', event => {
        // Safari can blur a focused option before clicking another button without focusing it.
        if (event.relatedTarget && !root.contains(event.relatedTarget)) close();
    });
    document.addEventListener('pointerdown', event => {
        if (!root.contains(event.target)) close();
    });
}

// The same picker is used for room settings and local play.
function createPicker(id, options, value, onChange = () => {}) {
    const root = document.getElementById(`${id}Picker`);
    root.className = 'picker';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = id;
    trigger.className = 'picker-trigger';
    trigger.setAttribute('aria-expanded', 'false');

    const label = document.querySelector(`label[for="${id}"]`);
    label.id = `${id}Label`;
    const display = document.createElement('span');
    display.id = `${id}Value`;
    trigger.setAttribute('aria-labelledby', `${label.id} ${display.id}`);
    trigger.append(display);

    const list = document.createElement('div');
    list.id = `${id}Options`;
    list.className = 'picker-options';
    list.hidden = true;
    list.setAttribute('role', 'group');
    list.setAttribute('aria-labelledby', label.id);
    trigger.setAttribute('aria-controls', list.id);
    root.append(trigger, list);

    function close(restoreFocus = false) {
        list.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        if (id === 'onlineCategory') {
            for (const property of ['left', 'width', 'max-height', 'top', 'bottom']) {
                list.style.removeProperty(property);
            }
        }
        if (restoreFocus) trigger.focus();
    }

    function update() {
        display.textContent = options.find(option => option.value === value)?.label ?? '';
        for (const option of list.children) {
            option.setAttribute('aria-pressed', String(option.dataset.value === value));
        }
    }

    function setOptions(next) {
        options = next;
        list.replaceChildren(...options.map(option => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'picker-option';
            button.dataset.value = option.value;
            button.textContent = option.label;
            button.addEventListener('click', () => {
                value = option.value;
                update();
                close(true);
                onChange(value);
            });
            return button;
        }));
        update();
    }

    function positionRoomThemes() {
        if (list.hidden || id !== 'onlineCategory' || document.body.dataset.roundPhase !== 'lobby') return;
        const rect = trigger.getBoundingClientRect();
        const gap = 8;
        const bottomSpace = window.innerHeight - rect.bottom - gap * 2;
        const topSpace = rect.top - gap * 2;
        const above = bottomSpace < 180 && topSpace > bottomSpace;
        list.style.left = `${rect.left}px`;
        list.style.width = `${rect.width}px`;
        list.style.maxHeight = `${Math.min(window.innerHeight * .58, above ? topSpace : bottomSpace)}px`;
        list.style.top = above ? 'auto' : `${rect.bottom + gap}px`;
        list.style.bottom = above ? `${window.innerHeight - rect.top + gap}px` : 'auto';
    }

    function open(focusOption = false) {
        list.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        positionRoomThemes();
        if (focusOption) {
            const selected = list.querySelector('[aria-pressed="true"]');
            (selected ?? list.firstElementChild)?.focus();
        }
    }

    trigger.addEventListener('click', () => {
        if (list.hidden) open(true);
        else close();
    });
    dismissPickerOutside(root, close);
    if (id === 'onlineCategory') window.addEventListener('resize', positionRoomThemes);
    root.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !list.hidden) {
            event.preventDefault();
            close(true);
        } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            if (list.hidden) {
                open(true);
                return;
            }
            const buttons = Array.from(list.children);
            const index = buttons.indexOf(document.activeElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
                : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[next]?.focus();
        }
    });

    setOptions(options);
    return {
        get value() { return value; },
        set value(next) { value = next; update(); },
        set disabled(next) { trigger.disabled = next; if (next) close(); },
        setOptions
    };
}

function themeName(category, language) {
    return language === 'en' ? category.englishName : category.name;
}

function themeOptions(language) {
    return categories.map(category => ({
        value: category.id,
        label: `${themeName(category, language)} (${category.cards.length})`
    }));
}

function setAvatarArt(element, emoji) {
    const index = Math.max(avatars.indexOf(emoji), 0);
    const tile = index % 20;
    element.dataset.avatarIndex = String(index);
    element.classList.toggle('avatar-sheet-2', index >= 20);
    element.style.setProperty('--avatar-x', `${(tile % 5) * 25}%`);
    element.style.setProperty('--avatar-y', `${Math.floor(tile / 5) * 100 / 3}%`);
    element.textContent = emoji;
}

function playerAvatar(emoji) {
    const avatar = document.createElement('span');
    avatar.className = 'player-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    setAvatarArt(avatar, avatars.includes(emoji) ? emoji : avatars[0]);
    return avatar;
}


const localCategory = createPicker('localCategory', themeOptions(preferredLanguage), categories[0].id);
const playerCountInput = createPicker('playerCount', Array.from({ length: 6 }, (_, i) => ({
    value: String(i + 3), label: String(i + 3)
})), '3', updateNameInputs);

const localPanel = document.getElementById('localPanel');
const localSetup = document.getElementById('setup');
const localNames = document.getElementById('nameInputs');
const localBoard = document.getElementById('gameBoard');
const localHeading = document.getElementById('localRoundHeading');
const localTheme = document.getElementById('localRoundTheme');
const localProgress = document.getElementById('localProgress');
const localContent = document.getElementById('cardsContainer');
const localAction = document.getElementById('localAction');
const localSettings = document.getElementById('resetGame');
const localRoster = avatars.slice(0, 8).map((avatar, index) => ({ avatar, number: index + 1, name: '' }));
let localRound;

function localPlayerName(player) {
    return player.name || t('playerNumber', { number: player.number });
}

function updateNameInputs() {
    localNames.replaceChildren(...localRoster.slice(0, Number(playerCountInput.value)).map(player => {
        const row = document.createElement('label');
        row.className = 'local-name';
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 24;
        input.name = `player-${player.number}`;
        input.value = player.name;
        input.placeholder = t('playerNumber', { number: player.number });
        input.setAttribute('aria-label', input.placeholder);
        input.addEventListener('input', () => { player.name = input.value; });
        row.append(playerAvatar(player.avatar), input);
        return row;
    }));
}
updateNameInputs();

localSetup.addEventListener('submit', event => {
    event.preventDefault();
    startLocalRound();
});

function resetLocalGame({ clearSetup = false } = {}) {
    localRound = null;
    localSetup.classList.remove('hidden');
    localBoard.classList.add('hidden');
    localContent.replaceChildren();
    delete localPanel.dataset.localPhase;
    localPanel.style.removeProperty('--local-players');
    if (clearSetup) {
        localCategory.value = categories[0].id;
        playerCountInput.value = '3';
        for (const player of localRoster) player.name = '';
        updateNameInputs();
    }
}

localSettings.addEventListener('click', () => {
    resetLocalGame();
    document.getElementById('localCategory').focus();
});

function startLocalRound() {
    const theme = categories.find(category => category.id === localCategory.value);
    const participants = localRoster.slice(0, Number(playerCountInput.value));
    const order = shuffleRoundOrder(participants.map(player => player.number), localRound?.players.map(player => player.number));
    const imposter = Math.floor(Math.random() * participants.length);
    const previous = localRound?.card;
    const words = theme.cards.length > 1 ? theme.cards.filter(card => card !== previous) : theme.cards;
    localRound = {
        theme,
        card: words[Math.floor(Math.random() * words.length)],
        players: order.map((number, index) => {
            const player = localRoster[number - 1];
            return { ...player, name: player.name.trim(), imposter: index === imposter, vote: null };
        }),
        number: (localRound?.number ?? 0) + 1,
        turn: 0,
        phase: 'deal',
        cardOpen: false,
        selected: null
    };
    localSetup.classList.add('hidden');
    localBoard.classList.remove('hidden');
    renderLocalRound(true);
}

function localIdentity(player) {
    const identity = document.createElement('span');
    identity.className = 'local-identity';
    const name = document.createElement('strong');
    name.textContent = localPlayerName(player);
    name.title = name.textContent;
    identity.append(playerAvatar(player.avatar), name);
    return identity;
}

function renderLocalTurn(player, phase, cardOpen) {
    const panel = document.createElement('div');
    panel.className = 'local-turn';
    if (phase === 'handoff') {
        const prompt = document.createElement('p');
        prompt.className = 'local-turn-prompt';
        prompt.textContent = t('localPassTo');
        panel.append(prompt);
    }
    panel.append(localIdentity(player));
    if (phase === 'deal') {
        const face = document.createElement('div');
        face.className = 'local-role-card';
        if (cardOpen) {
            face.dataset.role = player.imposter ? 'imposter' : 'civilian';
            const label = document.createElement('span');
            const word = document.createElement('strong');
            word.tabIndex = -1;
            label.textContent = t('localSecret');
            word.textContent = player.imposter ? t('youAreImposter') : cardText(localRound.card, interfaceLanguage);
            if (!player.imposter) face.append(label);
            face.append(word);
        } else {
            face.setAttribute('aria-hidden', 'true');
            face.textContent = '?';
        }
        panel.append(face);
    }
    return panel;
}

function renderLocalPlayers(voting = false) {
    const { players, turn, selected } = localRound;
    const list = document.createElement('ul');
    list.className = 'local-player-grid';
    const count = players.length - Number(voting);
    list.style.setProperty('--local-columns', String(count <= 3 ? count : Math.ceil(count / 2)));
    for (const player of players) {
        if (voting && player === players[turn]) continue;
        const item = document.createElement('li');
        if (voting) {
            const choice = document.createElement('button');
            choice.type = 'button';
            choice.setAttribute('aria-pressed', String(selected === player.number));
            choice.append(localIdentity(player));
            choice.onclick = () => {
                localRound.selected = player.number;
                for (const button of list.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button === choice));
                localAction.disabled = false;
            };
            item.append(choice);
        } else {
            item.append(localIdentity(player));
        }
        list.append(item);
    }
    return list;
}

function renderLocalResults() {
    const { players, card } = localRound;
    const counts = new Map(players.map(player => [player.number, 0]));
    for (const player of players) counts.set(player.vote, counts.get(player.vote) + 1);
    const mostVotes = Math.max(...counts.values());
    const leaders = players.filter(player => counts.get(player.number) === mostVotes);
    const civiliansWin = leaders.length === 1 && leaders[0].imposter;
    const winner = document.createElement('p');
    winner.className = 'winner-banner';
    winner.classList.toggle('imposter-wins', !civiliansWin);
    winner.textContent = t(civiliansWin ? 'playersWin' : 'impostorWins');
    const word = document.createElement('p');
    word.className = 'local-result-word';
    const wordLabel = document.createElement('span');
    wordLabel.textContent = t('localRoundWord');
    const wordText = document.createElement('strong');
    wordText.textContent = cardText(card, interfaceLanguage);
    word.append(wordLabel, wordText);

    const list = document.createElement('ul');
    list.className = 'local-result-list';
    for (const player of players) {
        const row = document.createElement('li');
        row.classList.toggle('is-imposter', player.imposter);
        const role = document.createElement('span');
        role.className = 'local-result-role';
        role.textContent = t(player.imposter ? 'imposter' : 'localCivilian');
        const votes = document.createElement('span');
        votes.className = 'local-result-votes';
        votes.textContent = t('voteCount', { count: counts.get(player.number) });
        row.append(localIdentity(player), role, votes);
        list.append(row);
    }
    localContent.append(winner, word, list);
}

function renderLocalRound(focusHeading = false) {
    const { phase, players, turn, cardOpen, selected, theme, number } = localRound;
    const voter = players[turn];
    const headings = { deal: 'playerCards', discuss: 'localDiscussion', handoff: 'localVoting', vote: 'localVoting', results: 'resultsHeading' };
    const actions = { deal: cardOpen ? 'localPassCard' : 'showCard', discuss: 'localStartVoting', handoff: 'localPickVote', vote: 'castVote', results: 'nextRound' };
    localPanel.dataset.localPhase = phase;
    localPanel.style.setProperty('--local-players', String(players.length));
    localHeading.textContent = t(headings[phase]);
    const label = `${themeName(theme, interfaceLanguage)} (${theme.cards.length})`;
    localTheme.textContent = t('roundThemeSummary', { theme: label });
    const showProgress = ['deal', 'handoff', 'vote'].includes(phase);
    localProgress.textContent = showProgress ? `${turn + 1}/${players.length}` : t('localRoundNumber', { number });
    localAction.textContent = t(actions[phase]);
    localAction.disabled = phase === 'vote' && selected === null;
    localSettings.classList.toggle('hidden', phase !== 'results');
    localContent.replaceChildren();

    if (phase === 'results') {
        renderLocalResults();
    } else if (phase === 'deal' || phase === 'handoff') {
        localContent.append(renderLocalTurn(voter, phase, cardOpen));
    } else {
        const prompt = document.createElement('p');
        prompt.className = 'local-board-prompt';
        prompt.textContent = phase === 'vote' ? t('localVoteFor', { name: localPlayerName(voter) }) : t('localDiscussionTip');
        localContent.append(prompt, renderLocalPlayers(phase === 'vote'));
    }
    if (focusHeading) localHeading.focus({ preventScroll: true });
}

localAction.addEventListener('click', () => {
    const round = localRound;
    switch (round.phase) {
        case 'deal':
            if (!round.cardOpen) {
                round.cardOpen = true;
                renderLocalRound();
                localContent.querySelector('[data-role] strong').focus({ preventScroll: true });
                return;
            }
            round.cardOpen = false;
            if (++round.turn === round.players.length) {
                round.turn = 0;
                round.phase = 'discuss';
            }
            break;
        case 'discuss':
            round.phase = 'handoff';
            break;
        case 'handoff':
            round.phase = 'vote';
            break;
        case 'vote':
            if (round.selected === null) return;
            round.players[round.turn].vote = round.selected;
            round.selected = null;
            round.phase = ++round.turn === round.players.length ? 'results' : 'handoff';
            break;
        case 'results':
            startLocalRound();
            return;
    }
    renderLocalRound(true);
});

function hideLocalPrivateView() {
    if (!localRound) return;
    if (localRound.phase === 'vote') {
        localRound.phase = 'handoff';
        localRound.selected = null;
    } else if (!localRound.cardOpen) {
        return;
    }
    localRound.cardOpen = false;
    renderLocalRound();
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) hideLocalPrivateView();
});
document.addEventListener('imposter-language-change', () => {
    localCategory.setOptions(themeOptions(interfaceLanguage));
    updateNameInputs();
    if (localRound) renderLocalRound();
});

const themeToggle = document.getElementById('themeToggle');
function showAppearance(light) {
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    themeToggle.setAttribute('aria-pressed', String(!light));
    document.querySelector('meta[name="theme-color"]').content = light ? '#faeced' : '#2b1947';
}
try { showAppearance(localStorage.getItem('imposter-theme') !== 'dark'); } catch { showAppearance(true); }
themeToggle.addEventListener('click', () => {
    const light = document.documentElement.dataset.theme !== 'light';
    showAppearance(light);
    try { localStorage.setItem('imposter-theme', light ? 'light' : 'dark'); } catch {}
});

const rulesDialog = document.getElementById('rulesDialog');
document.getElementById('showRules').addEventListener('click', () => rulesDialog.showModal());
