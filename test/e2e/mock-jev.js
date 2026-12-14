// Mock of the TypeSafe API, used to test the extension offline.
// Rule: topics containing "kubernetes" are valid; videos whose title contains "kubernetes"/"docker" are related.
export function mockJevResponse(body) {
  const answers = {};
  for (const [id] of Object.entries(body.questions)) {
    if (id === 'valid') {
      answers.valid = { type: 'noul', noul: /kubernetes/i.test(body.state.topic) ? 0.94 : /maybe/i.test(body.state.topic) ? 0.5 : 0.05 };
    } else {
      const t = body.questions[id].instructions.video.title;
      answers[id] = { type: 'noul', noul: /kubernetes|docker|k8s/i.test(t) ? 0.9 : /meh/i.test(t) ? 0.5 : 0.1 };
    }
  }
  return { answers };
}
