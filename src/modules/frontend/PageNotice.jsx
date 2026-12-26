import { usePage } from '../../context/PageContext.js';

/** Says what is being looked at when it is not the user's own page, or not all of it. */
export default function PageNotice() {
  const { page, isExample, pickPage } = usePage();
  if (isExample) return <div className="rk-fe-notice"><p>This is an example page with mistakes in it. Open your own page to check it. Nothing leaves your browser.</p><button type="button" className="rk-dna-button" onClick={pickPage}>Open your page</button></div>;
  const notes = [];
  if (page.missing.length) notes.push(`${page.missing.length === 1 ? '1 picture, font or style' : `${page.missing.length} pictures, fonts or styles`} could not be copied: ${page.missing.slice(0, 3).map((name) => name.split('/').pop().split('?')[0] || name).join(', ')}${page.missing.length > 3 ? '…' : ''}`);
  if (page.shadow) notes.push(`${page.shadow} web component${page.shadow === 1 ? ' is' : 's are'} shown without ${page.shadow === 1 ? 'its' : 'their'} inside`);
  return notes.length ? <div className="rk-fe-notice"><p>{notes.join('. ')}.</p></div> : null;
}
