import { boards, validVariant } from './engine.js';
import { puzzles, targetFor, validPuzzle } from './puzzles.js';
import { createUndoHistory } from './vendor/games-chest-ui/shared-undo-redo.js?v=1.49.0-504ced2603ab';

export function newMatch({ variant, target, puzzle = '' }) {
  const preset = puzzles[puzzle];
  if (preset) ({ variant, target } = preset);
  return { id: crypto.randomUUID(), puzzle, variant, target, moves: [], started: false, history: createUndoHistory() };
}

function replay(game, moves = game.moves) {
  const rules = boards[game.variant];
  if (!Array.isArray(moves) || moves.length >= rules.full.length) return null;
  let pegs = puzzles[game.puzzle]?.start ?? rules.full;
  let target = game.target;
  for (const move of moves) {
    if (!Array.isArray(move) || move.length !== 2 || rules.outcome(pegs, target)) return null;
    pegs = rules.play(pegs, ...move);
    if (!pegs) return null;
    if (move[0] === null) target = targetFor(game, moves);
  }
  return pegs;
}

export const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
export function resume(data, preferences) {
  const variant = data?.variant ?? preferences.variant;
  const rules = boards[variant];
  const puzzle = data?.puzzle ?? '';
  const match = { ...data, variant, puzzle };
  if (!validPuzzle(puzzle) || !validVariant(variant) || !validId(data?.id) ||
      !rules.validTarget(data.target)) return newMatch(preferences);
  const preset = puzzles[puzzle];
  if (preset && (preset.variant !== variant || preset.target.length !== data.target.length ||
      !preset.target.every(id => data.target.includes(id)))) return newMatch(preferences);
  if (!replay(match)) return newMatch(preferences);
  const history = createUndoHistory(data.history);
  const { past, future } = history.save();
  if (![...past, ...future].every(m => replay(match, m))) history.clear();
  return { ...match, history, started: Boolean(data.started || data.moves.length || history.canRedo) };
}

export const position = game => replay(game);
export function act(game, from, to) {
  const rules = boards[game.variant];
  const pegs = position(game);
  if (rules.outcome(pegs, targetFor(game)) || !rules.play(pegs, from, to)) return false;
  game.history.remember(game.moves);
  game.started = true;
  game.moves = game.moves.concat([[from, to]]);
  return true;
}
