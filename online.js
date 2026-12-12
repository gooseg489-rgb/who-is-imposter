(() => {
    const $ = id => document.getElementById(id);
    const playerList = $('roomPlayers');
    const playerScrollbar = $('playerScrollbar');
    const playerScrollThumb = playerScrollbar.firstElementChild;
    const playerMarksDialog = $('playerMarksDialog');
    let inspectedMarks;
    let scrollGrabOffset = 0;
    let socket, state, session = null, retryTimer, screen = 'home', cardKey = '', resultsKey = '', selectedPlayer = null;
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
    const error = message => { $('onlineError').textContent = message; };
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
        clearTimeout(copyTimer);
        $('copyFeedback').textContent = '';
        saveSession(null); state = null; cardKey = ''; resultsKey = ''; selectedPlayer = null;
        watchedCode = null;
        takenAvatars = new Set();
        refreshAvatarChoosers();
        $('roomPanel').classList.add('hidden');
        document.body.dataset.screen = screen;
        delete document.body.dataset.roundPhase;
        $('backHome').classList.remove('hidden');
        $('ownCard').replaceChildren();
        $('resultsDialog').close();
        playerMarksDialog.close();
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
            setConnection('disconnected');
            watchedCode = null;
            takenAvatars = new Set();
            refreshAvatarChoosers();
            $('ownCard').replaceChildren(); cardKey = '';
            onlineCategory.disabled = true;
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
        if (!playing || !state.players.some(player => player.id === selectedPlayer)) selectedPlayer = null;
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
        document.querySelector('label[for="onlineCategory"]').textContent = t(inLobby ? 'roundTheme' : 'nextRoundTheme');
        const activeTheme = categories.find(category => category.id === state.roundCategory);
        $('activeTheme').classList.toggle('hidden', !activeTheme);
        $('activeTheme').textContent = activeTheme ? t('currentTheme', { theme: themeName(activeTheme, interfaceLanguage) }) : '';
        renderPlayers(playing);
        if (playerMarksDialog.open) refreshPlayerMarks();
        updateBallot(playing, connected);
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
        ['Призрак', 'Ghost'], ['Череп', 'Skull'], ['Моаи', 'Moai'], ['Дракон', 'Dragon']
    ];

    function avatarName(emoji) {
        return avatarNames[avatars.indexOf(emoji)]?.[interfaceLanguage === 'en' ? 1 : 0] ?? t('avatar');
    }

    function setAvatarArt(element, emoji) {
        const index = avatars.indexOf(emoji);
        const tile = Math.max(index, 0);
        element.dataset.avatarIndex = String(tile);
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

    function playersWhoMarked(id, kind) {
        if (state.phase === 'revealed') {
            return state.results.find(player => player.id === id)?.voters ?? [];
        }
        return state.players.filter(player => kind === 'vote-mark' ? player.voteId === id : player.suspectIds.includes(id));
    }

    function refreshPlayerMarks() {
        const { id, kind, label } = inspectedMarks;
        const marked = state?.phase !== 'lobby' && state?.players.find(player => player.id === id);
        if (!marked) return playerMarksDialog.close();
        const players = playersWhoMarked(id, kind);
        if (!players.length) return playerMarksDialog.close();
        $('playerMarksHeading').textContent = `${t(label)} · ${marked.name}`;
        $('playerMarkNames').replaceChildren(...players.map(player => {
            const item = document.createElement('li');
            item.append(playerAvatar(player.avatar), player.name);
            return item;
        }));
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

    function appendMarks(container, id, kind, label) {
        const players = playersWhoMarked(id, kind);
        if (!players.length) return;
        const badge = document.createElement('button');
        badge.className = `player-mark ${kind}`;
        bindMarkDetails(badge, id, kind, label, players);
        const count = document.createElement('strong');
        count.textContent = players.length;
        badge.append(`${t(label)} `, count);
        container.append(badge);
    }

    function updateBallot(playing, connected) {
        $('ballotActions').classList.toggle('hidden', !playing);
        const self = state.players.find(player => player.id === state.selfId);
        const suspect = $('suspectSelected');
        const vote = $('voteSelected');
        suspect.disabled = !connected || !selectedPlayer;
        suspect.setAttribute('aria-pressed', String(self.suspectIds.includes(selectedPlayer)));
        vote.disabled = !connected || !selectedPlayer || Boolean(self.voteId);
        vote.querySelector('[data-i18n="castVote"]').textContent = t(self.voteId ? 'voted' : 'castVote');
    }

    function selectCandidate(id) {
        selectedPlayer = selectedPlayer === id ? null : id;
        for (const row of $('roomPlayers').children) {
            row.classList.toggle('is-selected', row.dataset.playerId === selectedPlayer);
            row.querySelector('.candidate')?.setAttribute('aria-pressed', String(row.dataset.playerId === selectedPlayer));
        }
        updateBallot(true, socket?.readyState === WebSocket.OPEN);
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

    function renderPlayers(playing) {
        const list = playerList;
        const inLobby = state.phase === 'lobby';
        const revealed = state.phase === 'revealed';
        const scrollTop = playing ? 0 : list.scrollTop;
        const count = state.players.length;
        list.style.setProperty('--player-columns', String(count <= 3 ? count : Math.ceil(count / 2)));
        const focus = document.activeElement;
        const rowId = list.contains(focus) ? focus.closest('li')?.dataset.playerId : null;
        const self = state.players.find(player => player.id === state.selfId);
        list.replaceChildren(...state.players.map(player => {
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
                const voters = playersWhoMarked(player.id, 'vote-mark');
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
            if (playing && player.id !== self.id) {
                const candidate = document.createElement('button');
                candidate.type = 'button';
                candidate.className = 'candidate';
                candidate.setAttribute('aria-label', t('selectPlayer', { name: player.name }));
                candidate.setAttribute('aria-pressed', String(player.id === selectedPlayer));
                candidate.append(identity);
                li.onclick = () => selectCandidate(player.id);
                li.append(candidate);
            } else {
                li.append(identity);
            }
            li.classList.toggle('is-selected', player.id === selectedPlayer);
            li.classList.toggle('my-suspicion', self.suspectIds.includes(player.id));
            li.classList.toggle('my-vote', self.voteId === player.id);
            const marks = document.createElement('div');
            marks.className = 'player-marks';
            appendMarks(marks, player.id, 'suspect-mark', 'suspicionMarks');
            appendMarks(marks, player.id, 'vote-mark', 'voteMarks');
            if (marks.children.length) li.append(marks);
            if (state.players.some(voter => voter.voteId === player.id)) li.classList.add('has-votes');
            else if (marks.children.length) li.classList.add('has-suspicions');
            return li;
        }));

        if (!playing) list.scrollTop = scrollTop;
        updatePlayerScrollbar();
        if (rowId) {
            const row = Array.from(list.children).find(el => el.dataset.playerId === rowId);
            const button = row?.querySelector('.candidate');
            (button || row)?.focus({ preventScroll: true });
        }
    }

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
    $('suspectSelected').onclick = () => {
        if (selectedPlayer) send('suspect', { targetId: selectedPlayer, round: state.round });
    };
    $('voteSelected').onclick = () => {
        if (!selectedPlayer) return;
        $('voteSelected').disabled = true;
        send('vote', { targetId: selectedPlayer, round: state.round });
    };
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
    $('startRound').onclick = () => send('start');
    $('nextRound').onclick = () => {
        const ready = state.players.length >= 3 && state.players.every(player => player.online);
        send(ready ? 'start' : 'reset');
    };
    $('resetRound').onclick = () => send('reset');
    $('showResults').onclick = () => $('resultsDialog').showModal();
    $('resultsDialog').addEventListener('close', () => {
        if (!$('showResults').classList.contains('hidden') && state?.results) $('showResults').focus();
    });
    $('leaveRoom').onclick = () => send('leave');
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
