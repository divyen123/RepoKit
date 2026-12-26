// A page for the Bug Reporter with one mistake to see and one to trip over: the price runs out of its box, and paying
// fails. The marks on the parts say where their code is, the way Vue, Astro and inspector plugins write them.

const STYLE = `
:root { font: 16px/1.5 "Segoe UI", system-ui, sans-serif; color: #16293a; } * { box-sizing: border-box; } body { margin: 0; background: #edf3f6; } main { max-width: 620px; margin: 0 auto; padding: 34px 20px 60px; }
h1 { margin: 0 0 18px; font-size: 28px; letter-spacing: -0.02em; } h2 { margin: 0; font-size: 18px; } p { margin: 4px 0 0; color: #51606f; } .card { padding: 20px; border-radius: 14px; background: #fff; }
.stay { display: flex; align-items: center; gap: 16px; } .stay > div:first-child { width: 96px; height: 72px; flex: none; border-radius: 10px; background: linear-gradient(#8fc4d4 60%, #2b7f98 60%); }
.sum { display: flex; width: 210px; align-items: center; justify-content: space-between; gap: 10px; margin-top: 20px; padding: 10px 14px; border: 1px solid #d3dfe6; border-radius: 10px; } .sum > span:first-child { flex-shrink: 0; } .price { flex-shrink: 0; font-size: 24px; font-weight: 700; white-space: nowrap; }
.actions { display: flex; gap: 10px; margin-top: 22px; } button { padding: 11px 18px; border: 0; border-radius: 8px; background: #1d6377; color: #fff; font: inherit; font-weight: 600; cursor: pointer; } button.quiet { background: #e3ecf1; color: #16293a; } button:focus-visible { outline: 3px solid #7fc4d8; }`;

const SERVER = `
window.fetch = async (input) => { await new Promise((done) => setTimeout(done, 120)); return new Response(JSON.stringify({ error: 'Room 7 has no price for 14 July' }), { status: 500, headers: { 'content-type': 'application/json' } }); };`;

const SCRIPT = `
document.getElementById('pay').addEventListener('click', async () => {
  const res = await fetch('https://harbor.example/api/pay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: 7, nights: 3, cardNumber: '4242424242424242' }) });
  const paid = await res.json();
  document.getElementById('said').textContent = 'Paid. Your number is ' + paid.booking.number + '.';
});`;

const mark = (file, line, component) => `data-source-loc="src/${file}:${line}" data-component="${component}"`;

export const bugExample = (helper) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Harbor House, your stay</title><style>${STYLE}</style><script>${SERVER}</script>${helper}</head><body><main ${mark('pages/Stay.vue', 4, 'Stay')}><h1 ${mark('pages/Stay.vue', 5, 'Stay')}>Your stay</h1><section class="card" ${mark('parts/StayCard.vue', 3, 'StayCard')}><div class="stay"><div></div><div><h2 ${mark('parts/StayCard.vue', 6, 'StayCard')}>Lighthouse Room</h2><p>12 to 15 July, 2 adults</p></div></div><div class="sum" ${mark('parts/PriceSum.vue', 2, 'PriceSum')}><span>Three nights</span><span class="price" ${mark('parts/PriceSum.vue', 4, 'PriceSum')}>€ 1,398.00</span></div><div class="actions"><button id="pay" type="button" ${mark('parts/PayButton.vue', 8, 'PayButton')}>Pay now</button><button class="quiet" type="button" ${mark('parts/StayCard.vue', 14, 'StayCard')}>Change dates</button></div><p id="said"></p></section></main><script>${SCRIPT}</script></body></html>`;
