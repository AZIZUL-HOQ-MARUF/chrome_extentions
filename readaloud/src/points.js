// Key points via Chrome's built-in on-device model (Gemini Nano). Needs a document: the Summarizer API is not available in workers.
// One sentence per section, so the number of points follows the page. The API's own key-points mode stops at about 3 (7 at most) however much text it gets.
const OPTS = {
  type: 'tldr', length: 'short', format: 'plain-text', outputLanguage: 'en',
  sharedContext: 'Study notes. Keep the specific goals, actions and technology names.',
};
const MAX_WORDS = 120; // longer sections get one point per part
const AS_IS_WORDS = 20; // already a point: summarizing it only adds padding
const jobs = new Map(); // tab id -> AbortController

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'offscreen') return;
  if (msg.cmd === 'points') summarize(msg.tab, msg.sections);
  else if (msg.cmd === 'points-stop') jobs.get(msg.tab)?.abort();
});

const count = (s) => s.match(/\S+/g)?.length || 0;

// Cuts a long section into roughly equal parts at line and sentence ends. Only the first part keeps the title.
function split({ title, text }) {
  const size = count(text) / Math.ceil(count(text) / MAX_WORDS);
  const parts = [''];
  for (const s of text.split(/(?<=\n|[.!?]\s)/)) {
    if (parts.at(-1) && count(parts.at(-1)) + count(s) / 2 > size) parts.push('');
    parts[parts.length - 1] += s;
  }
  return parts.map((p, i) => ({ title: i ? '' : title, text: p, input: title ? title + '\n' + p : p }));
}

async function summarize(tab, sections) {
  jobs.get(tab)?.abort();
  const job = new AbortController();
  const { signal } = job;
  jobs.set(tab, job);
  const emit = (state, more) => { if (!signal.aborted) chrome.runtime.sendMessage({ type: 'points', tab, state, ...more }).catch(() => {}); };
  let model;
  const points = [];
  try {
    const ready = 'Summarizer' in self ? await Summarizer.availability(OPTS) : 'unavailable';
    if (ready === 'unavailable') return emit('error', { note: "Chrome's on-device AI is not available on this computer." });
    // Starting the download needs a click, which this hidden page never gets: the panel does it
    if (ready !== 'available') return emit('download', { opts: OPTS });
    model = await Summarizer.create({ ...OPTS, signal });
    const parts = sections.flatMap(split);
    for (const [i, { title, text, input }] of parts.entries()) {
      const note = `Summarizing part ${i + 1} of ${parts.length}…`;
      const point = { title, text: '' };
      if (count(text) <= AS_IS_WORDS) point.text = text;
      else {
        emit('writing', { points, note });
        for await (const s of model.summarizeStreaming(input, { signal })) {
          point.text += s;
          emit('writing', { points: [...points, point], note });
        }
      }
      if (point.text.trim()) points.push(point);
    }
    if (points.length) emit('done', { points });
    else emit('error', { note: 'No key points came back. Try selecting a different part.' });
  } catch (e) {
    if (!signal.aborted) console.error(e);
    emit('error', { points, note: e.name === 'QuotaExceededError' ? 'That is too much text at once. Select a shorter part and try again.' : 'Error: ' + (e.message || e) });
  } finally {
    model?.destroy();
    if (jobs.get(tab) === job) jobs.delete(tab);
  }
}
