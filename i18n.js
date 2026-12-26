const messages = {
    title: ['Кто импостер?', 'Who’s the Impostor?'],
    titleFirst: ['Кто', 'Who’s the'],
    titleSecond: ['импостер', 'impostor'],
    darkTheme: ['Тёмная тема', 'Dark mode'],
    tagline: ['У всех одно слово. Почти.', 'Everyone gets the same word. Almost.'],
    gameMode: ['Режим игры', 'Game mode'],
    back: ['Назад', 'Back'],
    castVote: ['Проголосовать', 'Cast vote'],
    myWord: ['Моё слово', 'My word'],
    selectPlayer: ['Выбрать: {name}', 'Select {name}'],
    voteHeading: ['Кто импостер?', 'Who’s the Impostor?'],
    suspectPlayer: ['Подозревать {name}', 'Suspect {name}'],
    votePlayer: ['Голосовать за {name}', 'Vote for {name}'],
    bondPlayer: ['Предложить бонд игроку {name}', 'Offer a bond to {name}'],
    removeBond: ['Снять бонд с {name}', 'Remove bond with {name}'],
    bondPending: ['Ждём ответа от игрока {name}', 'Waiting for a response from {name}'],
    bondHeading: ['Предложение бонда', 'Bond offer'],
    bondMessage: ['{name} предлагает забондиться.', '{name} wants to bond with you.'],
    bonds: ['Бонды', 'Bonds'],
    showMarks: ['{group} · {name}. Показать всех ({count})', '{group} · {name}. Show all ({count})'],
    rejectBond: ['Отказаться', 'Decline'],
    acceptBond: ['Согласиться', 'Accept'],
    guessWord: ['Угадать слово', 'Guess the word'],
    wordLimit: ['Количество слов', 'Number of words'],
    allThemeWords: ['Все слова ({count})', 'All words ({count})'],
    wordLimitRange: ['Введи число от 1 до {max}', 'Enter a number from 1 to {max}'],
    imposterWords: ['Слова темы', 'Theme words'],
    wordFits: ['Подходит — {word}', 'Fits — {word}'],
    wordDoesNotFit: ['Не подходит — {word}', 'Doesn’t fit — {word}'],
    yourGuess: ['Твой ответ', 'Your guess'],
    submitGuess: ['Отправить ответ', 'Submit guess'],
    imposterGuess: ['Ответ импостера', 'Impostor’s guess'],
    waitingForGuess: ['Импостер даёт ответ…', 'The impostor is guessing…'],
    yourGuessTurn: ['Твой ход', 'Your turn'],
    giveGuess: ['Дать ответ', 'Make a guess'],
    requiredGuessHint: ['Большинство сделало выбор. Время на ответ не ограничено.', 'The majority has voted. Take as much time as you need.'],
    guessReference: ['Слово раунда — {word}', 'Round word — {word}'],
    guessProgress: ['Решения мирных {ready}/{total}', 'Civilian decisions {ready}/{total}'],
    majorityLabel: ['Решение большинства через', 'Majority decision in'],
    majoritySeconds: ['{seconds} с', '{seconds} s'],
    acceptGuess: ['Засчитать', 'Accept'],
    rejectGuess: ['Не засчитать', 'Reject'],
    localMode: ['Локально', 'Local play'],
    localRegion: ['Игра на одном устройстве', 'Play on one device'],
    onlineRegion: ['Игра по сети', 'Play online'],
    newGame: ['Новая игра', 'New game'],
    nextRoundTheme: ['Тема следующего раунда', 'Next round theme'],
    currentTheme: ['Текущая тема: {theme}', 'Current theme: {theme}'],
    roundTheme: ['Тема раунда', 'Round theme'],
    language: ['Язык', 'Language'],
    players: ['Игроки', 'Players'],
    names: ['Имена', 'Names'],
    optional: ['· необязательно', '· optional'],
    deal: ['Раздать карточки', 'Deal the cards'],
    playerCards: ['Карточки игроков', 'Player cards'],
    localTip: ['Открой свою карточку, затем передай устройство.', 'Check your card, then pass the device.'],
    localSettings: ['Настройки', 'Settings'],
    localPassCard: ['Скрыть и передать', 'Hide and pass'],
    localDiscussion: ['Обсуждение', 'Discussion'],
    localDiscussionTip: ['По очереди дай подсказку к слову. Не называй само слово.', 'Take turns giving a clue without saying the word.'],
    localStartVoting: ['К голосованию', 'Start voting'],
    localVoting: ['Голосование', 'Voting'],
    localPassTo: ['Передай устройство игроку', 'Pass the device to'],
    localPickVote: ['Выбрать игрока', 'Choose a player'],
    localVoteFor: ['Голосует {name}', '{name} is voting'],
    localCivilian: ['Мирный', 'Civilian'],
    localSecret: ['Твоё слово', 'Your word'],
    localRoundWord: ['Слово раунда', 'Round word'],
    localRoundNumber: ['Раунд {number}', 'Round {number}'],
    createRoom: ['Создать комнату', 'Create room'],
    joinRoom: ['Присоединиться', 'Join room'],
    shareTip: ['Пригласи друзей по ссылке.', 'Invite friends with a link.'],
    yourName: ['Твоё имя', 'Your name'],
    namePlaceholder: ['Как тебя зовут?', 'What should we call you?'],
    inviteHint: ['Код уже заполнен. Введи имя, чтобы войти.', 'The room code is filled in. Enter your name to join.'],
    roomCode: ['Код комнаты', 'Room code'],
    codePlaceholder: ['Например, A12BCD', 'For example, A12BCD'],
    enterRoom: ['Войти в комнату', 'Join the room'],
    room: ['Комната', 'Room'],
    copyInvite: ['Скопировать ссылку', 'Copy invite link'],
    copied: ['Ссылка скопирована', 'Invite link copied'],
    inviteLink: ['Приглашение: {url}', 'Invite link: {url}'],
    suspect: ['Подозреваю', 'Suspect'],
    suspicionMarks: ['Подозрения', 'Suspicions'],
    voteMarks: ['Голоса', 'Votes'],
    vote: ['Голосую', 'Vote'],
    voted: ['Голос отдан', 'Voted'],
    suspectFor: ['Подозрение: {name}', 'Suspect: {name}'],
    suspectedBy: ['Подозревает: {name}', 'Suspected by {name}'],
    votedBy: ['Проголосовал: {name}', 'Voted for by {name}'],
    voteFor: ['Голос: {name}', 'Vote: {name}'],
    voteProgress: ['Ход голосования', 'Voting progress'],
    resultsHeading: ['Итоги раунда', 'Round results'],
    voteCount: ['Голоса: {count}', 'Votes: {count}'],
    close: ['Закрыть', 'Close'],
    hideCard: ['Спрятать карточку', 'Hide my card'],
    startRound: ['Начать игру', 'Start game'],
    nextRound: ['Следующий раунд', 'Next round'],
    backToLobby: ['Вернуть всех в лобби', 'Return everyone to lobby'],
    leaveRoom: ['Выйти из комнаты', 'Leave room'],
    leaveQuestion: ['Вы уверены, что хотите выйти из комнаты?', 'Are you sure you want to leave the room?'],
    leaveNo: ['Нет', 'No'],
    leaveYes: ['Да', 'Yes'],
    rules: ['Как играть?', 'How to play?'],
    ruleOne: ['Посмотри карточку. Импостер не знает слово.', 'Check your card. The impostor doesn’t know the word.'],
    ruleTwo: ['Дай подсказку, не называя слово.', 'Give a clue without saying the word.'],
    ruleThree: ['У каждого один голос. В сетевой игре ещё можно отмечать подозреваемых.', 'Everyone gets one vote. Online, you can also mark anyone you suspect.'],
    ruleWin: ['Если голосование завершилось без ответа импостера, мирные побеждают, когда он один набрал больше всех голосов. При ничьей или неверном выборе побеждает импостер.', 'If voting ends without a guess, the civilians win if the impostor alone gets the most votes. A tie or a wrong choice means the impostor wins.'],
    ruleGuess: ['В сетевой игре импостер сразу побеждает, если за мирного проголосовали больше половины игроков. Если больше половины игроков выбрали импостера, он должен угадать слово. Время на ответ не ограничено.', 'Online, if more than half the players vote for a civilian, the impostor wins immediately. If more than half vote for the impostor, the impostor must guess the word. There is no time limit.'],
    ruleGuessWinner: ['До конца голосования импостер может сам сделать одну попытку. Если больше половины мирных засчитают ответ, побеждает импостер. Иначе побеждают мирные.', 'The impostor can also volunteer a single guess before voting ends. If more than half the civilians accept the guess, the impostor wins. Otherwise, the civilians win.'],
    ruleMajority: ['Когда больше половины мирных засчитали или отклонили ответ, у остальных есть ещё 10 секунд. Если проголосовали все, итог появится сразу.', 'Once most civilians agree to accept or reject the guess, the rest have 10 seconds. The round ends immediately when everyone has responded.'],
    playersWin: ['Мирные победили', 'The civilians win'],
    impostorWins: ['Импостер победил', 'The impostor wins'],
    chooseAvatar: ['Все аватары', 'All avatars'],
    avatar: ['Аватар', 'Avatar'],
    avatarTaken: ['Занят', 'Taken'],
    avatarTakenError: ['Этот аватар уже занят. Выбери другой или случайный.', 'This avatar is taken. Pick another or choose random.'],
    randomAvatar: ['Случайный свободный аватар', 'Random available avatar'],
    playerNumber: ['Игрок {number}', 'Player {number}'],
    playerCard: ['Карточка игрока {name}', '{name}’s card'],
    roundThemeSummary: ['Тема: {theme}', 'Theme: {theme}'],
    imposter: ['Импостер', 'Impostor'],
    youAreImposter: ['Ты — импостер', 'You’re the impostor'],
    showCard: ['Показать свою карточку', 'Show my card'],
    playerCountError: ['Количество игроков должно быть от 3 до 8.', 'Choose between 3 and 8 players.'],
    connecting: ['Подключение…', 'Connecting…'],
    connected: ['Соединение установлено', 'Connected'],
    disconnected: ['Связь потеряна. Переподключаемся…', 'Connection lost. Reconnecting…'],
    serverUnavailable: ['Сервер недоступен. Повторяем подключение…', 'Server unavailable. Retrying…'],
    connectionRequired: ['Нет соединения с сервером. Дождитесь подключения.', 'Wait for the server connection before trying again.'],
    serverRequired: ['Для сетевой игры откройте сайт сервера.', 'Open the hosted game to play online.'],
    sessionExpired: ['Комната больше недоступна. Создай новую или войди по коду.', 'This room is no longer available. Create a new one or join with a code.'],
    invalidCode: ['Код комнаты состоит из шести символов: цифр и букв A–F.', 'Room codes have six characters: digits and letters A–F.'],
    self: ['ты', 'you'],
    host: ['хост', 'host'],
    reconnecting: ['переподключается', 'reconnecting'],
    playerPing: ['{ms} мс', '{ms} ms'],
    playerPingPending: ['Измеряем пинг', 'Measuring ping'],
    playerReconnecting: ['Переподключается', 'Reconnecting'],
    lobbyStatus: ['{count}/8', '{count}/8'],
    playingStatus: ['Голоса {ready}/{count}', 'Votes {ready}/{count}'],
    revealedStatus: ['Раунд {round} завершён', 'Round {round} complete'],
    unexpectedError: ['Не удалось выполнить действие. Попробуй ещё раз.', 'Something went wrong. Try again.']
};

const serverMessages = new Map([
    ['Игрок вышел. Раунд отменён, хост может начать новый.', 'A player left. The round was cancelled and the host can start a new one.'],
    ['Некорректное сообщение.', 'Invalid message.'],
    ['Некорректный JSON.', 'Invalid message.'],
    ['Вы уже в комнате.', 'You’re already in a room.'],
    ['Эта сессия уже открыта в другой вкладке.', 'This session is already open in another tab.'],
    ['Сначала выйдите из комнаты.', 'Leave your current room first.'],
    ['Введите имя длиной от 1 до 24 символов.', 'Enter a name between 1 and 24 characters.'],
    ['Сервер заполнен. Попробуйте позже.', 'The server is full. Try again later.'],
    ['Комната не найдена.', 'Room not found.'],
    ['Раунд уже идёт. Дождитесь лобби.', 'A round is already in progress. Wait for the lobby.'],
    ['В комнате уже 8 игроков.', 'The room already has eight players.'],
    ['Сначала войдите в комнату.', 'Join a room first.'],
    ['Это действие доступно только хосту.', 'Only the host can do that.'],
    ['Неизвестная тема.', 'Unknown theme.'],
    ['Неизвестный язык слов.', 'Unknown language.'],
    ['Раунд уже начат.', 'The round has already started.'],
    ['Нужны от 3 до 8 подключённых игроков.', 'You need 3 to 8 connected players.'],
    ['Этот раунд уже завершён.', 'This round has already ended.'],
    ['Неизвестное действие.', 'Unknown action.'],
    ['Выбери другого игрока.', 'Choose another player.'],
    ['Голос уже зафиксирован.', 'Your vote is already locked.'],
    ['Сейчас бонд недоступен.', 'A bond is unavailable right now.'],
    ['Предложение бонда недоступно.', 'This bond offer is unavailable.'],
    ['Ответ может дать только импостер.', 'Only the impostor can guess the word.'],
    ['Ответ уже отправлен.', 'A guess has already been submitted.'],
    ['Количество слов должно быть в пределах выбранной темы.', 'The word count must fit the selected theme.'],
    ['Введи ответ длиной от 1 до 80 символов.', 'Enter a guess between 1 and 80 characters.'],
    ['Ответ могут оценивать только мирные.', 'Only civilians can judge the guess.'],
    ['Решение уже зафиксировано.', 'Your decision is already locked.'],
    ['Сначала оцените ответ импостера.', 'Judge the impostor’s guess first.'],
    ['Дождитесь ответа импостера.', 'Wait for the impostor’s guess.'],
    ['Этот аватар уже занят.', 'This avatar is taken. Pick another or choose random.']
]);

let preferredLanguage = 'ru';
let interfaceLanguage = 'ru';
try {
    if (localStorage.getItem('imposter-language') === 'en') preferredLanguage = 'en';
} catch {}

function t(key, variables = {}) {
    return messages[key][interfaceLanguage === 'en' ? 1 : 0]
        .replace(/\{(\w+)\}/g, (_, name) => variables[name]);
}

function translateServerMessage(message) {
    if (!message) return '';
    if (!serverMessages.has(message)) return t('unexpectedError');
    return interfaceLanguage === 'en' ? serverMessages.get(message) : message;
}

function setInterfaceLanguage(language) {
    interfaceLanguage = language === 'en' ? 'en' : 'ru';
    document.documentElement.lang = interfaceLanguage;
    document.querySelectorAll('#siteLanguage button').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.language === interfaceLanguage));
    });
    document.querySelectorAll('[data-i18n]').forEach(element => {
        element.textContent = t(element.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-label]').forEach(element => {
        element.setAttribute('aria-label', t(element.dataset.i18nLabel));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
        element.setAttribute('placeholder', t(element.dataset.i18nPlaceholder));
    });
}

function setPreferredLanguage(language) {
    preferredLanguage = language;
    try { localStorage.setItem('imposter-language', language); } catch {}
    setInterfaceLanguage(language);
    document.dispatchEvent(new Event('imposter-language-change'));
}

setInterfaceLanguage(preferredLanguage);
document.getElementById('siteLanguage').addEventListener('click', event => {
    const button = event.target.closest('button[data-language]');
    if (button && button.dataset.language !== preferredLanguage) {
        setPreferredLanguage(button.dataset.language);
    }
});
