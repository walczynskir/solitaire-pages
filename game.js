import { bindGamePageFullscreen, mountGamePage } from './vendor/games-chest-ui/game-page.js?v=1.50.0-cd758626218a';
import { mountGameHeader } from './vendor/games-chest-ui/game-header.js?v=1.50.0-cd758626218a';
import { mountSettingsDialog } from './vendor/games-chest-ui/shared-settings.js?v=1.50.0-cd758626218a';
import { renderUndoButtons, undoRedoText } from './vendor/games-chest-ui/shared-undo-redo.js?v=1.50.0-cd758626218a';
import { mountHistoryOrder, mountHistoryPanel } from './vendor/games-chest-ui/history-panel.js?v=1.50.0-cd758626218a';
import { copy, languages } from './strings.js?v=1.8.0';
import { migrateSave } from './migration.js';
import { boards, initialVariant, validVariant } from './engine.js';
import { puzzles, validPuzzle, numberFor, targetFor } from './puzzles.js';
import { resume, position, act, newMatch, validId } from './session.js?v=1.7.0';
import { creditSinglePegWin, mergeProgress, record, updateRewards, validFinishes } from './progress.js';

const storageKey = 'peg-solitaire';
const byId = id => document.getElementById(id);
const root = document.documentElement;
const page = byId('game-page');
const board = byId('board');
const toolbar = byId('toolbar');
const gallery = GamesChestThemeGallery;
const { standardIds, scenicIds } = gallery.catalogue;
const themeIds = [...standardIds, ...scenicIds];
const schema = {
  game: storageKey, languages,
  options: { undo: value => typeof value === 'boolean', target: boards.french.validTarget, variant: validVariant, puzzle: validPuzzle },
  validProgress: data => data && typeof data.results === 'object' && data.results &&
    !Array.isArray(data.results) && Object.entries(data.results).every(([id, value]) =>
      validId(id) && ['won', 'lost'].includes(value)) &&
    validFinishes(data) && Array.isArray(data.unlocked) && data.unlocked.every(theme => scenicIds.includes(theme)),
};
function parseBackup(source) {
  // 0.1.0 stored only a French target. Validate the original envelope before migrating.
  const options = JSON.parse(source)?.configuration?.options;
  const legacy = options?.variant === undefined;
  const { undo, target, variant } = schema.options;
  const fields = legacy ? { undo, target } : options.puzzle === undefined ? { undo, target, variant } : schema.options;
  const data = GamesChestBackup.parse(source, { ...schema, options: fields });
  data.preferences.puzzle ??= '';
  if (data.preferences.puzzle && puzzles[data.preferences.puzzle].variant !== data.preferences.variant) throw Error('Invalid puzzle');
  if (legacy) {
    data.preferences.variant = 'french';
    recoverFrenchWins(data.progress);
  }
  if (!boards[data.preferences.variant].validTarget(data.preferences.target)) throw Error('Invalid target');
  return data;
}
// Backups and preferences from 0.1.0 predate the English board.
function recoverFrenchWins(data) {
  data.finishes ??= {};
  for (const [id, result] of Object.entries(data.results)) {
    if (result === 'won') data.finishes[id] ??= 'french';
  }
}
function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? {}; }
  catch { return {}; }
}
await migrateSave();
const saved = read(storageKey);
const previous = saved.preferences ?? {};
let progress = read(storageKey + '.progress');
if (!schema.validProgress(progress)) progress = { results: {}, unlocked: [] };
const initial = initialVariant(previous, saved.match);
let preferences = {
  language: languages.includes(previous.language) ? previous.language : 'pl',
  theme: [...standardIds, ...progress.unlocked].includes(previous.theme) ? previous.theme : 'classic',
  large: previous.large === true, contrast: previous.contrast === true,
  puzzle: validPuzzle(previous.puzzle) && puzzles[previous.puzzle]?.variant === initial ? previous.puzzle : '',
  undo: previous.undo === true, variant: initial,
  target: boards[initial].validTarget(previous.target) ? previous.target : [],
};
let game = resume(saved.match, preferences);
const legacyResults = !progress.finishes && Object.keys(progress.results).length > 0;
progress.finishes ??= {};
if (legacyResults) {
  if (saved.preferences && previous.variant === undefined) recoverFrenchWins(progress);
  const pegs = position(game);
  const outcome = boards[game.variant].outcome(pegs, targetFor(game));
  if (outcome === 'won') creditSinglePegWin(progress, game, pegs.length);
  if (outcome && outcome === progress.results[game.id]) progress.finishes[game.id] = game.variant;
}
const previousUnlocks = progress.unlocked.length;
let stats = updateRewards(progress);
let selected = null;
let fullscreen = false;
let saveFailed = false;
function objective(text, id) {
  if (id === 'corsair') return text.opposite;
  if (id === 'englishSolitaire') return text.single;
  return puzzles[id].target.length === 1 ? text.centreGoal : text.markedGoal;
}
function variantText(language) {
  const text = copy[language] ?? copy.en;
  if (game.puzzle) {
    const goal = objective(text, game.puzzle);
    const remove = puzzles[game.puzzle].start ? '' : text.removeAny;
    return { ...text, rules: [remove, text.jumpRule, goal].filter(Boolean).join(' '),
      remove: [remove, goal].join(' '), choose: goal, boardHelp: '', goalHelp: '' };
  }
  const opening = game.variant === 'english' ? 19 : 1;
  if (game.target.length) return { ...text, remove: text.removeAny,
    rules: [text.removeAny, text.jumpRule, text.markedGoal].join(' ') };
  return { ...text, remove: text.remove.replace('{opening}', opening) };
}
const labels = () => variantText(preferences.language);
const pending = () => game.started && !progress.results[game.id];

function recordResult(result, remaining) {
  if (!result || !pending()) return;
  record(progress, game, result, remaining);
  stats = updateRewards(progress);
}

function save() {
  try {
    localStorage.setItem(storageKey + '.progress', JSON.stringify(progress));
    const match = { ...game, history: game.history.save() };
    localStorage.setItem(storageKey, JSON.stringify({ preferences, match }));
    saveFailed = false;
  } catch { saveFailed = true; }
}
function changePreferences(changes) {
  preferences = { ...preferences, ...changes };
  save();
  render();
}

const shelf = byId('history');
mountGamePage(page, {
  header: byId('game-header'), progress: byId('my-progress'), toolbar, board,
  main: page.querySelector('main'), footer: page.querySelector('footer'),
});
const refreshHeader = mountGameHeader(byId('game-header'), {
  brand: byId('brand'), language: byId('language'), theme: byId('theme'),
  contrast: byId('contrast'), textSize: byId('text-size'),
});

const renderProgress = GamesChestProgressOverview.mount({
  trigger: byId('my-progress'),
  dialog: byId('progress'),
  metricsList: byId('progress-metrics'),
});
const renderHelp = GamesChestHelpDialog.mount(byId('help-dialog'), {
  opener: byId('help'),
  beforeOpen: renderPuzzleGuide,
  restoreFocus: () => GamesChestToolbar.focus(byId('help')),
});
const settings = mountSettingsDialog(byId('settings'), {
  opener: byId('settings-button'),
  sharedWindow: true,
  restoreFocus: () => GamesChestToolbar.focus(byId('settings-button')),
  backupScope: language => copy[language].backupHint,
  undoRedo: { read: () => preferences.undo, write: undo => changePreferences({ undo }),
    description: language => copy[language].undoHelp },
});
board.after(shelf);
const drawer = mountHistoryPanel(shelf, { layout: page });
const buttons = { undo: byId('undo'), redo: byId('redo') };

function makeFields(container, variant, handler) {
  container.replaceChildren();
  container.dataset.variant = variant;
  return boards[variant].fields.map(({ id, row, col }) => {
    const cell = document.createElement(handler ? 'button' : 'span');
    cell.className = 'cell';
    cell.dataset.field = id;
    cell.style.gridArea = (row+2) + ' / ' + (col+2);
    const piece = document.createElement('span');
    piece.textContent = id;
    cell.append(piece);
    if (handler) {
      cell.type = 'button';
      cell.addEventListener('click', () => handler(id));
    }
    container.append(cell);
    return cell;
  });
}
function preview(entry) {
  const scene = document.createElement('span');
  scene.className = 'gc-theme-preview-scene peg-preview';
  scene.dataset.gcPalette = entry.id;
  const disc = document.createElement('span');
  disc.className = 'disc';
  disc.dir = 'ltr';
  scene.append(disc);
  makeFields(disc, game.variant).forEach(cell =>
    cell.classList.toggle('filled', ![2,5,11,12,16,19,23,26,30].includes(Number(cell.dataset.field))));
  return scene;
}
function themes() {
  const text = labels();
  return themeIds.map(id => {
    const reward = stats.rewards[id];
    return { id, label: gallery.catalogue.name(id, preferences.language),
      available: !reward || progress.unlocked.includes(id),
      reward: reward && { goal: reward.goal, count: reward.count, description: text[reward.label] } };
  });
}
const updateTheme = gallery.mountTrigger(byId('theme'), {
  dialog: byId('themes'),
  open: () => gallery.open(byId('themes'), {
    trigger: byId('theme'), current: preferences.theme, entries: themes(), preview,
    choose: theme => changePreferences({ theme }),
  }),
});

const reset = byId('new-game-dialog');
const openReset = GamesChestNewGameDialog.mount(reset, { sharedWindow: true });
const choices = byId('choices');
const goalRadios = reset.querySelectorAll('input[name=goal]');
const variants = reset.querySelectorAll('input[name=variant]');
const chosenVariant = () => reset.querySelector('input[name=variant]:checked').value;
const modes = reset.querySelectorAll('input[name=mode]');
const chosenPuzzle = () => modes[1].checked ? reset.querySelector('input[name=puzzle]:checked').value : '';
const editor = byId('editor');
const targetStatus = byId('target-status');
const startButton = reset.querySelector('[value=restart]');
let drafts;
// The dialog may open while the current match is still being checked.
function createCheck() {
  let worker, timer;
  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function start(query, onResult, onSlow, delay) {
    stop();
    try {
      const current = new Worker(new URL('./check-target.js', import.meta.url), { type: 'module' });
      worker = current;
      function finish(data) {
        if (worker !== current) return;
        stop();
        onResult(typeof data === 'boolean' ? data : null);
      }
      current.onmessage = event => finish(event.data);
      current.onerror = () => finish(null);
      timer = setTimeout(onSlow, delay);
      current.postMessage(query);
    } catch {
      stop();
      onResult(null);
    }
  }
  return { start, stop };
}
const editorCheck = createCheck();
let checkTimer;
function stopCheck() {
  clearTimeout(checkTimer);
  editorCheck.stop();
}
function checkTarget(variant, draft, custom) {
  stopCheck();
  targetStatus.hidden = !custom;
  startButton.disabled = false;
  if (!custom) return;
  const rules = boards[variant];
  const text = labels();
  function show(result, disabled) {
    targetStatus.dataset.result = result;
    targetStatus.textContent = text[result].replace('{max}', rules.full.length - 2);
    startButton.disabled = disabled;
  }
  if (!draft.length || !rules.validTarget(draft)) return show('targetRange', true);
  show('checking', true);
  checkTimer = setTimeout(() => {
    editorCheck.start({ variant, target: draft }, data => {
      if (data === null) return show('checkFailed', false);
      show(data ? 'reachable' : 'impossible', !data);
    }, () => show('stillChecking', false), 3000);
  }, 160);
}
function drawShape(shape, variant, occupied) {
  shape.dir = 'ltr';
  for (const { id, row, col } of boards[variant].fields) {
    const dot = document.createElement('span');
    dot.style.gridArea = (row+1) + ' / ' + (col+1);
    if (occupied && !occupied.includes(id)) dot.className = 'vacant';
    shape.append(dot);
  }
}
// Build the diagrams on demand, from the same positions as a fresh match.
function renderPuzzleGuide() {
  const guide = byId('puzzle-guide');
  if (guide.lang === preferences.language) return;
  const text = labels();
  guide.lang = preferences.language;
  byId('guide-total').textContent = Object.keys(puzzles).length;
  for (const grid of guide.querySelectorAll('.guide-grid')) grid.replaceChildren();
  for (const [id, preset] of Object.entries(puzzles)) {
    const { variant, start, target } = preset;
    const card = document.createElement('section');
    card.dataset.puzzle = id;
    const name = document.createElement('h5');
    name.textContent = text[id];
    card.append(name);

    function diagram(label, pegs, note) {
      const figure = document.createElement('figure');
      const caption = document.createElement('figcaption');
      caption.textContent = pegs.length ? label + ' · ' + pegs.length : label;
      figure.append(caption);
      if (pegs.length) {
        const shape = document.createElement('span');
        shape.className = 'shape';
        shape.setAttribute('role', 'img');
        const numbers = pegs.map(n => numberFor({ puzzle: id, variant }, n));
        shape.setAttribute('aria-label', text.pegs + ' ' + numbers.join(', '));
        drawShape(shape, variant, pegs);
        figure.append(shape);
      }
      if (note) {
        const description = document.createElement('span');
        description.textContent = note;
        figure.append(description);
      }
      card.append(figure);
    }
    diagram(text.start, start ?? boards[variant].full, start ? '' : text.removeAny);
    diagram(text.target, target, target.length ? '' : objective(text, id));
    byId('guide-' + variant).append(card);
  }
}
for (const radio of variants) drawShape(radio.parentElement.querySelector('.shape'), radio.value);
for (const [id, { variant, target, start }] of Object.entries(puzzles)) {
  const tile = document.createElement('label');
  tile.className = 'gc-new-game-dialog__option';
  tile.innerHTML = '<input type="radio" name="puzzle"><span class="shape" aria-hidden="true"></span><span></span>';
  tile.firstElementChild.value = id;
  tile.lastElementChild.dataset.copy = id;
  drawShape(tile.querySelector('.shape'), variant, target.length > 1 ? target : start);
  byId(variant + '-puzzles').append(tile);
}
function toggleTarget(id) {
  const variant = chosenVariant();
  const draft = drafts[variant];
  drafts[variant] = draft.includes(id) ? draft.filter(n => n !== id) : [...draft, id];
  drawEditor();
}
function drawEditor() {
  const variant = chosenVariant();
  const draft = drafts[variant];
  const puzzle = chosenPuzzle();
  byId('classic-options').hidden = Boolean(puzzle);
  byId('puzzle-options').hidden = !puzzle;
  const custom = !puzzle && goalRadios[1].checked;
  const rules = boards[variant];
  byId('design').hidden = !custom;
  checkTarget(variant, draft, custom && !choices.hidden);
  if (!custom) return;
  byId('design-note').textContent = labels().design.replace('{max}', rules.full.length - 2);
  if (editor.dataset.variant !== variant) makeFields(editor, variant, toggleTarget);
  for (const cell of editor.children) {
    const id = Number(cell.dataset.field);
    const filled = draft.includes(id);
    cell.classList.toggle('filled', filled);
    cell.setAttribute('aria-pressed', filled);
    cell.setAttribute('aria-label', labels().target + ' ' + id);
  }
}
choices.addEventListener('change', drawEditor);
function ask(opener, options) {
  byId('reset-warning').hidden = !pending();
  choices.hidden = !options;
  drafts = { english: [28,32,33,37], french: [13,14,15,20] };
  if (preferences.target.length) drafts[preferences.variant] = preferences.target;
  const radio = [...variants].find(input => input.value === preferences.variant);
  radio.checked = true;
  const puzzleRadio = reset.querySelector('input[name=puzzle][value="' + (preferences.puzzle || 'corsair') + '"]');
  puzzleRadio.checked = true;
  modes[preferences.puzzle ? 1 : 0].checked = true;
  goalRadios[preferences.target.length ? 1 : 0].checked = true;
  drawEditor();
  openReset({ opener, initialFocus: options ? (preferences.puzzle ? modes[1] : radio) : undefined });
  reset.querySelector('.gc-new-game-dialog__body').scrollTop = 0;
}
function restart(variant, target, puzzle) {
  if (pending()) recordResult('interrupted');
  preferences = { ...preferences, variant, target, puzzle };
  game = newMatch(preferences);
  drawer.reset();
  commit();
}
const updateNewGame = GamesChestNewGame.mount(byId('new-game-controls'), {
  startId: 'new-game', optionsId: 'options', dialog: reset,
  onStart: opener => pending() ? ask(opener, false) : restart(preferences.variant, preferences.target, preferences.puzzle),
  onOptions: opener => ask(opener, true),
});
reset.addEventListener('close', () => {
  stopCheck();
  if (reset.returnValue !== 'restart') return;
  const variant = chosenVariant();
  const puzzle = chosenPuzzle();
  if (puzzle) restart(puzzles[puzzle].variant, [], puzzle);
  else restart(variant, goalRadios[1].checked ? drafts[variant] : [], '');
});
const refreshToolbar = GamesChestToolbar.mount(toolbar);

const defeat = byId('defeat');
const defeatWindow = GamesChestDialogWindow.mount(defeat, {
  accentHeader: true,
  restoreFocus() {
    const last = game.moves.at(-1);
    const target = last ? byId('holes').querySelector('[data-field="' + last[1] + '"]') : byId('new-game');
    target?.focus({ preventScroll: true });
  },
});
byId('view-board').addEventListener('click', () => defeat.close());
byId('play-again').addEventListener('click', () => {
  defeat.close();
  restart(preferences.variant, preferences.target, preferences.puzzle);
});

const hasOpening = () => !puzzles[game.puzzle]?.start;
const jumpCount = () => Math.max(0, game.moves.length - Number(hasOpening()));
function showDefeat(pegs) {
  const text = labels();
  const reasons = [];
  if (!boards[game.variant].jumps(pegs).length) reasons.push(text.noJumps);
  if (targetFor(game).length) reasons.push(text.missed);
  byId('defeat-reason').textContent = reasons.join(' ');
  byId('defeat-pegs').textContent = pegs.length;
  byId('defeat-jumps').textContent = jumpCount();
  defeatWindow.render({ heading: text.defeat, closeLabel: text.close });
  defeatWindow.open();
}

const openingCheck = createCheck();
let openingHint;
function checkOpening() {
  openingCheck.stop();
  openingHint = null;
  if (game.puzzle || game.moves.length !== 1) return;
  const opening = game.moves[0][1];
  openingCheck.start({ variant: game.variant, target: game.target, opening }, possible => {
    if (possible && !openingHint) return;
    if (possible === null) openingHint = 'checkFailed';
    else openingHint = possible ? null : 'badOpening';
    draw();
  }, () => {
    openingHint = 'checkingOpening';
    draw();
  }, 500);
}

let cells;
function clickField(id) {
  const pegs = position(game);
  if (boards[game.variant].outcome(pegs, targetFor(game))) return;
  if (act(game, selected, id)) {
    const after = position(game);
    const won = boards[game.variant].outcome(after, targetFor(game)) === 'won';
    if (game.puzzle && won) window.GamesChestCoins?.submit('puzzle/'+game.puzzle, {mode:'puzzle',won});
    else if (!game.puzzle && !game.target.length && after.length <= 10 && (pegs.length > 10 || won))
      window.GamesChestCoins?.submit(game.id, {mode:'classic',pegs:after.length,won});
    commit();
    return;
  }
  const movable = boards[game.variant].jumps(pegs).some(m => m.from === id);
  if (pegs.includes(id)) selected = movable && selected !== id ? id : null;
  draw(!movable && pegs.includes(id) ? 'blocked' : null);
}
function commit() {
  selected = null;
  const pegs = position(game);
  const result = boards[game.variant].outcome(pegs, targetFor(game));
  recordResult(result, pegs.length);
  checkOpening();
  save();
  render();
  GameVictory(result === 'won', labels().win, byId('holes'));
  if (result === 'lost') showDefeat(pegs);
}
for (const [action, button] of Object.entries(buttons)) {
  button.addEventListener('click', () => {
    const moves = game.history[action](game.moves);
    if (moves) { game.moves = moves; commit(); }
  });
}
byId('holes').addEventListener('keydown', event => {
  const delta = { ArrowLeft: [0,-1], ArrowRight: [0,1], ArrowUp: [-1,0], ArrowDown: [1,0] }[event.key];
  if (event.key === 'Escape' && selected) {
    selected = null;
    draw();
    event.preventDefault();
  }
  if (!delta) return;
  event.preventDefault();
  const rules = boards[game.variant];
  const field = rules.fields.find(f => f.id === Number(event.target.dataset.field));
  const next = rules.fieldAt(field.row + delta[0], field.col + delta[1]);
  if (next) cells.find(cell => Number(cell.dataset.field) === next).focus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented && fullscreen &&
      !document.querySelector('dialog[open]') && !drawer.active) byId('fullscreen').click();
});

function draw(hint) {
  const text = labels();
  const pegs = position(game);
  const result = boards[game.variant].outcome(pegs, targetFor(game));
  const legal = boards[game.variant].jumps(pegs);
  const goal = targetFor(game);
  if (byId('holes').dataset.variant !== game.variant) cells = makeFields(byId('holes'), game.variant, clickField);
  cells.forEach(cell => {
    const id = Number(cell.dataset.field);
    const filled = pegs.includes(id);
    const destination = legal.some(m => m.from === selected && m.to === id);
    const target = goal.includes(id);
    const number = numberFor(game, id);
    cell.firstElementChild.textContent = number;
    cell.classList.toggle('filled', filled);
    cell.classList.toggle('target', target);
    cell.classList.toggle('destination', destination);
    cell.classList.toggle('movable', !game.puzzle && !result && legal.some(m => m.from === id));
    cell.setAttribute('aria-pressed', selected === id);
    cell.setAttribute('aria-label', [(filled ? text.peg : text.hole) + ' ' + number,
      target && text.target, destination && text.land].filter(Boolean).join(', '));
    cell.setAttribute('aria-disabled', Boolean(result || (!filled && !destination)));
  });
  const end = result === 'won' ? 'win' : legal.length ? 'missed' : 'lost';
  const step = hasOpening() && !game.moves.length ? 'remove' : selected ? 'land' : 'choose';
  const instructions = byId('instructions');
  let prompt = hint || step;
  if (openingHint && (!selected && !hint || openingHint === 'badOpening')) prompt = openingHint;
  if (result) prompt = end;
  instructions.toggleAttribute('data-opening-warning', prompt === 'badOpening');
  instructions.toggleAttribute('data-defeat', result === 'lost');
  instructions.textContent = text[prompt];
  byId('remaining').textContent = pegs.length;
  byId('jump-count').textContent = jumpCount();
}
const order = mountHistoryOrder(byId('log-sort'), {
  list: byId('log'),
  onChange: () => renderMoves(labels())
});

function renderMoves(text) {
  const log = byId('log');
  const opening = hasOpening() && game.moves[0];
  const jumps = opening ? game.moves.slice(1) : game.moves;
  byId('empty-log').hidden = Boolean(game.moves.length);
  order.update(jumps.length, preferences.language);
  log.hidden = !game.moves.length;
  log.replaceChildren();
  if (opening) {
    const start = document.createElement('li');
    start.dataset.gcHistoryAnchor = '0';
    start.className = 'log-opening';
    start.innerHTML = '<span></span><b class="log-hole"></b><span></span><b></b>';
    start.children[0].textContent = text.removedPeg;
    start.children[1].textContent = numberFor(game, opening[1]);
    start.children[2].textContent = text.jumps;
    start.children[3].textContent = jumps.length;
    log.append(start);
  }
  for (let offset = 0; offset < jumps.length; offset++) {
    const i = order.index(offset) + 1;
    const [from, to] = jumps[i-1].map(id => numberFor(game, id));
    const row = document.createElement('li');
    row.className = 'log-jump';
    row.dataset.gcHistoryAnchor = i;
    if (i === jumps.length) row.setAttribute('aria-current', 'step');
    row.setAttribute('aria-label', text.jumpLabel.replace('{n}', i).replace('{from}', from).replace('{to}', to));
    row.innerHTML = '<span class="log-index" dir="ltr"></span><span class="log-path" dir="ltr">' +
      '<b class="log-hole"></b><span class="log-arrow" aria-hidden="true">→</span><b class="log-peg"></b></span>';
    row.querySelector('.log-index').textContent = i + '.';
    row.querySelector('.log-hole').textContent = from;
    row.querySelector('.log-peg').textContent = to;
    log.append(row);
  }
}

function render() {
  const text = labels();
  root.lang = preferences.language;
  root.dir = preferences.language === 'ar' ? 'rtl' : 'ltr';
  document.title = text.title + ' · Games Chest';
  document.querySelector('meta[name="apple-mobile-web-app-title"]').content = text.title;
  const manifest = document.querySelector('link[rel="manifest"]');
  const path = preferences.language === 'pl' ? 'manifest.webmanifest' : 'manifest-' + preferences.language + '.webmanifest';
  if (manifest.getAttribute('href') !== path) manifest.href = path;
  root.dataset.theme = root.dataset.gcPalette = preferences.contrast ? 'contrast' : preferences.theme;
  if (scenicIds.includes(root.dataset.theme)) root.dataset.scenicReward = root.dataset.theme;
  else delete root.dataset.scenicReward;
  root.toggleAttribute('data-large-text', preferences.large);
  root.classList.toggle('larger', preferences.large);
  byId('language').value = preferences.language;
  byId('language').setAttribute('aria-label', text.language);
  byId('contrast').setAttribute('aria-pressed', preferences.contrast);
  byId('contrast').setAttribute('aria-label', text.highContrast);
  byId('large').checked = preferences.large;
  board.setAttribute('aria-label', text.title);
  const name = text[game.puzzle] ?? '';
  byId('puzzle-name').hidden = !name;
  byId('puzzle-name').textContent = name;
  byId('holes').setAttribute('aria-label', text[game.variant] + ' · ' + (name || (game.target.length ? text.pattern : text.single)));
  byId('help-board').textContent = [name || text.classicMode, text[game.variant]].join(' · ');
  for (const key of ['boardHelp', 'goalHelp']) byId('help-dialog').querySelector('[data-copy="' + key + '"]').hidden = Boolean(name);
  toolbar.setAttribute('aria-label', text.title);
  for (const element of document.querySelectorAll('[data-copy]')) element.textContent = text[element.dataset.copy];
  byId('fullscreen').setAttribute('aria-pressed', fullscreen);
  byId("fullscreen").setAttribute("aria-label", fullscreen ? text.exitFullscreen : text.fullscreen);
  byId("help").setAttribute("aria-label", text.help);
  byId('fullscreen').querySelector('[data-gc-toolbar-label]').textContent = fullscreen ? text.exitFullscreen : text.fullscreen;
  updateTheme(gallery.catalogue.name(preferences.theme, preferences.language), text.theme);
  byId('theme').querySelector('.gc-theme-swatch').dataset.gcPalette = gallery.catalogue.palette(preferences.theme);
  updateNewGame({ label: text.newGame, startLabel: text.repeat, optionsLabel: text.options, confirmStart: pending() });
  renderHelp({ heading: text.help, closeLabel: text.close });
  const next = themes().find(entry => !entry.available);
  renderProgress({
    language: preferences.language, primary: { kind: 'completed', count: stats.completed },
    metrics: () => [[text.attempts, stats.completed], [text.wins, stats.wins], [text.losses, stats.losses]],
    rewards: { total: scenicIds.length, unlocked: progress.unlocked.length,
      next: next && { name: next.label, ...next.reward, detail: next.reward.description } },
  });
  settings.render(preferences.language);
  settings.showSaveResult(!saveFailed, { scroll: false });
  byId('save-note').textContent = saveFailed ? text.saveError : '';
  for (const [key, button] of Object.entries(buttons)) {
    button.querySelector('[data-gc-toolbar-label]').textContent = undoRedoText(key, preferences.language);
    button.setAttribute("aria-label", undoRedoText(key, preferences.language));
  }
  renderUndoButtons(buttons, game.history, preferences.undo);
  shelf.querySelector('[data-gc-history-close]').setAttribute('aria-label', text.close);
  drawer.update('moves', () => renderMoves(text));
  refreshHeader();
  draw();
  refreshToolbar();
}
byId('language').addEventListener('change', event => changePreferences({ language: event.target.value }));
byId('contrast').addEventListener('click', () => changePreferences({ contrast: !preferences.contrast }));
byId('large').addEventListener('change', event => changePreferences({ large: event.target.checked }));
bindGamePageFullscreen(page, {
  useNative: () => false,
  onChange(active) {
    fullscreen = active;
    render();
  },
});

const { exportButton, importButton, file, status } = settings.backup;
exportButton.addEventListener('click', () => {
  try {
    const backup = GamesChestBackup.stringify(preferences, progress, schema);
    const url = URL.createObjectURL(new Blob([backup], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'peg-solitaire.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { status.textContent = labels().saveError; }
});
let imported;
const confirmRestore = GamesChestDialogWindow.mountConfirmation(byId('restore'), {
  beforeConfirm() {
    mergeProgress(progress, imported.progress);
    stats = updateRewards(progress);
    changePreferences(imported.preferences);
    status.textContent = saveFailed ? labels().saveError : labels().backupDone;
  },
});
importButton.addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const source = file.files[0];
  if (!source) return;
  try {
    if (source.size > GamesChestBackup.maxBytes) throw Error();
    imported = parseBackup(await source.text());
    if (![...standardIds, ...imported.progress.unlocked].includes(imported.preferences.theme)) throw Error();
    byId('backup-preview').textContent = labels().backupPreview.replace('{count}', Object.keys(imported.progress.results).length);
    confirmRestore({ opener: importButton, heading: labels().backupImport, closeLabel: labels().close });
  } catch (error) {
    status.textContent = labels()[({ game: 'backupGame', version: 'backupVersion' })[error.code] ?? 'backupError'];
  } finally { file.value = ''; }
});
if (legacyResults || progress.unlocked.length > previousUnlocks) save();
checkOpening();
render();
GamesChestWelcome.mount({
  game: storageKey,
  destination: byId('settings').querySelector('.settings-body'),
  getTitle: language => (copy[language] ?? copy.en).welcome,
  getContent: language => variantText(language).rules,
});

// These classic scripts insert their panels before <main>, so start them after mountGamePage.
const { pwaInstall, pwaUpdate } = byId('game-entry').dataset;
for (const url of [pwaInstall, pwaUpdate]) {
  const script = document.createElement('script');
  script.src = url;
  if (url === pwaUpdate) script.dataset.versionUrl = 'version.json';
  document.head.append(script);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    console.warn('Games Chest: could not register the service worker.');
  });
}

window.GamesChestCoins?.configure({
  sky:()=>themes().find(entry=>entry.id==='starry-sky'),
  saved:()=>JSON.parse(localStorage.getItem(storageKey+'.progress'))?.unlocked?.includes('starry-sky'),
  grant() {
    if (!progress.unlocked.includes('starry-sky')) {
      progress.unlocked.push('starry-sky');
      save();
    }
  },
  use:()=>changePreferences({theme:'starry-sky',contrast:false}),
  units:()=>labels().bases || labels().base
});
