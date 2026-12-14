// Live: real Jev calls for topic validity. Usage: node test/live/topics.mjs
import { checkTopic, buildTopicRequest, callJev } from '../../src/jev.js';
import { testKey } from './key.mjs';

const key = testKey();
const cases = [
  ['kubernetes tutorial', true], ['super bowl halftime show', false],
  ['learn rust programming', true], ['react hooks tutorial', true], ['calculus integration lessons', true],
  ['funny cat videos', false], ['celebrity gossip', false], ['nba highlights', false], ["gaming let's play", false],
  ['guitar lessons', null], ['cooking', null], ['stock market analysis course', null],
];
let bad = 0;
for (const [topic, expected] of cases) {
  const res = await callJev(key, buildTopicRequest(topic));
  const p = res.answers.valid.noul;
  const valid = await checkTopic(key, topic);
  // `valid` is a verdict: 'valid' | 'invalid' | 'unclear'. Unclear counts as a miss for clear cases.
  const flag = expected === null ? 'edge' : valid === (expected ? 'valid' : 'invalid') ? 'PASS' : 'FAIL';
  if (flag === 'FAIL') bad++;
  console.log(`${flag.padEnd(4)} p=${p.toFixed(2)} valid=${valid} ${JSON.stringify(topic)}`);
}
process.exit(bad ? 1 : 0);
