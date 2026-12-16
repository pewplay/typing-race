/* Typing Race by PewPlay — sunny terracotta track on cream story paper:
   mode panel top-left, big WPM scoreboard top-centre with progress bar,
   red fullscreen + pause/sound top-right (fullscreen also in the menu),
   mini ping bottom-left online only. No touch buttons: tap the text
   to open the phone keyboard and type.
   Original code, texts, art and sounds.
   Every correct letter moves your runner; finish the text first.
   vs Computer (bot + ghost of your best run), 2 players on one keyboard
   (same text in turn), Online live race with the common PewPlay lobby.
   Online is real time: pewplay-net.js carries progress, the rival runner
   is extrapolated by velocity x message age (capped), your own runner
   moves in the same frame as the keystroke, and the host arbitrates the
   finish from both elapsed times. */
(function () {
  'use strict';

  /* ---------- original passages (written for PewPlay) ---------- */
  var PASSAGES = [
    [ /* Short */
      "The lighthouse keeper woke before dawn and wound the great lamp. Below the rocks, the little ferry blinked twice, glad to see the light still turning over the quiet water.",
      "Marta baked twelve plum tarts for the village fair, then hid one behind the flour tin. By noon the judges had eaten eleven, and the twelfth was the best secret in town.",
      "When the rain stopped, the cat shook its paws and marched to the garden gate. It had waited all morning for one dry minute, and it was not going to waste it."
    ],
    [ /* Classic */
      "Old Tomas kept a notebook of every train that passed the valley, writing the hour, the weather, and how many windows were lit. One spring evening a small green train rolled by with no windows at all, only a driver waving a yellow flag. Tomas wrote it down twice, underlined it, and smiled for a week.",
      "The robot baker measured flour by the gram and sugar by the sigh, because the recipe card had faded years ago. Every morning the village queued for warm rolls, and every morning the robot asked the same question: a little more cinnamon today? The answer, happily, was always yes.",
      "Nina found a brass key under the third step of the library stairs. It opened nothing she could find, so she carried it for luck through her exams, her first job, and one very long train ride. Years later, visiting the old library, she slipped it back under the step for the next lucky stranger."
    ],
    [ /* Marathon */
      "The night market opened when the harbor bell rang nine times. Lanterns rose over the stalls like slow orange moons, and the air filled with ginger, grilled corn, and the sweet smoke of caramel. Rosa sold maps she drew herself, each one showing a shortcut that only worked on Tuesdays. A sailor bought the map to the quiet beach, a grandmother bought the map to her own childhood street, and a small boy traded three marbles for a map that led, he was quite sure, to the exact spot where the moon kept its spare light. Rosa marked the place with a silver star and told him to walk softly, because even the moon is shy. He promised he would, and bought a second map just in case the first one got wet.",
      "Professor Lark studied clouds the way other people study faces. She could tell a shy cloud from a boastful one, and she kept a shelf of jars labeled with the weather of famous days: the storm that saved the orchard, the fog that hid the parade, the first snow that ever fell on the school roof. When the town council asked her to predict the festival weather, she climbed the water tower at dawn, watched the sky for an hour, and came down grinning. Bring umbrellas, she said, and also bring dancing shoes, because the rain will arrive exactly when the music does, and everyone will pretend they planned it. She was right, as usual, and the festival is still called the Lark Dance.",
      "The little submarine carried mail between the islands, because the ferry was slow and the gulls were unreliable. Captain Ivo loaded letters, birthday cakes, and one very patient goat, then sank beneath the waves with a cheerful toot of the horn. Through the round window the passengers watched gardens of kelp sway like green curtains, and schools of silver fish turn all at once, as if someone had whispered a secret. At every island the hatch popped open to cheers, the mail changed hands, and the goat inspected the harbor with great seriousness. By sunset the submarine came home with empty sacks, full stories, and just enough battery left to blink its lights at the lighthouse, twice, the way friends do."
    ]
  ];
  var LEN_NAMES = ['Short', 'Classic', 'Marathon'];
  var LEN_MULT = [1, 1, 1.5];
  var BOT_WPM = [24, 43, 65]; /* nominal; space pauses + stalls bring it to ~20/36/55 effective */
  var BOT_STALL = [0.030, 0.015, 0.006];
  var LEVEL_NAMES = ['Easy', 'Normal', 'Hard'];

  /* ---------- storage ---------- */
  var store = {};
  try { store = JSON.parse(localStorage.getItem('typing-race:') || '{}') || {}; } catch (e) { store = {}; }
  function save() { try { localStorage.setItem('typing-race:', JSON.stringify(store)); } catch (e) {} }
  var level = store.level == null ? 1 : store.level | 0;
  var lenIdx = store.len == null ? 1 : store.len | 0;
  var muted = !!store.muted;
  if (level < 0 || level > 2) level = 1;
  if (lenIdx < 0 || lenIdx > 2) lenIdx = 1;

  /* ---------- dom ---------- */
  function $(id) { return document.getElementById(id); }
  var hud = $('hud-mode'), scoreEl = $('scoreboard'), stage = $('stage'), startScr = $('start'), overlay = $('overlay');
  var hudMode = $('hud-mode-name'), hudSub = $('hud-mode-sub'), hudWpm = $('hud-wpm'), hudAcc = $('hud-acc'), hudStreak = $('hud-streak'), hudBar = $('hud-bar'), pingEl = $('ping');
  var btnPause = $('btn-pause'), btnFs = $('btn-fullscreen');
  var textEl = $('text'), typebox = $('typebox'), resultEl = $('result'), hintEl = $('hint');
  var runnerYou = $('runner-you'), runnerRival = $('runner-rival'), ghostEl = $('ghost');
  var nameYou = $('name-you'), nameRival = $('name-rival'), countdownEl = $('countdown');
  var ovTitle = $('ov-title'), ovName = $('ov-name'), ovText = $('ov-text');
  var ovPrimary = $('ov-primary'), ovSecondary = $('ov-secondary');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- sound (WebAudio, from code) ---------- */
  var AC = null;
  function beep(freq, dur, type, vol, when) {
    if (muted) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + (when || 0);
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.05, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(AC.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  function sndKey(streak) { beep(520 + Math.min(streak, 40) * 9, 0.05, 'triangle', 0.028); }
  function sndErr() { beep(150, 0.13, 'sawtooth', 0.045); }
  function sndStar() { [880, 1174, 1568].forEach(function (f, i) { beep(f, 0.14, 'sine', 0.05, i * 0.07); }); }
  function sndCount(go) { beep(go ? 990 : 440, go ? 0.3 : 0.12, 'sine', 0.06); }
  function sndEnd(win) {
    (win ? [659, 880, 1174] : [392, 330, 262]).forEach(function (f, i) { beep(f, 0.22, 'triangle', 0.055, i * 0.13); });
  }

  /* ---------- race state ---------- */
  var R = null;          /* current race */
  var room = null, net = null;
  var overlayAction = null;   /* what the primary button does */

  function passageId(l, i) { return l + '-' + i; }
  function pickPassage(l, avoid) {
    var n = PASSAGES[l].length, i = Math.floor(Math.random() * n);
    if (n > 1 && i === avoid) i = (i + 1) % n;
    return i;
  }
  function fmtTime(ms) {
    if (ms == null || !isFinite(ms)) return '–';
    var s = ms / 1000;
    return s >= 60 ? Math.floor(s / 60) + ':' + ('0' + Math.floor(s % 60)).slice(-2) + '.' + Math.floor((s % 1) * 10)
                   : s.toFixed(1) + 's';
  }
  function elapsed() {
    if (!R) return 0;
    if (R.phase === 'run') return performance.now() - R.startAt - R.pausedTotal;
    return R.frozen || 0;
  }
  function wpmOf(chars, ms) { return ms > 1000 && chars >= 5 ? (chars / 5) / (ms / 60000) : 0; }
  function accOf(r) { return r.keys ? (r.keys - r.errors) / r.keys : 1; }

  function buildText() {
    textEl.innerHTML = '';
    R.spans = [];
    for (var i = 0; i < R.text.length; i++) {
      var s = document.createElement('span');
      s.className = 'ch';
      s.textContent = R.text[i];
      textEl.appendChild(s);
      R.spans.push(s);
    }
    markCurrent();
  }
  function markCurrent() {
    for (var i = 0; i < R.spans.length; i++) {
      R.spans[i].className = 'ch' + (i < R.pos ? ' done' : i === R.pos ? ' cur' : '');
    }
    var cur = R.spans[R.pos];
    if (cur && textEl.scrollHeight > textEl.clientHeight) {
      textEl.scrollTop = Math.max(0, cur.offsetTop - textEl.clientHeight / 2);
    }
  }
  function laneX(chars) {
    var lane = runnerYou.parentElement;
    var w = lane.clientWidth - 68; /* 34px margins each side */
    return 34 + w * Math.max(0, Math.min(1, chars / R.text.length));
  }
  function drawRunners() {
    if (!R) return;
    runnerYou.style.left = laneX(R.pos) + 'px';
    runnerRival.style.left = laneX(R.rivalShown) + 'px';
    if (R.ghostSamples) ghostEl.style.left = laneX(R.ghostShown) + 'px';
  }
  function updateHud() {
    if (!R) return;
    var ms = elapsed();
    hudWpm.textContent = Math.round(wpmOf(R.pos, ms));
    hudAcc.textContent = Math.round(accOf(R) * 100) + '% accuracy · ' + Math.round(R.pos / R.text.length * 100) + '% of text';
    hudBar.style.width = (R.pos / R.text.length * 100) + '%';
    hudStreak.textContent = 'Streak ' + R.streak + (R.stars ? ' · ★' + R.stars : ' · ★ every 25');
  }

  function newRace(mode, l, idx) {
    R = {
      mode: mode, len: l, idx: idx, text: PASSAGES[l][idx],
      pos: 0, keys: 0, errors: 0, streak: 0, bestStreak: 0, stars: 0,
      phase: 'count', startAt: 0, pausedTotal: 0, pauseStart: 0, frozen: 0,
      rivalShown: 0, rivalChars: 0, rivalVel: 0, rivalAt: 0, rivalAge: 0,
      ghostSamples: null, ghostShown: 0, mySamples: [], lastSample: -1,
      bot: null, duoTurn: 1, p1: null, milestone: 0, sprintUntil: 0,
      finSent: false, myFin: null, oppFin: null, resultShown: false,
      againMe: false, againPeer: false, graceTimer: 0, waitShown: false,
      velWindow: []
    };
    buildText();
    resultEl.textContent = '';
    runnerYou.classList.remove('sprint');
    ghostEl.classList.add('hidden');
    drawRunners(); updateHud();
  }

  function showStage(modeLabel, youLabel, rivalLabel) {
    startScr.classList.add('hidden');
    overlay.classList.add('hidden');
    stage.classList.remove('hidden');
    hud.classList.remove('hidden');
    scoreEl.classList.remove('hidden');
    btnPause.classList.remove('hidden');
    hudMode.textContent = modeLabel;
    hudSub.textContent = R && R.mode === 'online' ? 'Live race · first to finish' : 'Type the boxed letter · ★ every 25';
    nameYou.textContent = youLabel;
    nameRival.textContent = rivalLabel;
    pingEl.classList.toggle('hidden', !(R && R.mode === 'online'));
  }
  function openMenu() {
    paused = false;
    leaveOnline();
    R = null;
    stage.classList.add('hidden');
    hud.classList.add('hidden');
    scoreEl.classList.add('hidden');
    btnPause.classList.add('hidden');
    pingEl.classList.add('hidden');
    overlay.classList.add('hidden');
    startScr.classList.remove('hidden');
    updateRecord();
  }
  function updateRecord() {
    var bits = [];
    if (store.bestWpm) bits.push('Best ' + Math.round(store.bestWpm) + ' WPM');
    if (store.bestScore) bits.push('best score ' + store.bestScore);
    if (store.wins) bits.push(store.wins + ' race' + (store.wins === 1 ? '' : 's') + ' won');
    $('record').textContent = bits.length ? bits.join(' · ') : 'Your records will live here.';
  }

  function showOverlay(eyebrow, name, text, primaryLabel, action) {
    ovTitle.textContent = eyebrow;
    ovName.textContent = name;
    ovText.textContent = text;
    ovPrimary.textContent = primaryLabel;
    ovSecondary.textContent = 'Main menu';
    overlayAction = action;
    overlay.classList.remove('hidden');
    ovPrimary.focus();
  }
  ovPrimary.addEventListener('click', function () { if (overlayAction) overlayAction(); });
  ovSecondary.addEventListener('click', openMenu);

  /* ---------- countdown / start ---------- */
  function countdown(ms, done) {
    R.phase = 'count';
    countdownEl.classList.remove('hidden');
    var t0 = performance.now();
    (function tick() {
      if (!R || R.phase !== 'count') { countdownEl.classList.add('hidden'); return; }
      var left = ms - (performance.now() - t0);
      if (left <= 0) {
        countdownEl.textContent = 'GO!';
        sndCount(true);
        setTimeout(function () { countdownEl.classList.add('hidden'); }, 450);
        done();
        return;
      }
      var n = Math.ceil(left / (ms / 3));
      if (countdownEl.textContent !== String(n)) { countdownEl.textContent = n; sndCount(false); }
      requestAnimationFrame(tick);
    })();
  }
  function beginRun() {
    R.phase = 'run';
    R.startAt = performance.now();
    R.pausedTotal = 0;
    if (R.mode === 'cpu') {
      R.bot = { chars: 0, nextAt: botInterval(0), phase: Math.random() * 6.28 };
    }
    typebox.value = '';
    typebox.focus();
  }
  function botInterval(atMs) {
    var drift = 1 + 0.12 * Math.sin(atMs / 7000 + (R.bot ? R.bot.phase : 0));
    var base = 60000 / (BOT_WPM[level] * 5) / drift;
    var iv = base * (0.55 + Math.random() * 0.9);
    var ch = R.text[R.bot ? R.bot.chars : 0];
    if (ch === ' ') iv += base * (0.6 + Math.random());       /* word-boundary pause */
    if (Math.random() < BOT_STALL[level]) iv += 380 + Math.random() * 320; /* typo stall */
    return iv;
  }

  /* ---------- typing ---------- */
  function typeChar(ch) {
    if (!R || paused || R.phase !== 'run' || !overlay.classList.contains('hidden')) return;
    if (R.pos >= R.text.length) return;
    R.keys++;
    if (ch === R.text[R.pos]) {
      R.pos++;
      R.streak++;
      if (R.streak > R.bestStreak) R.bestStreak = R.streak;
      sndKey(R.streak);
      if (R.streak % 25 === 0) {
        R.stars++;
        R.sprintUntil = performance.now() + 2500;
        runnerYou.classList.add('sprint');
        sndStar();
        resultEl.textContent = '★ Sprint star! Streak ' + R.streak;
      }
      var frac = R.pos / R.text.length;
      var ms = frac >= 0.75 ? 3 : frac >= 0.5 ? 2 : frac >= 0.25 ? 1 : 0;
      if (ms > R.milestone) {
        R.milestone = ms;
        if (!R.stars || R.streak % 25 !== 0) {
          resultEl.textContent = ms === 2 ? 'Halfway there!' : ms === 3 ? 'Almost there!' : 'Good pace!';
        }
      }
      markCurrent();
      drawRunners();           /* own runner moves in the same frame */
      updateHud();
      if (R.pos >= R.text.length) finishMine();
    } else {
      R.errors++;
      R.streak = 0;
      sndErr();
      var cur = R.spans[R.pos];
      if (cur) {
        cur.classList.add('err');
        setTimeout(function () { cur.classList.remove('err'); }, 260);
      }
      if (!reduced) {
        textEl.classList.remove('shake');
        void textEl.offsetWidth;
        textEl.classList.add('shake');
      }
      updateHud();
    }
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (fsElement()) return; /* Esc exits fullscreen, no pause */
      if (R && (R.phase === 'run' || R.phase === 'count')) { togglePause(); e.preventDefault(); }
      return;
    }
    if (!R || R.phase !== 'run') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace' || e.key === ' ') e.preventDefault();
    if (e.key && e.key.length === 1) {
      e.preventDefault();      /* also stops the input event: no double typing */
      typeChar(e.key);
    }
  });
  typebox.addEventListener('input', function (e) {
    /* mobile keyboards: keydown is Unidentified, the char arrives here */
    var data = e.data;
    typebox.value = '';
    if (!data) return;
    for (var i = 0; i < data.length; i++) typeChar(data[i]);
  });
  typebox.addEventListener('paste', function (e) { e.preventDefault(); });
  textEl.addEventListener('click', function () { typebox.focus(); });

  /* ---------- finishing ---------- */
  function myStats() {
    var ms = elapsed();
    var wpm = wpmOf(R.text.length, ms);
    var acc = accOf(R);
    var score = Math.round((wpm * 10 * acc + R.stars * 25) * LEN_MULT[R.len]);
    return { ms: ms, wpm: wpm, acc: acc, score: score, stars: R.stars, bestStreak: R.bestStreak };
  }
  function recordBest(st) {
    if (!store.bestWpm || st.wpm > store.bestWpm) store.bestWpm = st.wpm;
    if (!store.bestScore || st.score > store.bestScore) store.bestScore = st.score;
    save();
  }
  function saveGhost(st) {
    store.ghosts = store.ghosts || {};
    var id = passageId(R.len, R.idx);
    var old = store.ghosts[id];
    if (!old || st.ms < old.time) {
      store.ghosts[id] = { time: Math.round(st.ms), samples: R.mySamples };
      save();
      return true;
    }
    return false;
  }
  function finishMine() {
    R.frozen = elapsed();
    var st = myStats();
    R.myFin = st;
    recordBest(st);
    if (R.mode === 'cpu') {
      var botDone = R.bot.chars >= R.text.length;
      var win = !botDone;
      var newGhost = saveGhost(st);
      if (win) { store.wins = (store.wins || 0) + 1; save(); }
      R.phase = 'done';
      sndEnd(win);
      showOverlay('vs Computer · ' + LEVEL_NAMES[level] + ' · ' + LEN_NAMES[R.len],
        win ? 'You win! 🏆' : 'The bot wins',
        'You: ' + fmtTime(st.ms) + ' · ' + Math.round(st.wpm) + ' WPM · ' + Math.round(st.acc * 100) +
        '% accuracy · best streak ' + st.bestStreak + (st.stars ? ' · ★' + st.stars : '') +
        ' · score ' + st.score + '.' +
        (win ? ' The bot was at ' + Math.round(R.bot.chars / R.text.length * 100) + '% of the text.'
             : ' The bot finished first — clean typing beats fast typing.') +
        (newGhost ? ' New ghost saved for this text!' : ''),
        'Race again', function () { startCpu(R.idx); });
    } else if (R.mode === 'duo') {
      if (R.duoTurn === 1) {
        R.p1 = { st: st, samples: R.mySamples };
        R.phase = 'done';
        sndEnd(true);
        showOverlay('2 players · ' + LEN_NAMES[R.len], 'Player 1: ' + fmtTime(st.ms),
          Math.round(st.wpm) + ' WPM · ' + Math.round(st.acc * 100) + '% accuracy · score ' + st.score +
          '. Pass the device to Player 2 — same text, and Player 1 will replay on the rival lane.',
          "Player 2 is ready", function () { startDuoTurn2(); });
      } else {
        var p1 = R.p1.st;
        var winner = st.ms < p1.ms ? 2 : st.ms > p1.ms ? 1 : (st.acc > p1.acc ? 2 : st.acc < p1.acc ? 1 : 0);
        R.phase = 'done';
        sndEnd(winner === 2);
        showOverlay('2 players · ' + LEN_NAMES[R.len],
          winner === 0 ? "It's a tie!" : 'Player ' + winner + ' wins! 🏆',
          'Player 1: ' + fmtTime(p1.ms) + ' · ' + Math.round(p1.wpm) + ' WPM · ' + Math.round(p1.acc * 100) + '%. ' +
          'Player 2: ' + fmtTime(st.ms) + ' · ' + Math.round(st.wpm) + ' WPM · ' + Math.round(st.acc * 100) + '%.',
          'Race again', function () { startDuo(); });
      }
    } else if (R.mode === 'online') {
      R.phase = 'wait';
      resultEl.textContent = 'Finished in ' + fmtTime(st.ms) + ' — waiting for your rival…';
      if (net && !R.finSent) {
        R.finSent = true;
        net.event('fin', { t: Math.round(st.ms), acc: Math.round(st.acc * 1000), wpm: Math.round(st.wpm * 10), stars: st.stars });
      }
      if (room && room.isHost) hostMaybeResult();
    }
  }
  function botFinished() {
    if (!R || R.mode !== 'cpu' || R.phase !== 'run') return;
    resultEl.textContent = 'The bot finished — keep typing for your time!';
    sndEnd(false);
  }

  /* ---------- modes ---------- */
  function startCpu(avoidIdx) {
    var idx = pickPassage(lenIdx, avoidIdx == null ? -1 : avoidIdx);
    newRace('cpu', lenIdx, idx);
    var ghost = store.ghosts && store.ghosts[passageId(lenIdx, idx)];
    if (ghost && ghost.samples && ghost.samples.length > 2) {
      R.ghostSamples = ghost.samples;
      ghostEl.classList.remove('hidden');
    }
    showStage('vs Computer · ' + LEVEL_NAMES[level] + ' · ' + LEN_NAMES[lenIdx], 'You', 'Bot ' + LEVEL_NAMES[level]);
    hintEl.textContent = R.ghostSamples
      ? 'The pale runner is your best run on this text. Type the boxed letter!'
      : 'Type the boxed letter. A typo breaks your streak — accuracy is speed.';
    countdown(1950, beginRun);
  }
  function startDuo() {
    var idx = pickPassage(lenIdx, -1);
    newRace('duo', lenIdx, idx);
    R.duoTurn = 1;
    runnerRival.style.opacity = '.35';
    showStage('2 players · ' + LEN_NAMES[lenIdx], 'Player 1', 'Player 2 waits');
    hintEl.textContent = 'Player 1: type the boxed letter. Player 2 races the same text next.';
    countdown(1950, beginRun);
  }
  function startDuoTurn2() {
    var idx = R.idx, l = R.len, p1 = R.p1;
    newRace('duo', l, idx);
    R.duoTurn = 2;
    R.p1 = p1;
    R.ghostSamples = p1.samples;      /* replayed on the rival lane */
    runnerRival.style.opacity = '1';
    showStage('2 players · ' + LEN_NAMES[l], 'Player 2', 'Player 1 replay');
    hintEl.textContent = 'Player 2: beat ' + fmtTime(p1.st.ms) + '! The rival lane replays Player 1.';
    countdown(1950, beginRun);
  }

  /* ---------- pause ---------- */
  var paused = false;
  function togglePause() {
    if (!R) return;
    if (!overlay.classList.contains('hidden')) {
      if (paused) resumeRace();
      return;
    }
    if (R.mode === 'online') {
      showOverlay('Online race', 'Paused view',
        'The race keeps running online — your rival is still typing!',
        'Back to the race', function () { overlay.classList.add('hidden'); typebox.focus(); });
      return;
    }
    paused = true;
    R.pauseStart = performance.now();
    showOverlay('Paused', 'Take a breath',
      'The clock and your rival are frozen. Resume when you are ready.',
      'Resume', resumeRace);
  }
  function resumeRace() {
    if (!paused) { overlay.classList.add('hidden'); return; }
    paused = false;
    if (R) R.pausedTotal += performance.now() - R.pauseStart;
    overlay.classList.add('hidden');
    typebox.focus();
  }
  $('btn-pause').addEventListener('click', togglePause);

  /* ---------- online ---------- */
  function leaveOnline() {
    if (net) { try { net.destroy(); } catch (e) {} net = null; }
    if (room) { try { room.leave(); } catch (e) {} room = null; }
  }
  function startOnline(r) {
    room = r;
    newRace('online', lenIdx, 0);
    showStage('Online · ' + LEN_NAMES[lenIdx], 'You', 'Rival');
    resultEl.textContent = 'Connected! Setting up the race…';
    hintEl.textContent = 'Type the boxed letter. A typo breaks your streak.';
    net = window.PewPlayNet.create(room, {
      rate: 20, rateRelay: 10,
      pingEl: pingEl,
      getState: function () {
        return R ? { c: R.pos, v: Math.round(myVelocity() * 10) / 10 } : { c: 0, v: 0 };
      },
      onState: function (p, age) {
        if (!R || !p) return;
        R.rivalChars = Math.max(R.rivalChars, p.c | 0);
        R.rivalVel = p.v || 0;
        R.rivalAge = age;
        R.rivalAt = performance.now();
        if (R.waitShown) { R.waitShown = false; overlay.classList.add('hidden'); typebox.focus(); }
      },
      onEvent: onNetEvent
    });
    net.probe('p0', function () { return [room && room.isHost ? R.pos : R.rivalShown, 0]; });
    net.probe('p1', function () { return [room && room.isHost ? R.rivalShown : R.pos, 0]; });
    net.probe('ball', function () { return [room && room.isHost ? R.pos : R.rivalShown, 0]; });
    room.on('player-left', function () {
      if (R && R.mode === 'online' && !R.resultShown) {
        R.phase = 'done';
        showOverlay('Online race', 'Your rival left', 'The match ended early. Head back and find a new rival!',
          'Main menu', openMenu);
      }
    });
    room.on('closed', function () {
      if (R && R.mode === 'online' && !R.resultShown) {
        R.phase = 'done';
        showOverlay('Online race', 'Match closed', 'The host closed the match.',
          'Main menu', openMenu);
      }
    });
    if (room.isHost) {
      setTimeout(function () { hostSetup(-1); }, 500);
    }
  }
  function hostSetup(avoidIdx) {
    if (!room || !room.isHost || !R) return;
    var idx = pickPassage(lenIdx, avoidIdx);
    R.againMe = R.againPeer = false;
    R.ackSeen = false;
    setupRaceOnline(lenIdx, idx);
    net.event('setup', { len: lenIdx, idx: idx });
    /* if the ack never comes, go anyway after 2.5 s */
    setTimeout(function () { if (R && R.phase === 'count' && !R.goSent) hostGo(); }, 2500);
  }
  function setupRaceOnline(l, idx) {
    var keepAgain = R && { me: R.againMe, peer: R.againPeer };
    newRace('online', l, idx);
    if (keepAgain) { R.againMe = keepAgain.me; R.againPeer = keepAgain.peer; }
    R.goSent = false;
    showStage('Online · ' + LEN_NAMES[l], 'You', 'Rival');
    resultEl.textContent = 'Get ready…';
    drawRunners();
  }
  function hostGo() {
    if (!R || R.goSent) return;
    R.goSent = true;
    net.event('go', {});
    countdown(3000, beginRun);
  }
  function onNetEvent(type, d, age) {
    if (!R || R.mode !== 'online') return;
    if (type === 'setup' && room && !room.isHost) {
      setupRaceOnline(d.len | 0, d.idx | 0);
      net.event('ack', {});
    } else if (type === 'ack' && room && room.isHost) {
      R.ackSeen = true;
      hostGo();
    } else if (type === 'go' && room && !room.isHost) {
      /* start together: shrink my countdown by the message age */
      countdown(Math.max(600, 3000 - age), beginRun);
    } else if (type === 'fin') {
      R.oppFin = d;
      if (room && room.isHost) hostMaybeResult();
      else if (R.phase === 'run') resultEl.textContent = 'Your rival finished — keep typing for your time!';
    } else if (type === 'result') {
      showOnlineResult(d);
    } else if (type === 'again') {
      R.againPeer = true;
      if (room && room.isHost && R.againMe) hostSetup(R.idx);
      else if (R.resultShown) resultEl.textContent = 'Your rival wants a rematch!';
    }
  }
  function hostMaybeResult() {
    if (!room || !room.isHost || !R || R.resultShown) return;
    var mine = R.myFin ? { t: Math.round(R.myFin.ms), acc: Math.round(R.myFin.acc * 1000), wpm: Math.round(R.myFin.wpm * 10) } : null;
    var opp = R.oppFin;
    if (mine && opp) {
      var win = mine.t < opp.t ? 0 : mine.t > opp.t ? 1 : (mine.acc > opp.acc ? 0 : mine.acc < opp.acc ? 1 : -1);
      var res = { win: win, times: [mine.t, opp.t], accs: [mine.acc, opp.acc], wpms: [mine.wpm, opp.wpm] };
      net.event('result', res);
      showOnlineResult(res);
    } else if ((mine || opp) && !R.graceTimer) {
      /* first finisher waits up to 20 s for the other, then DNF */
      R.graceTimer = setTimeout(function () {
        if (!R || R.resultShown) return;
        var m2 = R.myFin ? { t: Math.round(R.myFin.ms), acc: Math.round(R.myFin.acc * 1000), wpm: Math.round(R.myFin.wpm * 10) } : null;
        var o2 = R.oppFin;
        var res2 = {
          win: m2 ? 0 : 1,
          times: [m2 ? m2.t : -1, o2 ? o2.t : -1],
          accs: [m2 ? m2.acc : 0, o2 ? o2.acc : 0],
          wpms: [m2 ? m2.wpm : 0, o2 ? o2.wpm : 0]
        };
        net.event('result', res2);
        showOnlineResult(res2);
      }, 20000);
    }
  }
  function showOnlineResult(res) {
    if (!R || R.resultShown) return;
    R.resultShown = true;
    if (R.graceTimer) { clearTimeout(R.graceTimer); R.graceTimer = 0; }
    var mySlot = room && room.isHost ? 0 : 1;
    var win = res.win === mySlot, tie = res.win === -1;
    if (R.phase === 'run') { R.frozen = elapsed(); }
    R.phase = 'done';
    if (win) { store.wins = (store.wins || 0) + 1; save(); }
    sndEnd(win || tie);
    function line(slot, label) {
      return res.times[slot] < 0 ? label + ': did not finish'
        : label + ': ' + fmtTime(res.times[slot]) + ' · ' + Math.round(res.wpms[slot] / 10) +
          ' WPM · ' + Math.round(res.accs[slot] / 10) + '% accuracy';
    }
    showOverlay('Online · ' + LEN_NAMES[R.len],
      tie ? "It's a tie!" : win ? 'You win! 🏆' : 'Your rival wins',
      line(mySlot, 'You') + '. ' + line(1 - mySlot, 'Rival') + '.',
      'Rematch', function () {
        R.againMe = true;
        ovPrimary.textContent = 'Waiting for rival…';
        if (net) net.event('again', {});
        if (room && room.isHost && R.againPeer) hostSetup(R.idx);
      });
  }
  function myVelocity() {
    if (!R || R.phase !== 'run') return 0;
    var now = elapsed();
    var w = R.velWindow;
    while (w.length && now - w[0][0] > 2000) w.shift();
    if (w.length < 2) return 0;
    var dt = (now - w[0][0]) / 1000;
    return dt > 0.2 ? (R.pos - w[0][1]) / dt : 0;
  }

  /* ---------- main loop ---------- */
  var lastFrame = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (net && R && R.mode === 'online') net.frame(dt);
    if (!R || paused) return;
    if (R.sprintUntil && now > R.sprintUntil) { R.sprintUntil = 0; runnerYou.classList.remove('sprint'); }
    if (R.phase !== 'run' && R.phase !== 'wait') return;
    var ms = elapsed();

    /* record my progress for ghost / duo replay */
    if (R.phase === 'run' && ms - R.lastSample >= 200) {
      R.lastSample = ms;
      R.mySamples.push([Math.round(ms), R.pos]);
      R.velWindow.push([ms, R.pos]);
    }

    if (R.mode === 'cpu' && R.bot && R.phase === 'run') {
      while (R.bot.chars < R.text.length && ms >= R.bot.nextAt) {
        R.bot.chars++;
        R.bot.nextAt += botInterval(ms);
        if (R.bot.chars >= R.text.length) botFinished();
      }
      R.rivalShown = R.bot.chars;
    }
    if (R.ghostSamples) {
      var g = 0, s = R.ghostSamples;
      for (var i = 0; i < s.length && s[i][0] <= ms; i++) g = s[i][1];
      if (R.mode === 'duo') R.rivalShown = g; else R.ghostShown = g;
    }
    if (R.mode === 'online') {
      /* rival extrapolated: last chars + velocity x age, capped at 100 ms */
      var age = R.rivalAge + (R.rivalAt ? now - R.rivalAt : 0);
      var shown = net ? net.extrapolate(R.rivalChars, R.rivalVel, age, 100) : R.rivalChars;
      R.rivalShown = Math.max(R.rivalShown, Math.min(R.text.length, shown));
      if (R.oppFin) R.rivalShown = R.text.length;
      var silence = net ? net.silence() : 0;
      if (silence > 15000 && !R.resultShown && R.phase !== 'done') {
        R.phase = 'done';
        showOverlay('Online race', 'Connection lost', 'No word from your rival for 15 seconds, so the match ended.',
          'Main menu', openMenu);
      } else if (silence > 4000 && !R.resultShown && !R.waitShown && R.phase === 'run') {
        R.waitShown = true;
        showOverlay('Online race', 'Waiting for your rival…',
          'The connection went quiet. The race clock is still running.',
          'Keep waiting', function () { R.waitShown = false; overlay.classList.add('hidden'); typebox.focus(); });
      }
    }
    drawRunners();
    updateHud();
  }
  requestAnimationFrame(frame);


  /* ---------- fullscreen: red button, also in the menu ---------- */
  /* iPhone Safari has no element fullscreen: button hidden. If the
     request is refused (iframe without allowfullscreen) it hides. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', function () { syncFs(); drawRunners(); });
  document.addEventListener('webkitfullscreenchange', function () { syncFs(); drawRunners(); });
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
    if (R && R.phase === 'run') setTimeout(function () { typebox.focus(); }, 60);
  });
  [btnFs, btnPause, $('btn-sound')].forEach(function (b) {
    b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  });

  /* ---------- start screen wiring ---------- */
  function syncSegs() {
    document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.level === level));
    });
    document.querySelectorAll('.seg-btn.len').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.len === lenIdx));
    });
  }
  document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
    b.addEventListener('click', function () { level = +b.dataset.level; store.level = level; save(); syncSegs(); });
  });
  document.querySelectorAll('.seg-btn.len').forEach(function (b) {
    b.addEventListener('click', function () { lenIdx = +b.dataset.len; store.len = lenIdx; save(); syncSegs(); });
  });
  $('btn-cpu').addEventListener('click', function () { startCpu(-1); });
  $('btn-duo').addEventListener('click', startDuo);
  $('btn-online').addEventListener('click', function () {
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({
      game: 'typing-race', max: 2, title: 'Play online', gameTitle: 'Typing Race',
      onReady: startOnline, onCancel: openMenu
    });
  });
  var soundBtn = $('btn-sound');
  function syncSound() {
    soundBtn.setAttribute('aria-pressed', String(!muted));
    soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  soundBtn.addEventListener('click', function () {
    muted = !muted; store.muted = muted; save(); syncSound();
    if (!muted) sndStar();
  });

  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) hiddenAt = performance.now();
    else if (hiddenAt && performance.now() - hiddenAt > 15000 && room) openMenu();
    hiddenAt = 0;
  });
  window.addEventListener('pagehide', function () { if (room) { try { room.leave(); } catch (e) {} } });
  window.addEventListener('resize', drawRunners);

  syncSegs();
  syncSound();
  updateRecord();
})();
