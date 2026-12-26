// The website of a small guest house that the Frontend modules open with. It looks fine at first sight, but it has
// the mistakes that slip into real pages: buttons of almost the same height, a header that should stick, a menu
// behind a card, a name that is longer than its box, and a price table that is too wide for a phone.

const file = (path, content) => [path, { path, content: `${content.trim()}\n` }];

export const PAGE_EXAMPLE = {
  name: 'Harbor House',
  page: 'index.html',
  // The names of the rooms come from the database.
  links: { 'h3.room-name': 'rooms.name' },
  width: 1280,
  height: 860,
  files: Object.fromEntries([
    file('index.html', `
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Harbor House</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <div class="page">
    <header class="topbar">
      <a class="logo" href="/">Harbor House</a>
      <nav class="links">
        <a href="/rooms">Rooms</a>
        <a href="/island">The island</a>
        <button class="more" type="button">More</button>
        <div class="menu">
          <a href="/boats">Boat times</a>
          <a href="/breakfast">Breakfast</a>
          <a href="/bikes">Rent a bike</a>
          <a href="/dogs">Bring your dog</a>
        </div>
      </nav>
      <div class="actions">
        <button class="btn btn-quiet" type="button">Sign in</button>
        <button class="btn" type="button">Book a room</button>
      </div>
    </header>

    <section class="hero">
      <h1>Wake up to the harbor</h1>
      <p>Nine rooms, a long breakfast table, and a ferry that stops at the door.</p>
      <form class="search">
        <label class="field">Arrive<input type="text" name="arrive" value="12 May"></label>
        <label class="field">Leave<input type="text" name="leave" value="15 May"></label>
        <label class="field field-guests">Guests<input type="text" name="guests" value="2 adults"></label>
        <button class="btn btn-search" type="submit">Show rooms</button>
      </form>
    </section>

    <section class="rooms">
      <h2>Rooms for your dates</h2>
      <div class="cards">
        <article class="card">
          <div class="photo photo-sea"></div>
          <h3 class="room-name">Lighthouse Room</h3>
          <p class="note">Sea view, one double bed</p>
          <div class="row"><span class="price">€124</span><button class="btn" type="button">Choose</button><button class="btn btn-quiet" type="button">Photos</button></div>
        </article>
        <article class="card card-new">
          <div class="photo photo-roof"></div>
          <h3 class="room-name">Attic for Two</h3>
          <p class="note">Under the roof, with a window seat</p>
          <div class="row"><span class="price">€98</span><button class="btn" type="button">Choose</button><button class="btn btn-quiet" type="button">Photos</button></div>
        </article>
        <article class="card">
          <div class="photo photo-yard"></div>
          <h3 class="room-name">Garden Family Room</h3>
          <p class="note">Ground floor, sleeps four</p>
          <div class="row"><span class="price">€168</span><button class="btn" type="button">Choose</button><button class="btn btn-quiet" type="button">Photos</button></div>
        </article>
      </div>
    </section>

    <section class="details">
      <div class="prices">
        <h2>Prices this summer</h2>
        <table>
          <thead><tr><th>Room</th><th>May</th><th>June</th><th>July</th><th>August</th></tr></thead>
          <tbody>
            <tr><td>Lighthouse Room</td><td>€124</td><td>€139</td><td>€165</td><td>€165</td></tr>
            <tr><td>Attic for Two</td><td>€98</td><td>€109</td><td>€128</td><td>€128</td></tr>
            <tr><td>Garden Family Room</td><td>€168</td><td>€179</td><td>€210</td><td>€210</td></tr>
          </tbody>
        </table>
      </div>
      <aside class="stay">
        <h2>Your stay</h2>
        <ul class="chosen">
          <li><span>Lighthouse Room</span><button class="remove" type="button" aria-label="Remove Lighthouse Room">×</button></li>
          <li><span>Breakfast</span><button class="remove" type="button" aria-label="Remove Breakfast">×</button></li>
        </ul>
        <p class="total">€398 <button class="included" type="button">What is included?</button></p>
        <div class="tip">Three nights, breakfast and the tourist tax.</div>
        <button class="btn btn-danger" type="button">Cancel booking</button>
      </aside>
    </section>

    <footer class="foot">Harbor House, Pier 4. Open from April to October.</footer>
  </div>
  <div class="call">Call us: 0123 456</div>
  <div class="offer">Stay four nights, pay three.</div>
</body>
</html>`),
    file('styles.css', `
:root {
  --ink: #17324d;
  --sea: #1f6f8b;
  --mist: #edf3f5;
  --line: #c9d8dd;
}

* { box-sizing: border-box; }
body { margin: 0; background: var(--mist); color: var(--ink); font: 16px/1.5 "Avenir Next", "Segoe UI", system-ui, sans-serif; }
h1, h2, h3, p, ul { margin: 0; padding: 0; }
button, input { font: inherit; }

/* Keeps the wide photos from making the page scroll sideways. */
.page { overflow-x: hidden; }

.topbar {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 28px;
  padding: 14px 40px;
  border-bottom: 1px solid var(--line);
  background: #fff;
}
.logo { color: var(--ink); font-size: 21px; font-weight: 700; text-decoration: none; }
.links { position: relative; display: flex; flex: 1; align-items: center; gap: 20px; }
.links > a { color: var(--ink); text-decoration: none; }
.more { padding: 0; border: 0; background: none; color: var(--sea); cursor: pointer; }
.menu {
  position: absolute;
  top: 48px;
  left: 150px;
  z-index: 50;
  display: grid;
  gap: 10px;
  width: 190px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #fff;
}
.menu a { color: var(--ink); text-decoration: none; }
.actions { display: flex; align-items: center; gap: 8px; }

.btn-danger { border-color: #a8324a; background: #a8324a; }
.btn {
  height: 38px;
  padding: 0 16px;
  border: 1px solid var(--sea);
  border-radius: 8px;
  background: var(--sea);
  color: #fff;
  white-space: nowrap;
  cursor: pointer;
}
.btn-quiet { height: 36px; background: transparent; color: var(--sea); }

.hero { position: relative; z-index: 2; padding: 72px 40px 56px; background: linear-gradient(170deg, #bfdfe8, #e6f2dc); }
.hero h1 { font-size: 46px; line-height: 1.1; }
.hero > p { margin-top: 10px; font-size: 18px; }
.search { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 14px; margin-top: 28px; padding: 18px; border-radius: 14px; background: #fff; }
.field { display: grid; gap: 4px; flex: 1 1 150px; font-size: 14px; }
.field input { height: 40px; padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; background: #fff; color: var(--ink); }
.field-guests input { border-radius: 6px; }
.btn-search { height: 40px; }

.rooms { padding: 44px 40px 0; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 22px; margin-top: 18px; }
.card { padding: 14px; border: 1px solid var(--line); border-radius: 14px; background: #fff; }
.card-new { border-radius: 12px; }
.photo { height: 150px; border-radius: 9px; }
.photo-sea { background: linear-gradient(#8fc1d4 55%, #2f7f99 55%); }
.photo-roof { background: linear-gradient(150deg, #f7d774 50%, #3f5f8a 50%); }
.photo-yard { background: linear-gradient(#bcd8a8 60%, #5f8f55 60%); }
.room-name { width: 176px; margin-top: 12px; overflow: hidden; font-size: 18px; text-overflow: ellipsis; white-space: nowrap; }
.note { font-size: 14px; }
.row { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
.price { flex: 1; font-size: 20px; font-weight: 700; }

.details { display: grid; grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr); gap: 32px; padding: 44px 40px; }
.prices table { width: 100%; min-width: 620px; margin-top: 14px; border-collapse: collapse; background: #fff; }
.prices th, .prices td { padding: 10px 14px; border: 1px solid var(--line); text-align: left; }
.stay { padding: 18px; border: 1px solid var(--line); border-radius: 14px; background: #fff; }
.chosen { margin: 10px 0; list-style: none; }
.chosen li { display: flex; align-items: center; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid var(--line); }
.remove { width: 18px; height: 18px; padding: 0; border: 0; border-radius: 50%; background: var(--line); line-height: 1; cursor: pointer; }
.total { margin: 12px 0; font-size: 22px; font-weight: 700; }
.included { anchor-name: --included; padding: 0; border: 0; background: none; color: var(--sea); font-size: 14px; text-decoration: underline; cursor: pointer; }
.tip { position: absolute; position-anchor: --included; position-area: right; width: 180px; padding: 10px; border-radius: 8px; background: var(--ink); color: #fff; font-size: 13px; }

.foot { padding: 22px 40px 90px; border-top: 1px solid var(--line); font-size: 14px; }
.call { position: fixed; right: 0; bottom: 0; padding: 12px 18px; border-radius: 12px 0 0 0; background: var(--ink); color: #fff; font-size: 14px; }
.offer { position: fixed; bottom: 0; left: 0; padding: 12px 18px; border-radius: 0 12px 0 0; background: #f7d774; font-size: 14px; }

@media (max-width: 700px) {
  .topbar { flex-wrap: wrap; gap: 10px 16px; padding: 12px 18px; }
  .menu { display: none; }
  .hero { padding: 40px 18px; }
  .hero h1 { font-size: 34px; }
  .rooms, .details { padding-inline: 18px; }
  .details { grid-template-columns: minmax(0, 1fr); }
  .offer { right: 0; border-radius: 0; }
}`),
    file('db/schema.sql', `
CREATE TABLE rooms (
  id serial PRIMARY KEY,
  name varchar(80) NOT NULL,
  note varchar(160),
  sleeps int NOT NULL CHECK (sleeps BETWEEN 1 AND 8),
  price_cents int NOT NULL
);

CREATE TABLE bookings (
  id serial PRIMARY KEY,
  room_id int NOT NULL REFERENCES rooms(id),
  guest_name varchar(120) NOT NULL,
  email varchar(254) NOT NULL,
  phone varchar(30),
  arrives_on date NOT NULL,
  leaves_on date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'cancelled')),
  wishes text,
  wants_breakfast boolean NOT NULL DEFAULT true
);`),
  ]),
};
