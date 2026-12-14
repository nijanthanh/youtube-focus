// Live: real Jev relevance probabilities for sample videos, to review the video threshold.
// Usage: node test/live/videos.mjs   (prints p per video; exits 1 if a clear case is misjudged)
import { buildClassifyRequest, callJev } from '../../src/jev.js';
import { NO } from '../../src/jev-questions.js';
import { testKey } from './key.mjs';

const topic = 'kubernetes tutorial';
// [title, channel, expectation]: 'keep' clear related, 'hide' clear unrelated, 'edge' adjacent/borderline
const rows = [
  ['Kubernetes Tutorial for Beginners [FULL COURSE in 4 Hours]', 'TechWorld with Nana', 'keep'],
  ['Docker Tutorial for Beginners', 'TechWorld with Nana', 'keep'],
  ['Helm Charts Explained', 'DevOps Toolkit', 'keep'],
  ['DevOps Tutorial for Beginners', 'TechWorld with Nana', 'edge'],
  ['AWS Tutorial for Beginners', 'freeCodeCamp', 'edge'],
  ['Linux Command Line Full Course', 'freeCodeCamp', 'edge'],
  ['System Design Explained', 'ByteByteGo', 'edge'],
  ['Python Full Course for Beginners', 'Programming with Mosh', 'hide'],
  ['Super Bowl Halftime Show Full Performance', 'NFL', 'hide'],
  ['Funny Cats Compilation 2025', 'Cat World', 'hide'],
  ['Dario Amodei: Interview on the Future of AI', 'Lex Clips', 'hide'],
  ['Learn Spanish in 10 Minutes', 'Language Hub', 'hide'],
];
const videos = rows.map(([title, channel], i) => ({ id: `v${i}`, title, channel }));
const res = await callJev(testKey(), buildClassifyRequest(topic, videos));
let bad = 0;
rows.forEach(([title, , exp], i) => {
  const p = res.answers[`v${i}`].noul;
  const hidden = p <= NO;
  const flag = exp === 'edge' ? 'edge' : (exp === 'hide') === hidden ? 'PASS' : 'FAIL';
  if (flag === 'FAIL') bad++;
  console.log(`${flag.padEnd(4)} p=${p.toFixed(2)} ${hidden ? 'HIDE' : 'keep'}  ${title}`);
});
process.exit(bad ? 1 : 0);
