(() => {
    const $ = id => document.getElementById(id);
    const playerList = $('roomPlayers');
    const playerScrollbar = $('playerScrollbar');
    const playerScrollThumb = playerScrollbar.firstElementChild;
    const playerMarksDialog = $('playerMarksDialog');
    const preview = $('markPreview');
    let activeMark, hideTimer, restoringFocus = false;
    let inspectedMarks;
    let scrollGrabOffset = 0;
    const guessDialog = $('guessDialog');
    const guessReview = $('guessReview');
    let countdownTimer, countdownEnd;
    const bondDialog = $('bondDialog');
    const leaveDialog = $('leaveDialog');
    const notesPanel = $('imposterNotes');
    const wordLimitInput = $('wordLimit');
    const wordsList = $('imposterWords');
    const wordsDrawer = wordsList.parentElement;
    const guessWordsToggle = $('guessWordsToggle');
    const notesStorage = 'imposter-word-notes';
    let notesKey = '', notesLanguage, wordMarks = {};
    let socket, state, session = null, retryTimer, screen = 'home', cardKey = '', resultsKey = '', guessKey = '';
    const isOnline = () => screen === 'create' || screen === 'join';
    const modeButtons = { local: $('localMode'), create: $('createMode'), join: $('joinMode') };
    try { session = JSON.parse(sessionStorage.getItem('imposter-session')); } catch {}
    const inviteParams = new URLSearchParams(location.search);
    const invite = inviteParams.get('room');
    const lastRoomKey = 'last_room';
    let copyTimer;
    let connectionMessage = 'connecting', watchedCode = null;
    let takenAvatars = new Set();

    function roomCode() {
        return $('roomCode').value.trim().toUpperCase();
    }

    function syncAvatarWatch() {
        const code = screen === 'join' && !state && /^[A-F0-9]{6}$/.test(roomCode()) ? roomCode() : null;
        if (code === watchedCode) return;
        takenAvatars = new Set();
        refreshAvatarChoosers();
        if (socket?.readyState !== WebSocket.OPEN) return;
        watchedCode = code;
        socket.send(JSON.stringify({ type: 'watchAvatars', code }));
    }

    function setConnection(key) {
        connectionMessage = key;
        $('connectionStatus').textContent = t(key);
    }
    if (invite) {
        $('roomCode').value = invite.trim().toUpperCase().slice(0, 6);
        $('inviteHint').classList.toggle('hidden', !$('roomCode').value);
        if (session?.code !== $('roomCode').value) session = null;
    } else {
        const rememberedCode = session?.code || loadPreference(lastRoomKey);
        if (/^[A-F0-9]{6}$/.test(rememberedCode)) $('roomCode').value = rememberedCode;
    }
    let displayedLanguage = preferredLanguage;
    const onlineCategory = createPicker('onlineCategory', themeOptions(displayedLanguage), categories[0].id, category => {
        send('category', { category });
    });
    const error = message => {
        $('onlineError').textContent = guessDialog.open || bondDialog.open ? '' : message;
        $('guessError').textContent = guessDialog.open ? message : '';
        $('bondError').textContent = bondDialog.open ? message : '';
    };
    function saveSession(value) {
        session = value;
        try {
            if (value) sessionStorage.setItem('imposter-session', JSON.stringify(value));
            else sessionStorage.removeItem('imposter-session');
        } catch {}
    }
    function send(type, fields = {}) {
        error('');
        if (socket?.readyState !== WebSocket.OPEN) { error(t('connectionRequired')); return; }
        socket.send(JSON.stringify({ type, ...fields }));
    }
    function clearRoom() {
        renderCountdown(false);
        $('guessWaiting').hidden = true;
        $('guessForm').reset();
        hideMark();
        clearTimeout(copyTimer);
        $('copyFeedback').textContent = '';
        saveSession(null); state = null; cardKey = ''; resultsKey = ''; guessKey = '';
        watchedCode = null;
        takenAvatars = new Set();
        refreshAvatarChoosers();
        $('roomPanel').classList.add('hidden');
        document.body.dataset.screen = screen;
        delete document.body.dataset.roundPhase;
        $('backHome').classList.remove('hidden');
        $('ownCard').replaceChildren();
        $('resultsDialog').close();
        leaveDialog.close();
        playerMarksDialog.close();
        guessDialog.close();
        guessReview.close();
        bondDialog.close();
        renderImposterNotes();
        $('results').replaceChildren();
        setConnection(connectionMessage);
        showEntry();
        syncAvatarWatch();
    }
    function connect() {
        if (!isOnline() || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
        if (!['http:', 'https:'].includes(location.protocol)) {
            setConnection('serverRequired');
            return;
        }
        setConnection('connecting');
        const connection = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`);
        socket = connection;
        connection.onopen = () => {
            if (socket !== connection || !isOnline()) return;
            setConnection('connected');
            if (session) send('resume', { ...session, language: preferredLanguage });
            else syncAvatarWatch();
        };
        connection.onmessage = event => {
            if (socket !== connection || !isOnline()) return;
            const msg = JSON.parse(event.data);
            if (msg.type === 'avatars' && !state && screen === 'join' && msg.code === watchedCode) {
                takenAvatars = new Set(msg.taken);
                refreshAvatarChoosers();
            }
            if (msg.type === 'session') { saveSession({ code: msg.code, token: msg.token }); }
            if (msg.type === 'state') {
                if (state?.code !== msg.code) savePreference(lastRoomKey, msg.code);
                if (!state) {
                    const self = msg.players.find(player => player.id === msg.selfId);
                    if (self) {
                        for (const field of nameFields) field.value = self.name;
                        savePreference('imposter-name', self.name);
                        if (avatars.includes(self.avatar)) chooseAvatar(self.avatar);
                    }
                }
                if (state?.phase !== msg.phase || state?.round !== msg.round || msg.guess) $('guessForm').reset();
                if (state?.phase !== msg.phase || state?.awaitingGuess !== msg.awaitingGuess) leaveDialog.close();
                if (msg.majority) {
                    // Measure remaining time against the server clock, even after a reload.
                    const end = performance.now() + (msg.majority.deadline - msg.majority.serverNow);
                    countdownEnd = state?.majority?.deadline === msg.majority.deadline ? Math.min(countdownEnd, end) : end;
                }
                state = msg;
                render();
            }
            if (msg.type === 'error') {
                error(translateServerMessage(msg.message));
                if (state) render();
            }
            if (msg.type === 'sessionExpired') { clearRoom(); error(t('sessionExpired')); }
            if (msg.type === 'left') {
                $('roomCode').value = state?.code || session?.code || loadPreference(lastRoomKey);
                $('inviteHint').classList.add('hidden');
                const url = new URL(location.href);
                if (url.searchParams.has('room')) {
                    url.searchParams.delete('room');
                    url.searchParams.delete('lang');
                    history.replaceState(null, '', url);
                }
                clearRoom();
                (screen === 'create' ? $('hostName') : $('roomCode')).focus();
            }
        };
        connection.onclose = () => {
            if (socket !== connection || !isOnline()) return;
            guessKey = '';
            setConnection('disconnected');
            leaveDialog.close();
            watchedCode = null;
            takenAvatars = new Set();
            refreshAvatarChoosers();
            $('ownCard').replaceChildren(); cardKey = '';
            onlineCategory.disabled = true;
            if (state) render();
            if (isOnline()) retryTimer = setTimeout(connect, 1500);
        };
        connection.onerror = () => {
            if (socket === connection && isOnline()) {
                setConnection('serverUnavailable');
            }
        };
    }
    function showEntry() {
        $('createEntry').classList.toggle('hidden', Boolean(state) || screen !== 'create');
        $('joinEntry').classList.toggle('hidden', Boolean(state) || screen !== 'join');
        for (const [mode, button] of Object.entries(modeButtons)) {
            button.setAttribute('aria-pressed', String(screen === mode));
            button.disabled = Boolean(state);
        }
    }

    function selectScreen(next) {
        if (state) return;
        if (screen === 'local' && next !== 'local') resetLocalGame({ clearSetup: true });
        screen = next;
        document.body.dataset.screen = next;
        document.querySelector('.mode-switch').classList.toggle('hidden', next !== 'home');
        $('backHome').classList.toggle('hidden', next === 'home');
        setConnection(connectionMessage);
        error('');
        $('localPanel').classList.toggle('hidden', screen !== 'local');
        $('onlinePanel').classList.toggle('hidden', !isOnline());
        showEntry();
        syncAvatarWatch();
        if (!isOnline()) {
            clearTimeout(retryTimer);
            socket?.close();
        } else {
            connect();
        }
    }

    function render() {
        const host = state.selfId === state.hostId;
        const playing = state.phase === 'playing';
        const entering = $('roomPanel').classList.contains('hidden');
        $('roomPanel').dataset.phase = state.phase;
        document.body.dataset.screen = 'room';
        document.body.dataset.roundPhase = state.phase;
        $('backHome').classList.add('hidden');
        $('roomCount').textContent = `${state.players.length}/8`;
        $('playerBoardHeading').textContent = t('players');
        showEntry();
        $('roomPanel').classList.remove('hidden');
        $('roomTitle').textContent = state.code;
        $('roomNotice').textContent = translateServerMessage(state.notice);
        if (displayedLanguage !== interfaceLanguage) {
            displayedLanguage = interfaceLanguage;
            onlineCategory.setOptions(themeOptions(displayedLanguage));
        }
        onlineCategory.value = state.category;
        const inLobby = state.phase === 'lobby';
        $('roomHeadingLabel').dataset.i18n = inLobby ? 'roomCode' : 'room';
        $('roomHeadingLabel').textContent = t($('roomHeadingLabel').dataset.i18n);
        const connected = socket?.readyState === WebSocket.OPEN;
        onlineCategory.disabled = !host || !connected;
        const nextTheme = categories.find(category => category.id === state.category);
        const categoryChanged = wordLimitInput.dataset.category !== state.category;
        wordLimitInput.dataset.category = state.category;
        wordLimitInput.dataset.max = nextTheme.cards.length;
        wordLimitInput.placeholder = t('allThemeWords', { count: nextTheme.cards.length });
        wordLimitInput.disabled = !host || !connected;
        if (categoryChanged || (document.activeElement !== wordLimitInput && wordLimitInput.getAttribute('aria-invalid') !== 'true')) {
            wordLimitInput.value = state.wordLimit ?? '';
        }
        validateWordLimit();

        document.querySelector('label[for="onlineCategory"]').textContent = t(inLobby ? 'roundTheme' : 'nextRoundTheme');
        const activeTheme = categories.find(category => category.id === state.roundCategory);
        const theme = activeTheme && themeName(activeTheme, interfaceLanguage);
        $('roundTheme').textContent = playing && theme ? t('roundThemeSummary', { theme }) : '';
        $('activeTheme').classList.toggle('hidden', !activeTheme);
        $('activeTheme').textContent = theme ? t('currentTheme', { theme }) : '';
        renderImposterNotes(activeTheme);
        renderPlayers(playing, connected);
        if (activeMark) refreshMark();
        if (playerMarksDialog.open) refreshPlayerMarks();
        renderBondOffer(playing, connected);
        renderGuess(playing, connected);
        renderCountdown(playing && connected && state.guess && state.majority);
        $('startRound').classList.toggle('hidden', !host || !inLobby);
        $('startRound').disabled = !connected || state.players.length < 3 || state.players.some(p => !p.online);
        $('resetRound').classList.toggle('hidden', !host || !playing);
        $('resetRound').disabled = !connected;
        $('nextRound').classList.toggle('hidden', !host || state.phase !== 'revealed');
        $('nextRound').disabled = !connected;
        const votes = state.players.filter(p => p.voteId).length;
        $('roundStatus').textContent = t(inLobby ? 'lobbyStatus' : playing ? 'playingStatus' : 'revealedStatus', {
            round: state.round, ready: votes, count: state.players.length
        });
        const key = `${state.code}:${state.round}:${state.phase}:${connected}`;
        if (key !== cardKey) {
            cardKey = key; $('ownCard').replaceChildren();
            if (connected && playing && state.ownCard) {
                const button = document.createElement('button');
                button.className = 'secret-card';
                button.setAttribute('aria-pressed', 'false');
                button.onclick = () => {
                    const shown = button.getAttribute('aria-pressed') === 'false';
                    button.setAttribute('aria-pressed', String(shown));
                    refreshOwnCard();
                };
                $('ownCard').append(button);
            }
        }
        refreshOwnCard();
        renderResults();
        if (entering && !$('resultsDialog').open) $('roomHeading').focus();
    }

    const avatarNames = [
        ['Кот в очках', 'Cat in shades'], ['Пёс', 'Dog'], ['Лиса', 'Fox'], ['Медведь', 'Bear'],
        ['Панда', 'Panda'], ['Лягушка', 'Frog'], ['Енот', 'Raccoon'], ['Кролик', 'Rabbit'],
        ['Сова', 'Owl'], ['Цыплёнок', 'Chick'], ['Утка', 'Duck'], ['Осьминог', 'Octopus'],
        ['Ёж', 'Hedgehog'], ['Акула', 'Shark'], ['Тюлень', 'Seal'], ['Клоун', 'Clown'],
        ['Призрак', 'Ghost'], ['Череп', 'Skull'], ['Моаи', 'Moai'], ['Дракон', 'Dragon'],
        ['Поросёнок', 'Piglet'], ['Капибара', 'Capybara'], ['Хомяк', 'Hamster'], ['Сиба-ину', 'Shiba Inu'],
        ['Козёл', 'Goat'], ['Попугай-пират', 'Pirate parrot'], ['Аксолотль', 'Axolotl'], ['Пингвин-агент', 'Agent penguin'],
        ['Ленивец', 'Sloth'], ['Обезьянка в наушниках', 'Monkey in headphones'], ['Рыцарь', 'Knight'], ['Робот', 'Robot'],
        ['Пришелец', 'Alien'], ['Чертёнок', 'Little devil'], ['Ниндзя', 'Ninja'], ['Гриб', 'Mushroom'],
        ['Кактус', 'Cactus'], ['Морж', 'Walrus'], ['Лев', 'Lion'], ['Единорог', 'Unicorn']
    ];

    function avatarName(emoji) {
        return avatarNames[avatars.indexOf(emoji)]?.[interfaceLanguage === 'en' ? 1 : 0] ?? t('avatar');
    }

    function loadPreference(key) {
        try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
    }

    function savePreference(key, value) {
        try { localStorage.setItem(key, value); } catch {}
    }

    function randomAvatar(excluded) {
        const choices = avatars.filter(emoji => !excluded.has(emoji));
        return choices[Math.floor(Math.random() * choices.length)];
    }

    const nameFields = [$('hostName'), $('guestName')];
    for (const field of nameFields) {
        field.value = loadPreference('imposter-name').slice(0, 24);
        field.addEventListener('input', () => {
            savePreference('imposter-name', field.value);
            for (const other of nameFields) {
                if (other !== field) other.value = field.value;
            }
        });
    }
    const savedAvatar = loadPreference('imposter-avatar');
    let chosenAvatar = avatars.includes(savedAvatar) ? savedAvatar : randomAvatar(new Set());
    let hasAvatarPreference = avatars.includes(savedAvatar);
    function chooseAvatar(emoji) {
        chosenAvatar = emoji;
        hasAvatarPreference = true;
        savePreference('imposter-avatar', emoji);
        refreshAvatarChoosers();
    }

    const avatarChoosers = ['host', 'guest'].map(mode => {
        const root = $(`${mode}AvatarPicker`);
        const profile = document.createElement('div');
        profile.className = 'avatar-profile';
        const preview = playerAvatar(chosenAvatar);

        const actions = document.createElement('div');
        actions.className = 'avatar-tools';
        const iconButton = (className, label) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `avatar-tool ${className}`;
            button.dataset.i18nLabel = label;
            button.setAttribute('aria-label', t(label));
            return button;
        };
        const random = iconButton('avatar-random', 'randomAvatar');
        const trigger = iconButton('avatar-trigger', 'chooseAvatar');
        trigger.setAttribute('aria-expanded', 'false');
        actions.append(random, trigger);

        const status = document.createElement('small');
        status.className = 'avatar-preview-status';
        status.hidden = true;
        profile.append(preview, actions, status);

        const grid = document.createElement('div');
        grid.id = `${mode}AvatarOptions`;
        grid.className = 'avatar-options';
        const dialog = document.createElement('dialog');
        dialog.id = `${mode}AvatarDialog`;
        dialog.className = 'results-dialog avatar-dialog';
        trigger.setAttribute('aria-haspopup', 'dialog');
        trigger.setAttribute('aria-controls', dialog.id);

        const header = document.createElement('header');
        header.className = 'results-header';
        const heading = document.createElement('h2');
        heading.id = `${mode}AvatarHeading`;
        heading.dataset.i18n = 'chooseAvatar';
        heading.textContent = t('chooseAvatar');
        dialog.setAttribute('aria-labelledby', heading.id);
        const closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'close-dialog';
        closeButton.textContent = '×';
        closeButton.dataset.i18nLabel = 'close';
        closeButton.setAttribute('aria-label', t('close'));
        closeButton.onclick = () => dialog.close();
        header.append(heading, closeButton);
        dialog.append(header, grid);
        root.append(profile, dialog);

        dialog.addEventListener('close', () => {
            trigger.setAttribute('aria-expanded', 'false');
            trigger.focus();
        });
        dialog.addEventListener('click', event => {
            if (event.target !== dialog) return;
            const rect = dialog.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right
                || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
        });

        const options = avatars.map(emoji => {
            const option = document.createElement('button');
            option.type = 'button';
            const tag = document.createElement('small');
            tag.className = 'avatar-taken-tag';
            tag.hidden = true;
            option.append(playerAvatar(emoji), tag);
            option.onclick = () => {
                chooseAvatar(emoji);
                dialog.close();
            };
            grid.append(option);
            return { emoji, option, tag };
        });

        trigger.onclick = () => {
            if (dialog.open) return;
            dialog.showModal();
            trigger.setAttribute('aria-expanded', 'true');
            (grid.querySelector('[aria-pressed="true"]:enabled') || grid.querySelector('button:enabled'))?.focus();
        };
        random.onclick = () => {
            const excluded = new Set(mode === 'guest' ? takenAvatars : []);
            excluded.add(chosenAvatar);
            const next = randomAvatar(excluded);
            if (next) chooseAvatar(next);
            random.focus();
        };

        function refresh() {
            setAvatarArt(preview, chosenAvatar);
            const previewTaken = mode === 'guest' && takenAvatars.has(chosenAvatar);
            profile.classList.toggle('avatar-preview-taken', previewTaken);
            status.hidden = !previewTaken;
            status.textContent = previewTaken ? t('avatarTaken') : '';
            random.title = t('randomAvatar');
            trigger.title = t('chooseAvatar');
            for (const { emoji, option, tag } of options) {
                const unavailable = mode === 'guest' && takenAvatars.has(emoji);
                const name = avatarName(emoji);
                option.disabled = unavailable;
                option.setAttribute('aria-pressed', String(emoji === chosenAvatar));
                option.setAttribute('aria-label', unavailable ? `${name} · ${t('avatarTaken')}` : name);
                tag.hidden = !unavailable;
                tag.textContent = unavailable ? t('avatarTaken') : '';
            }
        }
        refresh();
        return refresh;
    });

    function refreshAvatarChoosers() {
        if (!hasAvatarPreference && takenAvatars.has(chosenAvatar)) {
            chosenAvatar = randomAvatar(takenAvatars) ?? chosenAvatar;
        }
        for (const refresh of avatarChoosers) refresh();
    }

    function playersForDetails(id, kind) {
        if (state.phase === 'revealed') {
            return kind === 'vote-mark' ? state.results.find(player => player.id === id)?.voters ?? [] : [];
        }
        return state.players.filter(player => {
            if (kind === 'vote-mark') return player.voteId === id;
            if (kind === 'suspect-mark') return player.suspectIds.includes(id);
            return player.id !== id && state.bonds.some(pair => pair.includes(id) && pair.includes(player.id));
        }).sort((a, b) => state.playerOrder.indexOf(a.id) - state.playerOrder.indexOf(b.id));
    }

    function markItems(players) {
        return players.map(player => {
            const item = document.createElement('li');
            item.append(playerAvatar(player.avatar), player.name);
            return item;
        });
    }

    function refreshPlayerMarks() {
        const { id, kind, label } = inspectedMarks;
        const marked = state?.phase !== 'lobby' && state?.players.find(player => player.id === id);
        if (!marked) return playerMarksDialog.close();
        const players = playersForDetails(id, kind);
        if (!players.length) return playerMarksDialog.close();
        $('playerMarksHeading').textContent = `${t(label)} · ${marked.name}`;
        $('playerMarkNames').replaceChildren(...markItems(players));
    }

    function bindMarkDetails(button, id, kind, label, players) {
        button.type = 'button';
        button.setAttribute('aria-haspopup', 'dialog');
        button.title = players.map(player => player.name).join(', ');
        button.onclick = event => {
            event.stopPropagation();
            inspectedMarks = { id, kind, label };
            refreshPlayerMarks();
            playerMarksDialog.showModal();
        };
    }

    function renderImposterNotes(theme) {
        const pool = state?.wordPool;
        $('showRoundWords').hidden = !pool;
        if (!pool) {
            notesPanel.close();
            if (notesKey) {
                wordsList.replaceChildren();
                notesKey = '';
                wordMarks = {};
            }
            try { sessionStorage.removeItem(notesStorage); } catch {}
            return;
        }

        const canMark = state.ownCard.role === 'imposter';
        const key = `${state.code}:${state.selfId}:${state.round}:${theme.id}`;
        const newRound = key !== notesKey;
        const language = `${state.language}:${interfaceLanguage}`;
        if (!newRound && notesLanguage === language) return;
        if (newRound) {
            notesKey = key;
            wordMarks = {};
            try {
                if (canMark) {
                    const stored = JSON.parse(sessionStorage.getItem(notesStorage));
                    if (stored?.key === key && stored.marks && typeof stored.marks === 'object') wordMarks = stored.marks;
                } else {
                    sessionStorage.removeItem(notesStorage);
                }
            } catch {}
            notesPanel.close();
        }
        notesLanguage = language;
        const top = newRound ? 0 : wordsList.scrollTop;
        $('imposterNotesHeading').textContent = `${themeName(theme, interfaceLanguage)} (${pool.length})`;
        const collator = new Intl.Collator(state.language, { numeric: true });
        function compareWords(a, b) {
            return Number(a.dataset.mark === 'reject') - Number(b.dataset.mark === 'reject')
                || collator.compare(a.firstElementChild.textContent, b.firstElementChild.textContent)
                || (canMark ? Number(a.dataset.wordIndex) - Number(b.dataset.wordIndex) : 0);
        }
        // Keep the original pool index for marks, even when translations sort differently.
        const rows = pool.map((text, index) => {
            const row = document.createElement('li');
            const word = document.createElement('span');
            word.className = 'imposter-word';
            word.textContent = text;
            row.append(word);
            if (!canMark) return row;

            row.dataset.wordIndex = index;
            const actions = [['fit', '✓', 'wordFits'], ['reject', '×', 'wordDoesNotFit']].map(([value, icon, label]) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'word-mark-button';
                button.dataset.mark = value;
                button.textContent = icon;
                button.title = t(label, { word: text });
                button.setAttribute('aria-label', button.title);
                button.onclick = () => {
                    const wasRejected = wordMarks[index] === 'reject';
                    if (wordMarks[index] === value) delete wordMarks[index];
                    else wordMarks[index] = value;
                    update();
                    if (wasRejected !== (wordMarks[index] === 'reject')) {
                        const successor = [...wordsList.children].find(other => other !== row && compareWords(row, other) < 0);
                        wordsList.insertBefore(row, successor ?? null);
                        button.focus({ preventScroll: true });
                    }
                    try { sessionStorage.setItem(notesStorage, JSON.stringify({ key, marks: wordMarks })); } catch {}
                };
                return button;
            });
            function update() {
                row.dataset.mark = wordMarks[index] ?? '';
                for (const button of actions) button.setAttribute('aria-pressed', String(button.dataset.mark === row.dataset.mark));
            }
            row.append(...actions);
            update();
            return row;
        });
        wordsList.replaceChildren(...rows.sort(compareWords));
        wordsList.scrollTop = top;
    }

    function renderCountdown(active) {
        clearTimeout(countdownTimer);
        const banner = $('roundCountdown');
        const review = $('guessCountdown');
        banner.hidden = !active;
        review.hidden = !active || !state.guess;
        if (!active) return;

        function tick() {
            const remaining = Math.max(0, countdownEnd - performance.now());
            const seconds = Math.ceil(remaining / 1000);
            const value = t('majoritySeconds', { seconds });
            banner.querySelector('strong').textContent = value;
            review.querySelector('strong').textContent = value;
            if (seconds) countdownTimer = setTimeout(tick, Math.ceil(remaining - (seconds - 1) * 1000));
        }
        tick();
    }

    function renderGuess(playing, connected) {
        const imposter = state.ownCard?.role === 'imposter';
        const pending = playing && state.guess;
        const waiting = playing && state.awaitingGuess;
        $('guessWaiting').hidden = !waiting;
        $('waitingLabel').textContent = waiting ? t(imposter ? 'yourGuessTurn' : 'waitingForGuess') : '';
        $('resumeGuess').hidden = !waiting || !imposter;
        $('resumeGuess').disabled = !connected;
        $('requiredGuessHint').hidden = !waiting || !imposter;
        $('openGuess').classList.toggle('hidden', !playing || !imposter || waiting || Boolean(pending));
        $('openGuess').disabled = !connected;
        $('openGuessReview').classList.toggle('hidden', !pending);
        $('submitGuess').disabled = !connected;
        if (!playing || !imposter || pending) guessDialog.close();
        if (!pending) guessReview.close();
        const key = waiting || pending ? `${state.code}:${state.round}:${waiting ? 'waiting' : 'review'}` : '';
        const entering = connected && key && key !== guessKey;
        if (connected) guessKey = key;
        if (entering) {
            hideMark();
            playerMarksDialog.close();
            notesPanel.close();
            if (waiting && imposter && !guessDialog.open) openGuessForm();
        }
        if (!pending) return;
        $('guessText').textContent = pending.text;
        $('guessWordReference').classList.toggle('hidden', imposter);
        $('guessWordReference').textContent = imposter ? '' : t('guessReference', { word: state.ownCard.word });
        $('guessProgress').textContent = t('guessProgress', { ready: pending.reviewed, total: pending.total });
        $('guessDecisions').classList.toggle('hidden', imposter || pending.decided);
        $('rejectGuess').disabled = !connected;
        $('acceptGuess').disabled = !connected;
        if (entering && !guessReview.open) guessReview.showModal();
    }

    function answerBond(accept) {
        $('rejectBond').disabled = $('acceptBond').disabled = true;
        send('answerBond', { targetId: state.bondOfferFrom, round: state.round, accept });
    }

    $('rejectBond').onclick = () => answerBond(false);
    $('acceptBond').onclick = () => answerBond(true);
    bondDialog.addEventListener('cancel', event => {
        event.preventDefault();
        if (!$('rejectBond').disabled) answerBond(false);
    });

    function renderBondOffer(playing, connected) {
        const proposer = playing && !state.awaitingGuess && !state.guess && state.players.find(player => player.id === state.bondOfferFrom);
        if (!proposer) {
            bondDialog.close();
            $('bondError').textContent = '';
            return;
        }
        $('bondMessage').textContent = t('bondMessage', { name: proposer.name });
        $('rejectBond').disabled = $('acceptBond').disabled = !connected;
        if (!bondDialog.open) bondDialog.showModal();
    }

    function markIcon(kind) {
        return $('markIcons').content.querySelector(`[data-mark="${kind}"]`).cloneNode(true);
    }

    function actionIcon(type) {
        if (type === 'offerBond') return markIcon('bonds');
        const icon = document.createElement('span');
        icon.className = `round-action-icon ${type}-icon`;
        icon.setAttribute('aria-hidden', 'true');
        return icon;
    }

    function cardAction(type, target, self, connected) {
        const voting = type === 'vote';
        const bonding = type === 'offerBond';
        const pending = bonding && state.bondOfferToIds.includes(target.id);
        const bonded = bonding && state.bonds.some(pair => pair.includes(self.id) && pair.includes(target.id));
        const active = bonding ? bonded : voting ? self.voteId === target.id : self.suspectIds.includes(target.id);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'round-card-action';
        button.dataset.action = type;
        const bondLabel = bonded ? 'removeBond' : pending ? 'bondPending' : 'bondPlayer';
        const label = t(bonding ? bondLabel : voting ? 'votePlayer' : 'suspectPlayer', { name: target.name });
        button.title = label;
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', String(active));
        button.disabled = !connected || state.awaitingGuess || Boolean(state.guess) || (voting && Boolean(self.voteId));
        if (bonding) {
            button.disabled ||= pending || (!bonded && !target.online);
            button.classList.toggle('pending', pending);
        }
        button.append(actionIcon(type));
        button.onclick = () => {
            if (voting) {
                for (const vote of playerList.querySelectorAll('[data-action="vote"]')) vote.disabled = true;
            }
            send(bonded ? 'removeBond' : type, { targetId: target.id, round: state.round });
        };
        return button;
    }

    function updatePlayerScrollbar() {
        const { scrollTop, scrollHeight, clientHeight } = playerList;
        const maxScroll = scrollHeight - clientHeight;
        const scrollable = state && state.phase !== 'playing' && clientHeight > 0 && maxScroll > 0;
        playerScrollbar.hidden = !scrollable;
        playerList.tabIndex = scrollable ? 0 : -1;
        if (!scrollable) return;
        const thumbSize = Math.max(.14, clientHeight / scrollHeight);
        const progress = Math.min(1, Math.max(0, scrollTop / maxScroll));
        playerScrollThumb.style.height = `${100 * thumbSize}%`;
        playerScrollThumb.style.top = `${100 * (1 - thumbSize) * progress}%`;
    }

    function movePlayerScrollbar(event) {
        const track = playerScrollbar.getBoundingClientRect();
        const thumbHeight = playerScrollThumb.getBoundingClientRect().height;
        const travel = track.height - thumbHeight;
        if (travel <= 0) return;
        const progress = (event.clientY - track.top - scrollGrabOffset * thumbHeight) / travel;
        playerList.scrollTop = progress * (playerList.scrollHeight - playerList.clientHeight);
    }

    function renderPlayers(playing, connected) {
        const list = playerList;
        const inLobby = state.phase === 'lobby';
        const revealed = state.phase === 'revealed';
        const scrollTop = playing ? 0 : list.scrollTop;
        const count = state.players.length;
        list.style.setProperty('--player-columns', String(count <= 3 ? count : Math.ceil(count / 2)));
        list.style.setProperty('--player-rows', String(count <= 3 ? 1 : 2));
        const focus = document.activeElement;
        const rowId = list.contains(focus) ? focus.closest('li')?.dataset.playerId : null;
        const focusedAction = focus.dataset.action;
        const focusedGroup = focus.dataset.kind;
        const self = state.players.find(player => player.id === state.selfId);
        const playersById = new Map(state.players.map(player => [player.id, player]));
        const displayPlayers = state.playerOrder?.map(id => playersById.get(id)).filter(Boolean) ?? state.players;
        restoringFocus = Boolean(rowId);
        list.replaceChildren(...displayPlayers.map(player => {
            const li = document.createElement('li');
            li.dataset.playerId = player.id;
            li.tabIndex = -1;

            const identity = document.createElement('div');
            identity.className = 'player-identity';
            const name = document.createElement('strong');
            if (revealed) {
                name.textContent = player.name;
                name.title = player.name;
                identity.append(playerAvatar(player.avatar), name);
                const voters = playersForDetails(player.id, 'vote-mark');
                const total = document.createElement(voters.length ? 'button' : 'span');
                total.className = 'result-player-votes';
                total.textContent = t('voteCount', { count: voters.length });
                if (voters.length) bindMarkDetails(total, player.id, 'vote-mark', 'voteMarks', voters);
                li.append(identity, total);
                return li;
            }
            name.textContent = player.id === state.selfId ? `${player.name} (${t('self')})` : player.name;
            if (!playing) name.title = player.name;
            identity.append(playerAvatar(player.avatar));
            const playerLabel = playing ? document.createElement('span') : identity;
            if (playing) {
                playerLabel.className = 'round-player-label';
                identity.append(playerLabel);
            }
            playerLabel.append(name);
            const meta = document.createElement('span');
            meta.className = 'player-meta';
            const labels = [];
            if (player.id === state.hostId) labels.push(t('host'));
            if (!player.online && !inLobby) labels.push(t('reconnecting'));
            meta.textContent = labels.join(' · ');
            if (labels.length) playerLabel.append(meta);
            if (inLobby) {
                const presence = document.createElement('span');
                presence.className = 'player-presence';
                presence.dataset.state = player.online ? 'online' : 'reconnecting';
                if (!player.online) {
                    presence.textContent = t('playerReconnecting');
                } else if (Number.isInteger(player.latencyMs)) {
                    presence.textContent = t('playerPing', { ms: player.latencyMs });
                } else {
                    presence.textContent = '—';
                    presence.title = t('playerPingPending');
                }
                identity.append(presence);
            }
            li.append(identity);
            if (playing && player.id !== self.id) {
                li.append(cardAction('offerBond', player, self, connected), cardAction('suspect', player, self, connected),
                    cardAction('vote', player, self, connected));
            }
            if (playing) {
                li.classList.toggle('my-suspicion', self.suspectIds.includes(player.id));
                li.classList.toggle('my-vote', self.voteId === player.id);
                const details = document.createElement('div');
                details.className = 'player-details';
                const groups = [
                    markGroup(player, 'vote-mark', 'voteMarks'),
                    markGroup(player, 'suspect-mark', 'suspicionMarks'),
                    markGroup(player, 'bonds', 'bonds')
                ];
                details.append(...groups.filter(Boolean));
                li.append(details);
            }
            return li;
        }));

        if (!playing) list.scrollTop = scrollTop;
        updatePlayerScrollbar();
        if (rowId) {
            const row = Array.from(list.children).find(el => el.dataset.playerId === rowId);
            const button = focusedAction && row?.querySelector(`[data-action="${focusedAction}"]:enabled`);
            const group = focusedGroup && row?.querySelector(`[data-kind="${focusedGroup}"]:enabled`);
            (button || group || row)?.focus({ preventScroll: true });
        }
        restoringFocus = false;
        if (playing) highlightPerson();
    }

    function markGroup(player, kind, label) {
        const people = playersForDetails(player.id, kind);
        if (!people.length) return null;
        const strip = document.createElement('button');
        strip.type = 'button';
        strip.className = `player-mark ${kind}`;
        strip.dataset.kind = kind;
        const badge = document.createElement('span');
        badge.className = 'mark-badge';
        const total = document.createElement('span');
        total.className = 'mark-total';
        total.textContent = String(people.length);
        const faces = document.createElement('span');
        faces.className = 'mark-faces';
        badge.append(total, faces);
        strip.append(markIcon(kind), badge);
        strip.setAttribute('aria-label', t('showMarks', { group: t(label), name: player.name, count: people.length }));
        strip.setAttribute('aria-expanded', 'false');
        strip.setAttribute('aria-controls', 'markPreview');
        for (const person of people.slice(0, 3)) {
            const face = document.createElement('span');
            face.className = 'mark-person';
            face.dataset.personId = person.id;
            const duplicate = state.players.some(other => other.id !== person.id && other.avatar === person.avatar);
            if (duplicate) face.textContent = Array.from(person.name)[0].toUpperCase();
            else face.append(playerAvatar(person.avatar));
            faces.append(face);
        }
        // Packed cards have room for two faces, wider cards for three.
        for (const shown of [3, 2]) {
            if (people.length <= shown) continue;
            const more = document.createElement('span');
            more.className = 'mark-more';
            if (shown === 2) more.classList.add('narrow');
            more.textContent = `+${people.length - shown}`;
            badge.append(more);
        }
        const show = () => {
            clearTimeout(hideTimer);
            activeMark = { id: player.id, kind, label };
            refreshMark();
        };
        strip.onpointerenter = event => { if (event.pointerType === 'mouse') show(); };
        strip.onpointerleave = event => {
            if (event.pointerType === 'mouse' && strip.getAttribute('aria-expanded') === 'true') delayHide();
        };
        strip.onfocus = () => { if (!restoringFocus) show(); };
        strip.onblur = event => {
            if (!restoringFocus && !preview.contains(event.relatedTarget) && strip.getAttribute('aria-expanded') === 'true') delayHide();
        };
        strip.onclick = show;
        return strip;
    }

    function hideMark() {
        clearTimeout(hideTimer);
        activeMark = null;
        playerList.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
        preview.hidePopover();
    }

    function delayHide() {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hideMark, 180);
    }

    function refreshMark() {
        const { id, kind, label } = activeMark;
        const target = playerList.querySelector(`[data-player-id="${id}"] [data-kind="${kind}"]:enabled`);
        if (!target || state.phase !== 'playing') return hideMark();
        const player = state.players.find(p => p.id === id);
        playerList.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
        target.setAttribute('aria-expanded', 'true');
        preview.className = kind;
        $('previewHeading').textContent = `${t(label)} · ${player.name}`;
        $('previewNames').replaceChildren(...markItems(playersForDetails(id, kind)));
        if (!preview.matches(':popover-open')) preview.showPopover();
        positionMark();
    }

    function positionMark() {
        if (!activeMark) return;
        const target = playerList.querySelector('.player-mark[aria-expanded="true"]');
        if (!target) return hideMark();
        const rect = target.getBoundingClientRect();
        const panel = $('onlinePanel').getBoundingClientRect();
        if (rect.bottom < panel.top || rect.top > panel.bottom) return hideMark();
        preview.style.maxWidth = `${innerWidth - 16}px`;
        preview.style.maxHeight = `${innerHeight - panel.top - 6}px`;
        let { width, height } = preview.getBoundingClientRect();
        let left = rect.left + (rect.width - width) / 2;
        let top = rect.bottom + 5;
        if (top + height > innerHeight - 6) {
            // On short screens keep all badges and this player's actions reachable.
            const controls = target.closest('li').querySelectorAll('.player-details, .round-card-action, .round-player-label, .player-identity > .player-avatar');
            const bounds = Array.from(controls, el => el.getBoundingClientRect());
            const before = Math.min(...bounds.map(r => r.left));
            const after = Math.max(...bounds.map(r => r.right));
            const right = innerWidth - after > before;
            preview.style.maxWidth = `${Math.max(before, innerWidth - after) - 12}px`;
            ({ width, height } = preview.getBoundingClientRect());
            left = right ? after + 5 : before - width - 5;
            top = rect.top + (rect.height - height) / 2;
        }
        preview.style.left = `${Math.max(6, Math.min(innerWidth - width - 6, left))}px`;
        preview.style.top = `${Math.max(panel.top, Math.min(innerHeight - height - 6, top))}px`;
    }
    preview.onpointerenter = () => clearTimeout(hideTimer);
    preview.onpointerleave = event => { if (event.pointerType === 'mouse') delayHide(); };
    preview.querySelector('button').onclick = hideMark;
    document.addEventListener('keydown', event => { if (activeMark && event.key === 'Escape') hideMark(); });
    document.addEventListener('pointerdown', event => {
        if (activeMark && !preview.contains(event.target) && !event.target.closest('.player-mark:enabled')) hideMark();
    }, true);
    $('onlinePanel').addEventListener('scroll', positionMark, { passive: true });
    window.addEventListener('resize', positionMark);

    function highlightPerson() {
        const id = playerList.querySelector('.mark-person:hover')?.dataset.personId;
        for (const card of playerList.children) {
            card.classList.toggle('person-highlight', card.dataset.playerId === id);
        }
    }
    playerList.addEventListener('pointerover', highlightPerson);
    playerList.addEventListener('pointerout', highlightPerson);

    function renderResults() {
        const dialog = $('resultsDialog');
        const results = state.results;
        $('showResults').classList.toggle('hidden', !results);
        if (!results) {
            dialog.close();
            $('results').replaceChildren();
            resultsKey = '';
            return;
        }
        $('guessResult').classList.toggle('hidden', !state.guess);
        $('guessResult').textContent = state.guess ? `${t('imposterGuess')} — ${state.guess.text}` : '';
        const winner = $('winner');
        const playersWon = state.winner === 'players';
        winner.classList.toggle('imposter-wins', !playersWon);
        winner.textContent = `${playersWon ? '🏆' : '🎭'} ${t(playersWon ? 'playersWin' : 'impostorWins')}`;
        $('results').replaceChildren(...results.map(player => {
            const item = document.createElement('li');
            if (player.role === 'imposter') item.classList.add('is-imposter');

            const name = document.createElement('strong');
            name.textContent = player.name;
            const identity = document.createElement('div');
            identity.className = 'player-identity';
            identity.append(playerAvatar(player.avatar), name);

            const card = document.createElement('span');
            card.className = 'result-word';
            card.textContent = player.role === 'imposter' ? t('imposter') : player.word;
            const votes = document.createElement('span');
            votes.className = 'result-votes';
            votes.textContent = `✓ ${player.votes}`;
            votes.setAttribute('aria-label', t('voteCount', { count: player.votes }));
            item.append(identity, card, votes);
            return item;
        }));
        const key = `${state.code}:${state.round}`;
        if (key !== resultsKey) {
            resultsKey = key;
            playerMarksDialog.close();
            if (!dialog.open) dialog.showModal();
        }
    }

    function refreshOwnCard() {
        const button = $('ownCard').firstElementChild;
        if (!button || !state.ownCard) return;
        const shown = button.getAttribute('aria-pressed') === 'true';
        button.setAttribute('aria-label', shown ? t('hideCard') : t('showCard'));
        button.textContent = shown
            ? (state.ownCard.role === 'imposter' ? t('youAreImposter') : state.ownCard.word)
            : t('myWord');
    }

    document.addEventListener('imposter-language-change', () => {
        setConnection(connectionMessage);
        refreshAvatarChoosers();
        if (!state) {
            error('');
            return;
        }
        if (socket?.readyState === WebSocket.OPEN) send('language', { language: preferredLanguage });
        // Translate local labels immediately. Card text updates when the server sends the same card in the new language.
        render();
    });

    $('backHome').onclick = () => {
        selectScreen('home');
        $('localMode').focus();
    };
    function openGuessForm() {
        $('guessError').textContent = '';
        // Keep a single list with the current pool, sort order and private marks.
        guessWordsToggle.after(wordsList);
        wordsList.setAttribute('aria-labelledby', guessWordsToggle.id);
        $('guessWordsCount').textContent = wordsList.childElementCount;
        guessWordsToggle.setAttribute('aria-expanded', String(matchMedia('(min-width: 40rem)').matches));
        guessDialog.showModal();
    }
    guessWordsToggle.onclick = () => {
        guessWordsToggle.setAttribute('aria-expanded', String(guessWordsToggle.getAttribute('aria-expanded') !== 'true'));
    };
    guessDialog.addEventListener('close', () => {
        if (guessDialog.open) return;
        wordsDrawer.append(wordsList);
        wordsList.setAttribute('aria-labelledby', 'imposterNotesHeading');
    });
    $('openGuess').onclick = $('resumeGuess').onclick = openGuessForm;
    $('guessForm').onsubmit = event => {
        event.preventDefault();
        send('guess', { round: state.round, answer: $('guessInput').value.trim() });
    };
    $('openGuessReview').onclick = () => guessReview.showModal();
    $('showRoundWords').onclick = () => notesPanel.showModal();
    notesPanel.onclick = event => {
        if (event.target === notesPanel) notesPanel.close();
    };
    function validateWordLimit() {
        const value = wordLimitInput.value.trim();
        const max = Number(wordLimitInput.dataset.max);
        const valid = value === '' || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= max);
        wordLimitInput.setAttribute('aria-invalid', String(!valid));
        $('wordLimitError').textContent = valid ? '' : t('wordLimitRange', { max });
        return valid;
    }
    wordLimitInput.oninput = validateWordLimit;
    wordLimitInput.onchange = () => {
        if (!validateWordLimit()) return;
        const value = wordLimitInput.value.trim();
        send('wordLimit', { count: value === '' ? null : Number(value) });
    };
    $('acceptGuess').onclick = () => send('judgeGuess', { round: state.round, correct: true });
    $('rejectGuess').onclick = () => send('judgeGuess', { round: state.round, correct: false });
    for (const [mode, button] of Object.entries(modeButtons)) {
        button.onclick = () => selectScreen(mode);
    }
    $('createEntry').addEventListener('submit', event => {
        event.preventDefault();
        send('create', { name: $('hostName').value.trim(), language: preferredLanguage, avatar: chosenAvatar });
    });
    $('roomCode').addEventListener('input', syncAvatarWatch);
    $('joinEntry').addEventListener('submit', event => {
        event.preventDefault();
        const code = roomCode();
        if (!/^[A-F0-9]{6}$/.test(code)) {
            error(t('invalidCode'));
            $('roomCode').focus();
            return;
        }
        if (takenAvatars.has(chosenAvatar)) {
            error(t('avatarTakenError'));
            return;
        }
        send('join', { name: $('guestName').value.trim(), code, language: preferredLanguage, avatar: chosenAvatar });
    });
    $('startRound').onclick = () => { if (validateWordLimit()) send('start'); };
    $('nextRound').onclick = () => {
        if (!validateWordLimit()) return;
        const ready = state.players.length >= 3 && state.players.every(player => player.online);
        send(ready ? 'start' : 'reset');
    };
    $('resetRound').onclick = () => send('reset');
    $('showResults').onclick = () => $('resultsDialog').showModal();
    $('resultsDialog').addEventListener('close', () => {
        if (!$('showResults').classList.contains('hidden') && state?.results) $('showResults').focus();
    });
    $('leaveRoom').onclick = () => leaveDialog.showModal();
    $('confirmLeave').onclick = () => {
        if (!leaveDialog.open) return;
        leaveDialog.close();
        send('leave');
    };
    $('copyInvite').onclick = async () => {
        const code = state?.code;
        if (!code) return;
        const url = new URL(location.href);
        url.search = '';
        url.searchParams.set('room', code);
        let message;
        try {
            await navigator.clipboard.writeText(url.href);
            message = t('copied');
        } catch {
            message = t('inviteLink', { url: url.href });
        }
        if (state?.code !== code) return;
        const feedback = $('copyFeedback');
        clearTimeout(copyTimer);
        feedback.textContent = message;
        copyTimer = setTimeout(() => { feedback.textContent = ''; }, 3000);
    };
    playerList.addEventListener('scroll', updatePlayerScrollbar, { passive: true });
    new ResizeObserver(updatePlayerScrollbar).observe(playerList);
    playerScrollbar.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        const thumb = playerScrollThumb.getBoundingClientRect();
        scrollGrabOffset = event.target === playerScrollThumb ? (event.clientY - thumb.top) / thumb.height : .5;
        playerScrollbar.setPointerCapture(event.pointerId);
        movePlayerScrollbar(event);
    });
    playerScrollbar.addEventListener('pointermove', event => {
        if (playerScrollbar.hasPointerCapture(event.pointerId)) movePlayerScrollbar(event);
    });
    selectScreen(invite || session ? 'join' : 'home');
})();
