// Original one-ink cutouts. Each drawing is registered around the center
// of its own bounds so increasing the tone does not move the motif.
(() => {
  'use strict';
  function cutout(name, bounds, coverage, path) {
    const [x, y, width, height] = bounds;
    const size = Math.max(width, height);
    const transform = 'scale('+(1/size)+') translate('+(-x-width/2)+' '+(-y-height/2)+')';
    return {name, coverage, markup:'<path fill="#000" fill-rule="evenodd" transform="'+transform+'" d="'+path+'"/>'};
  }
  globalThis.PlateClipArt = [
    cutout('Swallow', [2,6,61,52], .2254,
      'M2 47 Q12 38 23 30 Q13 20 10 6 Q24 13 33 25 Q39 19 46 18 Q52 17 54 22 L63 23 L54 27 Q50 33 43 34 Q37 37 31 38 Q22 47 17 58 L18 41 Z M48 21 a1.3 1.3 0 1 0 .01 0Z'),
    cutout('Oak leaf', [8.6,3.917,48.483,58.083], .4507,
      'M23 61 L27 48 Q17 51 15 46 Q14 42 19 40 Q10 39 9 34 Q7 29 15 30 Q7 24 9 20 Q12 16 20 22 Q15 14 19 11 Q23 8 29 17 Q27 6 32 4 Q39 3 39 14 Q45 6 49 9 Q54 13 46 22 Q56 17 57 23 Q58 28 47 33 Q56 32 54 38 Q52 42 42 42 Q47 44 43 48 Q38 52 32 48 L27 62 Z M29 46 Q36 31 38 17 Q35 29 27.8 45 Z'),
    cutout('House key', [4.981,12.53,57.019,37.47], .2525,
      'M24 16 A11 11 0 1 0 23 32 L44 50 L49 50 L53 46 L49 42 L52 39 L56 43 L62 37 L57 33 L54 35 L50 31 L47 34 L28 20 Q28 17 24 16 Z M17 17 A4.4 4.4 0 1 1 17 25.8 A4.4 4.4 0 1 1 17 17Z'),
    cutout('Scallop', [3.1,6.733,58.471,51.267], .5652,
      'M25 54 C16 50 5 41 4 32 Q1 25 8 22 Q7 13 15 14 Q18 7 25 11 Q31 3 37 10 Q45 5 49 14 Q58 13 57 22 Q65 25 59 36 Q53 45 39 53 L42 58 L22 58 Z M30 49 Q22 29 14 21 Q23 36 30 49 Z M31 47 Q29 23 25 15 Q26 31 31 47 Z M34 47 Q40 24 39 15 Q35 34 34 47 Z M36 49 Q51 30 52 22 Q44 37 36 49 Z'),
    cutout('Daisy', [5.014,5.003,53.507,51.71], .5067,
      'M28 22 C21 7 32 0 36 9 Q38 15 35 22 C44 7 56 14 51 22 Q47 27 40 29 C58 25 64 37 53 40 Q45 41 39 36 C52 47 45 60 37 54 Q32 50 32 41 C29 58 16 61 15 51 Q15 43 24 36 C9 44 0 34 8 28 Q15 24 24 28 C10 19 15 7 23 12 Q28 16 28 22 Z M28 31 A4.5 4.5 0 1 0 37 31 A4.5 4.5 0 1 0 28 31Z'),
    cutout('Hare', [2,4,59,53], .3699,
      'M5 43 Q4 35 13 34 Q18 25 31 26 Q38 27 43 31 Q43 26 48 22 Q39 10 42 6 Q46 4 52 19 Q50 6 54 4 Q59 8 56 21 Q61 24 61 29 L58 32 L51 32 Q51 39 44 43 L49 48 L57 49 Q59 51 53 52 L44 52 L36 45 Q30 49 21 49 L16 53 L24 54 Q26 57 19 57 L9 56 Q6 54 10 48 Q3 51 2 47 Q2 44 5 43 Z M55 25 a1.25 1.25 0 1 0 .01 0Z')
  ];
})();
