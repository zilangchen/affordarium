/* Navigation's time budget for the high basket. One calculation, used by the budget control on the Navigation page
 * (finals.js) and by the Decide view of the Overview (scenes.js), so the two pages cannot disagree. */
globalThis.R6Budget = {
  /* The figures of starting position 1, as the budget control on field.html carries them (a test compares the two). */
  first:{position:[.115,.75], budget:35966, choices:"LHHH", clocks:[35,40,45,55]},
  /* secondsLeft: the time on the match clock; budget: what the high basket needs from this position, in ms;
     choices: the recorded choice for each clock ("H" high, "L" low); index: which clock. All results in ms. */
  decide(secondsLeft, budget, choices, index) {
    const left = secondsLeft*1000-60;            // the recorded action was chosen 60 ms after each test started
    return {left, budget, high:choices[index]==="H", difference:Math.abs(left-budget)};
  },
  seconds:ms => (ms/1000).toFixed(3),
};
