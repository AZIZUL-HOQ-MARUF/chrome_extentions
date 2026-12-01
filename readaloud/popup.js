const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);

// Kokoro English voices (quality grade from the model card; af_heart is the best)
const VOICES = [
  ['af_heart', 'Heart – US female (best)'], ['af_bella', 'Bella – US female'], ['af_nicole', 'Nicole – US female'],
  ['am_michael', 'Michael – US male'], ['am_fenrir', 'Fenrir – US male'], ['am_puck', 'Puck – US male'],
  ['bf_emma', 'Emma – UK female'], ['bm_george', 'George – UK male'],
];

async function init() {
  const s = await chrome.storage.local.get({ voice: 'af_heart', speed: 1 });
  $('voice').innerHTML = VOICES.map(([id, name]) => `<option value="${id}">${name}</option>`).join('');
  $('voice').value = s.voice;
  $('speed').value = s.speed;
  $('speedV').textContent = s.speed + '×';

  $('voice').onchange = () => send({ cmd: 'voice', voice: $('voice').value });
  $('speed').oninput = () => { $('speedV').textContent = $('speed').value + '×'; send({ cmd: 'speed', speed: +$('speed').value }); };
  $('read').onclick = async () => { const r = await send({ cmd: 'read-selection' }); $('status').textContent = r.found ? '' : 'No text selected on this page.'; };
  $('test').onclick = () => send({ cmd: 'speak', text: 'This is how your selected voice sounds. Pleasant, clear, and easy to follow.' });
}
init();
