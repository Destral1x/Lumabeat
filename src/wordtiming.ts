export interface WordTimes {
  starts: number[];
  ends: number[];
}

// number of vowel groups, a rough syllable count (Latin and Cyrillic)
const syllables = (w: string) => {
  const m = w.toLowerCase().match(/[aeiouyаеёиоуыэюя]+/g);
  return Math.max(1, m ? m.length : 1);
};

// LRCLIB only gives line start times, so the time inside a line is estimated
export function wordTimes(parts: string[], start: number, gap: number): WordTimes {
  const chars = parts.reduce((a, p) => a + p.length + 1, 0);
  const dur = Math.max(0.5, Math.min(gap * 0.96, chars * 0.22 + 1.5));

  const weights = parts.map((p, i) => {
    let w = syllables(p) + 0.6;
    if (/(.)\1{2,}/i.test(p)) w *= 2.5;
    if (/[,;:\u2014\u2013-]$|\.{2,}$|\u2026$/.test(p)) w *= 1.5;
    if (i === parts.length - 1) w *= 1.8;
    return w;
  });

  const total = weights.reduce((a, b) => a + b, 0);
  const starts: number[] = [];
  const ends: number[] = [];
  let acc = 0;
  for (const w of weights) {
    starts.push(start + (acc / total) * dur);
    acc += w;
    ends.push(start + (acc / total) * dur);
  }
  return { starts, ends };
}
