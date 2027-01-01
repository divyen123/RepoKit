import {
  Archive, BookmarkPlus, BookOpen, CodeXml, Copy, Folder, Library, MonitorSmartphone, Pencil, Search, Star, Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { collectionsOf, filterItems, KINDS, presetName } from '../../../core/assets/library/items.js';
import Thumbnail from './Thumbnail.jsx';

const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const defaults = { collection: null, favourites: false, query: '', kind: '', sort: 'recent' };

function Tile({ item, choose, busy }) {
  const { name, kind, favourite, collection, updated } = item;
  const code = kind === 'component' || kind === 'tokens';
  const action = (label, id, Icon) => (
    <button type="button" title={label} className="rk-ws-icon-btn" aria-label={label} disabled={busy} onClick={() => choose(id, item)}>
      <Icon aria-hidden="true" />
    </button>
  );
  return (
    <article className="rk-lib-tile" aria-label={name}>
      <Thumbnail item={item} />
      <div className="rk-lib-info">
        <h4><button type="button" aria-label={'Open ' + name} title={name} disabled={busy} onClick={() => choose('open', item)}>{name}</button></h4>
        <button type="button" className="rk-ws-icon-btn" aria-label="Favourite" title={favourite ? 'Remove favourite' : 'Add to favourites'}
          aria-pressed={favourite} disabled={busy} onClick={() => choose('star', item)}>
          <Star aria-hidden="true" fill={favourite ? 'currentColor' : 'none'} />
        </button>
        <small>{kind === 'component' ? presetName(item) : KINDS[kind]}{collection && ' · ' + collection}</small>
      </div>
      <footer>
        <span>{date.format(updated)}</span>
        {kind === 'component' && action('Test & use', 'test', MonitorSmartphone)}
        {code && action('Code & export', 'code', CodeXml)}
        {action('Download code ZIP', 'download', Archive)}
        {action('Edit details', 'edit', Pencil)}
        {action('Duplicate', 'duplicate', Copy)}
        {action('Delete', 'delete', Trash2)}
      </footer>
    </article>
  );
}

function EmptyLibrary({ visit }) {
  return (
    <section className="rk-lib-empty">
      <BookmarkPlus aria-hidden="true" />
      <h3>Keep your designs together</h3>
      <p>Choose <b>Save to library</b> in Components, Tokens or Tuner. Give your design a name and an optional collection to find it here.</p>
      <div className="rk-fe-tools">
        <button type="button" className="rk-cta rk-ws-btn" onClick={() => visit('components')}>Choose a component</button>
        <button type="button" className="rk-dna-button" onClick={() => visit('tuner')}>Open Tuner</button>
        <button type="button" className="rk-dna-button" onClick={() => visit('tokens')}>Design a theme</button>
      </div>
      <small>Saved only in this browser. Clearing site data removes your library.</small>
    </section>
  );
}

export default function LibraryList({ items, visit, choose, busy }) {
  const [options, setOptions] = useState(defaults), [limit, setLimit] = useState(24);
  if (!items.length) return <EmptyLibrary visit={visit} />;
  const folders = collectionsOf(items), unfiled = items.filter((item) => !item.collection).length;
  const folder = options.collection;
  const collection = folders.includes(folder) || (folder === '' && unfiled) ? folder : null;
  const visible = filterItems(items, { ...options, collection });
  const title = options.favourites ? 'Favourites' : collection ?? 'All items';
  function filter(patch) {
    setOptions({ ...options, collection, ...patch });
    setLimit(24);
  }
  function group(name, folder, count, Icon = Folder, favourites = false) {
    return (
      <button key={folder === null ? name : 'folder-' + folder} type="button"
        aria-current={options.favourites === favourites && collection === folder ? 'true' : undefined}
        onClick={() => filter({ collection: folder, favourites })}>
        <Icon aria-hidden="true" /><span>{name}</span><small>{count}</small>
      </button>
    );
  }
  return (
    <div className="rk-lib-grid">
      <nav className="rk-lib-side rk-scroll" aria-label="My collections">
        <h3><Library aria-hidden="true" /> My Library</h3>
        {group('All items', null, items.length, BookOpen)}
        {group('Favourites', null, items.filter((item) => item.favourite).length, Star, true)}
        <h4>Collections</h4>
        {folders.map((name) => group(name, name, items.filter((item) => item.collection === name).length))}
        {unfiled > 0 && group('Unfiled', '', unfiled)}
        <p>Saved in this browser. Clearing site data removes your library.</p>
      </nav>
      <section className="rk-lib-results rk-scroll" aria-label="Saved designs">
        <header>
          <h3>{title || 'Unfiled'} <small>{visible.length}</small></h3>
          <div className="rk-fe-tools">
            <label><Search aria-hidden="true" />
              <input className="rk-ws-input" type="search" aria-label="Search library" placeholder="Search library"
                value={options.query} onChange={(e) => filter({ query: e.target.value })} />
            </label>
            <select className="rk-ws-input" aria-label="Filter by type" value={options.kind} onChange={(e) => filter({ kind: e.target.value })}>
              <option value="">All types</option>
              {Object.entries(KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <select className="rk-ws-input" aria-label="Sort library" value={options.sort} onChange={(e) => filter({ sort: e.target.value })}>
              <option value="recent">Recent first</option>
              <option value="name">Name A–Z</option>
            </select>
            <button type="button" disabled={busy || !visible.length} className="rk-dna-button"
              onClick={() => choose('download', visible)} title="Download code for all matching designs">
              <Archive aria-hidden="true" /> Export ZIP ({visible.length})
            </button>
          </div>
        </header>
        <div className="rk-lib-tiles">
          {visible.slice(0, limit).map((item) => <Tile key={item.id} item={item} choose={choose} busy={busy} />)}
        </div>
        {visible.length > limit && <button type="button" className="rk-dna-button" onClick={() => setLimit(limit + 24)}>Show more</button>}
        {!visible.length && <div className="rk-lib-empty">
          <p>No saved designs match this view.</p>
          <button type="button" className="rk-dna-button" onClick={() => filter(defaults)}>Show all items</button>
        </div>}
      </section>
    </div>
  );
}
