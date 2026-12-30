// A small booking app for Network Chaos. It works well as long as every answer comes quickly, in order and complete.
// The server is part of the page, so nothing is sent anywhere.

const ROOMS = ['Lighthouse Room', 'Attic for Two', 'Garden Family Room', 'Lamp Room', 'Ferry Loft', 'Old Boat Shed'];

const STYLE = `
:root { --sea: #1d6377; --ink: #16293a; --line: #d3dfe6; font: 16px/1.5 "Segoe UI", system-ui, sans-serif; color: var(--ink); }
* { box-sizing: border-box; } body { margin: 0; background: #edf3f6; } main { display: grid; gap: 18px; max-width: 560px; margin: 0 auto; padding: 30px 20px 60px; }
h1 { margin: 0; font-size: 28px; letter-spacing: -0.02em; } h2 { margin: 0 0 10px; font-size: 18px; } section { padding: 18px 20px 20px; border-radius: 14px; background: #fff; }
label { display: grid; gap: 5px; font-size: 14px; font-weight: 600; } input { padding: 10px 12px; border: 1px solid #a9bcc8; border-radius: 8px; font: inherit; }
button { padding: 10px 16px; border: 0; border-radius: 8px; background: var(--sea); color: #fff; font: inherit; font-weight: 600; cursor: pointer; } button:focus-visible, input:focus-visible { outline: 3px solid #7fc4d8; }
ul { display: grid; gap: 8px; margin: 12px 0 0; padding: 0; list-style: none; } li { padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; } #weather li { min-height: 60px; } p { margin: 10px 0 0; }`;

const SCRIPT = `
const rooms = ${JSON.stringify(ROOMS)}, find = (id) => document.getElementById(id), items = (list) => list.map((text) => { const li = document.createElement('li'); li.textContent = text; return li; });
// Mistake: an old answer that comes late is shown as well.
find('q').addEventListener('input', async (event) => {
  const word = event.target.value;
  find('said').textContent = word ? 'Looking for rooms…' : '';
  if (!word) return find('found').replaceChildren();
  const res = await fetch('/api/rooms?name=' + encodeURIComponent(word)), list = await res.json();
  find('said').textContent = list.length + ' rooms for \\u201c' + word + '\\u201d';
  find('found').replaceChildren(...items(list));
});
// Mistake: nothing shows that it waits, and the rest of the page jumps.
find('load').addEventListener('click', async () => {
  const res = await fetch('/api/weather');
  if (!res.ok) {
    find('weather').replaceChildren(...items(['Could not load the weather.']));
    find('load').textContent = 'Try weather again';
    return;
  }
  find('weather').replaceChildren(...items(await res.json()));
  find('load').textContent = 'Show the weather';
});
// Mistake: nobody hears of it when the booking fails.
find('book').addEventListener('click', async () => {
  find('booked').textContent = 'Booking…';
  const res = await fetch('/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operationName: 'BookRoom', query: 'mutation BookRoom($room: ID!) { book(room: $room) { number } }', variables: { room: 7 } }) });
  const { data } = await res.json();
  find('booked').textContent = 'Booked. Your number is ' + data.book.number + '.';
});`;

const SERVER = `
window.fetch = async (input) => {
  const url = new URL(input.url || input, 'https://harbor.example'), rooms = ${JSON.stringify(ROOMS)};
  await new Promise((done) => setTimeout(done, 120));
  const answer = url.pathname === '/graphql' ? { data: { book: { number: 'H-2047' } } } : url.pathname === '/api/weather' ? ['Today: sunny, 21 degrees', 'Tomorrow: wind from the west', 'Sunday: rain in the evening'] : rooms.filter((name) => name.toLowerCase().includes((url.searchParams.get('name') || '').toLowerCase()));
  return new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } });
};`;

/** `helper` is the script tag of the helper. It has to come after the server and before the app. */
export const chaosExample = (helper) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Harbor House booking</title><base href="https://harbor.example/"><style>${STYLE}</style><script>${SERVER}</script>${helper}</head><body><main><h1>Harbor House</h1><section><h2>Find a room</h2><label>Name of the room <input id="q" autocomplete="off" placeholder="Try “lamp”"></label><p id="said"></p><ul id="found"></ul></section><section><h2>Weather on the island</h2><button id="load" type="button">Show the weather</button><ul id="weather"></ul></section><section><h2>Your stay</h2><button id="book" type="button">Book the Lamp Room</button><p id="booked"></p></section></main><script>${SCRIPT}</script></body></html>`;
