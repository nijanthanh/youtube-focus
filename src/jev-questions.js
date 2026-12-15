// Everything an auditor needs to review about how the extension uses Jev: the questions,
// the thresholds, and the truth tables that turn probabilities into actions.
// Keep wording and thresholds here, not in the client (jev.js). Wording follows the TypeSafe
// agent skill: one judgment per question, state referenced by `path`, probabilities (the Noul
// value) decide, never the confidence field. Do not fit thresholds to individual test cases.

// Noul thresholds: at or above YES reads as yes, at or below NO as no, and the band between
// means the state does not settle the question.
export const YES = 0.7;
export const NO = 0.3;

// ---- Decision 1: is the topic a valid reason to open YouTube? (one call per topic) ----
//   p >= YES  -> valid:   save the topic, let YouTube load
//   p <= NO   -> invalid: "That doesn't look like focused work."
//   between   -> unclear: "Be more specific", YouTube stays blocked (the gate never fails open)
export function topicQuestions() {
  return {
    valid: {
      type: 'noul',
      instructions: 'Is `topic` something the user wants to learn, build or work on?',
      criteria: {
        true: 'The user is studying, learning a skill, or building or fixing something',
        false: 'The user wants entertainment, sports, celebrity news, gaming, or general browsing',
      },
    },
  };
}
export const topicState = (topic) => ({ topic });

export function topicVerdict(p) {
  if (p >= YES) return 'valid';
  if (p <= NO) return 'invalid';
  return 'unclear';
}

// ---- Decision 2: is a video related to the topic? (batched, one question per video) ----
//   p <= NO   -> unrelated: hide and list in the hidden-videos panel
//   otherwise -> keep visible. The unsettled band stays visible because the extension fails open.
// Each video is its own question carrying its own title and channel (question ids are not sent
// to the model). Only `topic` is shared state.
export const videoState = (topic) => ({ topic });

export function videoQuestion(v) {
  return {
    type: 'noul',
    instructions: {
      video: { title: v.title, channel: v.channel },
      question:
        'Is `video` directly or adjacently related to `topic`, so that it would help someone focused on `topic`?',
    },
  };
}

export function hideVideo(p) {
  return p <= NO;
}

// ---- Decision 3: may this video be played? (watch page, one call per video) ----
// Same question and thresholds as Decision 2, applied to the video being opened.
//   p <= NO   -> blocked: the watch page is replaced by the "not related to your topic" page
//   otherwise -> play. The unsettled band plays, and the block page offers "Watch anyway" for
//                the cases where Jev was confidently wrong.
export const blockWatch = hideVideo;
