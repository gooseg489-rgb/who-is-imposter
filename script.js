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

const localCategory = createPicker('localCategory', themeOptions(preferredLanguage), categories[0].id);
const playerCountInput = createPicker('playerCount', Array.from({ length: 6 }, (_, i) => ({
    value: String(i + 3), label: String(i + 3)
})), '3', updateNameInputs);

const startGameBtn = document.getElementById('startGame');
const resetGameBtn = document.getElementById('resetGame');
const setupDiv = document.getElementById('setup');
const nameInputsDiv = document.getElementById('nameInputs');
const gameBoardDiv = document.getElementById('gameBoard');
const cardsContainer = document.getElementById('cardsContainer');
let localRound = null;
function updateNameInputs() {
    const count = Math.min(8, Math.max(0, Number(playerCountInput.value) || 0));
    const previous = Array.from(nameInputsDiv.children).map(input => input.value);
    nameInputsDiv.innerHTML = '';
    for (let i = 1; i <= count; i++) {
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 24;
        input.id = `local-player-${i}`;
        input.name = `player-${i}`;
        input.value = previous[i - 1] || '';
        input.setAttribute('aria-label', t('playerNumber', { number: i }));
        input.placeholder = t('playerNumber', { number: i });
        input.className = 'player-name-input';
        nameInputsDiv.appendChild(input);
    }
}

updateNameInputs();

setupDiv.addEventListener('submit', event => {
    event.preventDefault();
    const count = Number(playerCountInput.value);
    if (!Number.isInteger(count) || count < 3 || count > 8) {
        alert(t('playerCountError'));
        return;
    }

    const nameInputs = nameInputsDiv.querySelectorAll('input');
    const playerNames = Array.from(nameInputs).map(input => input.value.trim());

    startNewGame(count, playerNames);
});

resetGameBtn.addEventListener('click', () => {
    setupDiv.classList.remove('hidden');
    gameBoardDiv.classList.add('hidden');
    cardsContainer.replaceChildren();
    localRound = null;
    startGameBtn.focus();
});

function startNewGame(count, playerNames) {
    const theme = categories.find(category => category.id === localCategory.value);
    const card = theme.cards[Math.floor(Math.random() * theme.cards.length)];
    const imposterIndex = Math.floor(Math.random() * count);
    const players = playerNames.map((name, i) => ({
        name,
        number: i + 1,
        imposter: i === imposterIndex,
        open: false
    }));

    shuffle(players);
    localRound = { theme, card, players };
    renderLocalRound();
    setupDiv.classList.add('hidden');
    gameBoardDiv.classList.remove('hidden');
    document.getElementById('localRoundHeading').focus();
}

function renderLocalRound() {
    const { theme, card, players } = localRound;
    const label = `${themeName(theme, interfaceLanguage)} (${theme.cards.length})`;
    document.getElementById('localRoundTheme').textContent = t('roundThemeSummary', { theme: label });
    cardsContainer.replaceChildren(...players.map(player => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'card-wrapper';

        const face = document.createElement('span');
        face.className = 'card-face';
        face.setAttribute('aria-hidden', 'true');

        const name = document.createElement('span');
        name.className = 'card-player';
        name.textContent = player.name || t('playerNumber', { number: player.number });
        button.append(face, name);

        function updateCard() {
            const word = player.imposter ? t('imposter') : cardText(card, interfaceLanguage);
            const accessibleName = t('playerCard', { name: name.textContent });
            button.setAttribute('aria-pressed', String(player.open));
            button.setAttribute('aria-label', player.open ? `${accessibleName}: ${word}` : accessibleName);
            face.textContent = player.open ? word : '?';
            face.classList.toggle('imposter-text', player.open && player.imposter);
        }

        button.addEventListener('click', () => {
            player.open = !player.open;
            updateCard();
        });
        updateCard();
        return button;
    }));
}

document.addEventListener('imposter-language-change', () => {
    localCategory.setOptions(themeOptions(interfaceLanguage));
    updateNameInputs();
    if (localRound) renderLocalRound();
});

function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
}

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
