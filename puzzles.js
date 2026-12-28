import { boards } from './engine.js';

// Positions use the stable 37-hole IDs shared by saves and the rules engine.
// A missing start means that the player removes the opening peg.
const french = (target, start = boards.french.play(boards.french.full, null, 19)) =>
  ({ variant: 'french', start, target });
const square = numbers => ({
  variant: 'english', start: boards.english.play(boards.english.full, null, 19),
  target: numbers.map(n => boards.english.full[n - 1]),
});

export const puzzles = {
  corsair: { variant: 'french', target: [] },
  cross: french([19], [6,12,17,18,19,20,21,26,32]),
  lecturer: french([1,2,3,4,8,9,15,16,19,22,23,29,30,34,35,36,37]),
  octagon: french([19], [2,4,5,6,7,8,10,11,12,13,14,16,17,18,19,20,21,22,24,25,26,27,28,30,31,32,33,34,36]),
  // Fig. 224 with an empty centre. The printed 17-peg pattern is unreachable.
  clover: french([1,3,6,9,12,15,17,18,20,21,23,26,29,32,35,37]),
  globe: french([1,2,3,4,6,8,9,12,15,16,19,22,23,26,29,30,32,34,35,36,37]),
  chalice: french([4,8,11,13,18,19,20,26,32,35,36,37]),
  letterE: french([1,2,3,5,11,18,19,20,25,31,35,36,37]),
  apostles: french([1,3,4,8,9,15,19,23,29,30,34,35,37]),
  englishSolitaire: { variant: 'english', target: [] },
  square: square([9,10,11,16,18,23,24,25]),
  smallSquare: square([9,11,23,25]),
};

export const validPuzzle = id => id === '' || (typeof id === 'string' && Object.hasOwn(puzzles, id));
export const numberFor = (game, id) => game.puzzle && game.variant === 'english'
  ? boards.english.full.indexOf(id) + 1 : id;

export function targetFor(game, moves = game.moves) {
  if (game.puzzle === 'corsair' && moves.length) return [38 - moves[0][1]];
  return game.target;
}
