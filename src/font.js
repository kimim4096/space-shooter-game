// Tiny 5-row pixel font, so text stays as crisp as the sprites.
const GLYPHS = {
  A: '.#./#.#/###/#.#/#.#', B: '##./#.#/##./#.#/##.', C: '.##/#../#../#../.##',
  D: '##./#.#/#.#/#.#/##.', E: '###/#../##./#../###', F: '###/#../##./#../#..',
  G: '.###/#.../#.##/#..#/.###', H: '#.#/#.#/###/#.#/#.#', I: '#/#/#/#/#',
  J: '..#/..#/..#/#.#/.#.', K: '#.#/#.#/##./#.#/#.#', L: '#../#../#../#../###',
  M: '#...#/##.##/#.#.#/#...#/#...#', N: '#..#/##.#/#.##/#..#/#..#',
  O: '.##./#..#/#..#/#..#/.##.', P: '##./#.#/##./#../#..', Q: '.##./#..#/#..#/#.#./.#.#',
  R: '##./#.#/##./#.#/#.#', S: '.##/#../.#./..#/##.', T: '###/.#./.#./.#./.#.',
  U: '#.#/#.#/#.#/#.#/###', V: '#.#/#.#/#.#/#.#/.#.', W: '#...#/#...#/#.#.#/##.##/#...#',
  X: '#.#/#.#/.#./#.#/#.#', Y: '#.#/#.#/.#./.#./.#.', Z: '###/..#/.#./#../###',
  0: '###/#.#/#.#/#.#/###', 1: '.#./##./.#./.#./###', 2: '###/..#/###/#../###',
  3: '###/..#/.##/..#/###', 4: '#.#/#.#/###/..#/..#', 5: '###/#../###/..#/###',
  6: '###/#../###/#.#/###', 7: '###/..#/..#/.#./.#.', 8: '###/#.#/###/#.#/###',
  9: '###/#.#/###/..#/###', ' ': '../../../../..', '-': '.../.../###/.../...',
  '+': '.../.#./###/.#./...', '!': '#/#/#/./#', '.': '././././#', ':': './#/./#/.', '/': '..#/..#/.#./#../#..',
};

const FONT = {};
for (const [ch, src] of Object.entries(GLYPHS)) {
  const rows = src.split('/');
  // '/' separates rows, so every glyph must be exactly five rows tall.
  FONT[ch] = { w: rows[0].length, rows };
}

function textWidth(str, scale = 1) {
  let w = 0;
  for (const ch of str) w += ((FONT[ch] || FONT[' ']).w + 1) * scale;
  return w - scale;
}

// align: 0 = left, 0.5 = centre, 1 = right
function drawText(ctx, str, x, y, color = '#fff', scale = 1, align = 0, shadow = '#020818') {
  str = String(str).toUpperCase();
  x = Math.round(x - textWidth(str, scale) * align);
  y = Math.round(y);
  const passes = shadow ? [[shadow, scale], [color, 0]] : [[color, 0]];
  for (const [fill, off] of passes) {
    ctx.fillStyle = fill;
    let cx = x;
    for (const ch of str) {
      const g = FONT[ch] || FONT[' '];
      g.rows.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
          if (row[c] === '#') ctx.fillRect(cx + c * scale, y + r * scale + off, scale, scale);
        }
      });
      cx += (g.w + 1) * scale;
    }
  }
}
