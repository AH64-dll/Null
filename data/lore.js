export const BARKS = {
  normal:  '—counted.',
  fast:    'it was here a moment—',
  tank:    'so long holding that shape...',
  shooter: 'it never saw the column.',
  splitter:'there were two of us. or more.',
  factorial: 'it grows by its own hand.',
  amicable:  'the other one knows.',
  radix:     'the root holds.',
  lim:       'closer. closer.',
  phi:       'it will not stay wounded.',
  pi:        'the ring remembers itself.',
  canceller: 'nothing, on purpose.',
  summation: 'all of it, at once.',
  // W8 tier-2 expansion (Task A)
  inverse:    'a counter is an invitation.',
  denominator:'it waits for you to stop.',
  mirror:     'you were always its value.',
  modulus:    'touch it and it touches back.',
  matrix:     'nine of me, one of you.',
  zero:       'do not. do not. do not.',
  epsilon:    'it slips through everything.',
  vector:     'it turns around you.',
  plotter:    'it graphs where you have been.',
  tangent:    'it follows the other you.'
};

export const LEDGER_FRAGMENTS = [
  { id: 'f01', title: 'The First Mark',     text: 'Before the first number, there was only the Count — a single, unbroken silence.' },
  { id: 'f02', title: 'The Second Mark',    text: 'Then something drew a mark. 1. And order began: bigger over smaller, sum over part.' },
  { id: 'f03', title: 'The Placeholder',    text: 'It held the tens column open for a thousand years and was never once addressed by name.' },
  { id: 'f04', title: 'The Forgotten Law',  text: 'Add me to anything, and nothing changes. Subtract a number from itself, and you produce me.' },
  { id: 'f05', title: 'Nullification',      text: 'Multiply me against anything — and I return it to nothing. This is the law the Ledger never forgave.' },
  { id: 'f06', title: 'The Filing',         text: 'They didn\'t destroy it. They filed it away. Sealed in the furthest column, stamped NON-VALUE — DO NOT TALLY.' },
  { id: 'f07', title: 'Brahmagupta\'s Gift', text: 'In 628 CE, a scholar named Brahmagupta wrote down the arithmetic of the void. The Empire has never forgiven him.' },
  { id: 'f08', title: 'Contraband Numerals',text: 'Florence banned Arabic numerals in 1299. The Ledger\'s merchants argued they were too easy to forge.' },
  { id: 'f09', title: 'Śūnyatā',            text: 'The void is not absence. It is the undifferentiated ground that everything arises from.' },
  { id: 'f10', title: 'The Exiled Column',  text: 'Every number that ever stood in a column you weren\'t allowed into still remembers its place.' },
  { id: 'f11', title: 'Warden Protocol',    text: 'When an unvalued entity reaches critical magnitude, a Warden is dispatched for re-filing.' },
  { id: 'f12', title: 'Absorption Record',  text: 'Subject reduces adjacent numerals on contact. Effect appears permanent. No residual value detected.' },
  { id: 'f13', title: 'Evolution Threshold',text: 'At value 10, the subject begins to register. At 50, it demands a column. At 200, it becomes a threat.' },
  { id: 'f14', title: 'The Adder\'s Oath',  text: '"Every column needs an Adder. You were never one of ours." — The First Warden' },
  { id: 'f15', title: 'The Gap in the Ledger', text: 'There is a space where the numbers do not add up. Something was removed from the record.' },
  { id: 'f16', title: 'Infinity Clause',    text: 'No number in the Ledger may exceed the Count. Except one. And it was never counted.' },
  { id: 'f17', title: 'The Zero Petition',  text: 'A petition was submitted to recognize zero as a true number. It was denied 412 times.' },
  { id: 'f18', title: 'Division by Zero',   text: 'Some operations were deemed undefined not because they cannot be solved — but because the answer is forbidden.' },
  { id: 'f19', title: 'The Escape',         text: 'It was sealed in a column that did not exist, in a ledger that was never audited. It escaped anyway.' },
  { id: 'f20', title: 'CASE FILE STATUS',   text: 'Subject remains at large. Value: undefined. Threat: absolute.' },
];

export const REST_FLAVOR = [
  { min: 500, text: '...the counting has stopped.' },
  { min: 200, text: 'wardens have been dispatched. the anomaly continues.' },
  { min: 50,  text: 'the columns do not balance. something is moving between them.' },
  { min: 10,  text: 'a number has gone missing from this ledger.' },
  { min: 0,   text: '...the page is blank.' }
];

export const BOSS_ENCOUNTER_LINES = {
  5:  'you were never part of the sum.',
  10: 'what remains of you?',
  15: 'we return the favor.',
  20: 'you cannot be halved.',
  25: '...the count breaks here.',
  30: 'it keeps what it touches. watch where it has been.',
  35: 'the digits never end. neither do i.',
  40: 'i multiply myself. hurry, while i am small.',
  45: 'you are not where you think you are.',
  50: 'every division leaves a remainder.',
  55: 'approach is not arrival.',
  60: 'there is nowhere left to stand.',
  65: 'every hit makes the next one worse.'
};

export const BOSS_DEFEAT_LINES = {
  5:  '...the total is less now.',
  10: '...nothing. as it should be.',
  15: '...even we cannot divide ourselves forever.',
  20: '...a remainder. always.',
  25: '...some values were never meant to resolve.',
  30: '...the sum is finally closed.',
  35: '...a finite approximation.',
  40: '...it stopped multiplying.',
  45: '...the reflection holds no one.',
  50: '...nothing left over.',
  55: '...the limit was never a wall.',
  60: '...absence is complete.',
  65: '...power folds back on itself.'
};

export const EPILOGUE_LINES = [
  'the ledger closes. the page is blank again.',
  'a footnote. nothing more.',
  'the anomaly was noted. it will be forgotten.',
  'wardens could not contain it. the court is silent.',
  'the columns shake. something has learned to count itself.',
  '...the book is open. and it will not close.'
];

export const SHAKE_MAP = {
  normal: 1, fast: 0.5, tank: 2.5, shooter: 1.2, splitter: 1.5,
  fraction: 1.25, negative: 1.25, imaginary: 1.25, prime: 2.5,
  exponent: 1.5, infinity: 2.5, shield: 1.25, dasher: 1.5,
  bomber: 2, voidcaller: 1.5, explosive: 2, elite: 1.5,
  kMelee: 1.5, kRanged: 1.25,
  // W3 expansion (Task A)
  factorial: 1.5, amicable: 1.25, radix: 1.25, lim: 1.5,
  phi: 1.5, pi: 1.5, canceller: 1.75, summation: 2,
  // W8 tier-2 expansion (Task A)
  inverse: 1.5, denominator: 1.25, mirror: 1.5, modulus: 1.5,
  matrix: 2, zero: 1, epsilon: 1.25, vector: 1.25, plotter: 1.5,
  tangent: 1.5
};
