// The library contains data only. Each entry picks a layout as well as a colour treatment.
export const TYPES = {
  button: 'Buttons', card: 'Cards', input: 'Inputs', toggle: 'Toggles',
  loader: 'Loaders', badge: 'Badges', tooltip: 'Tooltips', progress: 'Progress bars',
  tabs: 'Navigation tabs', accordion: 'Accordions', pricing: 'Pricing cards', toast: 'Notifications',
};
export const STATES = ['default', 'hover', 'active', 'focus', 'disabled', 'loading', 'error', 'success'];
export const title = (s) => s[0].toUpperCase() + s.slice(1);
export const MOTIONS = ['None', 'Lift', 'Press', 'Glow', 'Pulse', 'Shake', 'Float'];
export const ICONS = {
  Arrow: 'M4 12h16m-6-6 6 6-6 6',
  Plus: 'M12 5v14M5 12h14',
  Check: 'm4 12 5 5L20 6',
  Sparkle: 'M12 2c1 7 3 9 10 10-7 1-9 3-10 10-1-7-3-9-10-10 7-1 9-3 10-10Z',
  Download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  Heart: 'M12 21 3.8 13C-3 5 8 0 12 7 16 0 27 5 20.2 13Z',
  Search: 'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 5 6',
  Mail: 'M3 5h18v14H3ZM3 6l9 7 9-7',
  Bell: 'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3Zm5 10a2.5 2.5 0 0 0 4 0',
  Info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6m0-10v.5',
  Close: 'M5 5l14 14M5 19 19 5',
  Bolt: 'M14 2 4 14h7l-1 8 10-12h-7Z',
  Lock: 'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 4v3',
  Moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  Chevron: 'm5 9 7 7 7-7',
  Star: 'm12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',
};
const violet = '#6346e8', teal = '#08796b', blue = '#2563eb', ink = '#192136', rose = '#bc2454', gold = '#a55a00';
const dark = { background: ink, foreground: '#ffffff', border: '#374460', accent: '#a5b4fc' };
const soft = (accent, background) => ({ accent, background, foreground: accent, border: background, shadow: 0 });
const filled = (accent) => ({ accent, foreground: '#ffffff', background: accent, borderWidth: 0 });
const entries = {
  button: [
    ['gradient', 'Gradient', 'Get started', { ...filled(violet), gradient: true, end: '#9236d5', icon: 'Arrow', radius: 14, shadow: 16 }],
    ['outline', 'Outline', 'Add project', { icon: 'Plus', foreground: blue, accent: blue, border: blue, borderWidth: 2, shadow: 0 }],
    ['pill', 'Pill', 'Save to favourites', { ...soft(rose, '#ffe4ec'), icon: 'Heart', radius: 48 }],
    ['split', 'Split icon', 'Download', { ...dark, icon: 'Download', radius: 9 }],
    ['raised', 'Raised', 'Go live', { ...filled('#f8ca44'), foreground: ink, border: ink, borderWidth: 2, icon: 'Bolt', radius: 6, shadow: 0 }],
  ],
  card: [
    ['cover', 'Landscape', 'Alpine escape', { detail: 'A weekend above the tree line.', action: 'Explore', icon: 'Arrow', art: 'Peaks' }],
    ['profile', 'Profile', 'Maya Chen', { detail: 'Product designer · London', action: 'Follow', icon: 'Plus', accent: teal, art: 'Orbit' }],
    ['metric', 'Metric', '12,480', { detail: 'Weekly visits', action: 'View report', icon: 'Arrow', ...dark, accent: '#55e6c2' }],
    ['feature', 'Feature', 'Instant sync', { detail: 'Keep your team in step across devices.', icon: 'Bolt', action: 'Enable sync', accent: blue, background: '#eff6ff' }],
    ['poster', 'Poster', 'Night sessions', { detail: 'Friday · 8 PM', action: 'Reserve', icon: 'Arrow', ...dark, art: 'Bloom', accent: '#fecaca' }],
  ],
  input: [
    ['outlined', 'Outlined', 'Email address', { detail: 'name@example.com', icon: 'Mail', inputType: 'email' }],
    ['search', 'Search', 'Search', { detail: 'Search projects', icon: 'Search', inputType: 'search', radius: 40, ...soft('#384964', '#edf1f7') }],
    ['floating', 'Floating', 'Full name', { detail: 'Alex Morgan', accent: blue, border: blue, radius: 9 }],
    ['underline', 'Underline', 'Password', { icon: 'Lock', detail: 'At least 8 characters', inputType: 'password', accent: teal, radius: 0, shadow: 0 }],
    ['prefix', 'Prefix', 'Website', { detail: 'yourdomain.com', action: 'https://', ...dark }],
  ],
  toggle: [
    ['classic', 'Classic', 'Notifications', { accent: violet, checked: true }],
    ['square', 'Square', 'Auto save', { accent: teal, checked: true, radius: 5 }],
    ['symbol', 'Icon', 'Dark mode', { ...dark, icon: 'Moon', checked: true }],
    ['thin', 'Slim', 'Sync files', { accent: blue, checked: false }],
    ['words', 'On / Off', 'Live updates', { accent: '#b84619', checked: true, radius: 24 }],
  ],
  loader: [
    ['spinner', 'Spinner', 'Loading', {}],
    ['dots', 'Dots', 'Connecting', { ...dark, accent: '#80d8ff' }],
    ['bars', 'Equalizer', 'Listening', { accent: teal }],
    ['shimmer', 'Skeleton', 'Fetching profile', { accent: blue }],
    ['orbit', 'Orbit', 'Processing', { ...dark, accent: '#ffabcf', radius: 26 }],
  ],
  badge: [
    ['status', 'Status', 'Online', { ...soft(teal, '#d1fae5'), radius: 40, motion: 'Pulse' }],
    ['tag', 'Tag', 'Featured', { ...soft(gold, '#fef3c7'), icon: 'Star', radius: 7 }],
    ['solid', 'Solid', 'New', { ...filled(violet), radius: 6, shadow: 0 }],
    ['count', 'Count', 'Updates', { ...dark, action: '12', radius: 22 }],
    ['outline', 'Verified', 'Verified', { foreground: blue, accent: blue, border: '#94baff', icon: 'Check', radius: 24, shadow: 0 }],
  ],
  tooltip: [
    ['plain', 'Classic', 'More info', { ...dark, detail: 'Changes are saved automatically.' }],
    ['key', 'Shortcut', 'Search', { detail: 'Find files', action: 'Ctrl K', icon: 'Search', side: 'Bottom' }],
    ['rich', 'Rich tip', 'Sharing', { detail: 'Only invited people can open this link.', icon: 'Lock', accent: teal }],
    ['bubble', 'Bubble', 'Help', { ...filled(violet), detail: 'Need a hand?', radius: 30, side: 'Right' }],
    ['hint', 'Hint', 'Tip', { detail: 'Drag to reorder.', icon: 'Sparkle', ...soft(gold, '#fef3c7'), side: 'Left' }],
  ],
  progress: [
    ['bar', 'Linear', 'Uploading', { accent: blue, value: 68 }],
    ['ring', 'Circular', 'Completed', { accent: violet, value: 75 }],
    ['segments', 'Segments', 'Setup', { accent: teal, value: 60 }],
    ['stripes', 'Striped', 'Installing', { ...dark, accent: '#70e1cb', value: 46 }],
    ['meter', 'Meter', 'Storage used', { accent: rose, value: 83, thickness: 22 }],
  ],
  tabs: [
    ['segment', 'Segmented', 'Workspace', { items: 'Overview\nActivity\nSettings' }],
    ['underline', 'Underline', 'Account', { items: 'Profile\nBilling\nTeam', accent: blue, radius: 0, shadow: 0 }],
    ['pills', 'Pills', 'Projects', { items: 'All\nActive\nArchived', radius: 32, accent: teal }],
    ['boxed', 'Boxed', 'Pricing', { items: 'Monthly\nAnnual', ...dark }],
    ['rail', 'Side rail', 'Settings', { items: 'Account\nSecurity\nPrivacy', accent: rose }],
  ],
  accordion: [
    ['chevron', 'Chevron', 'How do I get started?', { detail: 'Create a project, then invite your team.' }],
    ['plus', 'Plus', 'Can I change plans?', { detail: 'Switch plans any time in your account.', ...dark }],
    ['number', 'Numbered', 'Set up your profile', { detail: 'Add your name and a profile photo.', action: '01', accent: blue }],
    ['line', 'Minimal', 'Shipping information', { detail: 'Delivery takes 3–5 working days.', radius: 0, shadow: 0, accent: teal }],
    ['help', 'Help', 'Is my work saved?', { detail: 'Edits are saved as you type.', background: '#f5f3ff', icon: 'Info', expanded: true }],
  ],
  pricing: [
    ['basic', 'Starter', 'Starter', { price: '$9', detail: 'per month', action: 'Get started', accent: teal }],
    ['pro', 'Featured', 'Pro', { price: '$24', detail: 'per month', action: 'Start free trial', ribbon: 'Popular', border: violet, borderWidth: 2 }],
    ['team', 'Team', 'Team', { price: '$49', detail: 'per seat', action: 'Choose Team', ...dark, accent: '#bfdbfe', icon: 'Bolt' }],
    ['pass', 'Pass', 'Day pass', { price: '$5', detail: 'one time', action: 'Buy pass', background: '#fff7ed', accent: '#b93812' }],
    ['compact', 'Compact', 'Personal', { price: '$12', detail: 'per month', action: 'Subscribe', accent: blue, radius: 8 }],
  ],
  toast: [
    ['success', 'Success', 'Changes saved', { detail: 'Your project is up to date.', icon: 'Check', accent: teal }],
    ['warning', 'Warning', 'Storage almost full', { detail: 'Free up space to keep syncing.', icon: 'Info', accent: gold, background: '#fff7db' }],
    ['action', 'With action', 'File archived', { detail: 'Moved to your archive.', action: 'Undo', ...dark }],
    ['timer', 'Timed', 'Export complete', { detail: 'Your file is ready.', icon: 'Download', seconds: 6, accent: blue }],
    ['banner', 'Banner', 'New message', { detail: 'Sam replied to your comment.', icon: 'Bell', accent: violet, background: '#f5f3ff', radius: 6 }],
  ],
};

const compact = ['button', 'badge', 'tooltip', 'toggle', 'input'];
export const PRESETS = Object.entries(entries).flatMap(([type, rows]) => rows.map(([variant, name, label, options]) => ({
  id: `${type}-${variant}`, type, variant, name,
  base: {
    label, background: '#ffffff', foreground: ink, accent: violet, border: '#d9dfe9', end: '#b53ed0',
    radius: 14, shadow: 8, borderWidth: 1, fontSize: type === 'button' ? 16 : type === 'badge' ? 13 : 14,
    padding: type === 'badge' ? 7 : compact.includes(type) ? 13 : 20,
    weight: 600, scale: 100, opacity: 100, duration: 200, motion: 'None', gradient: false, angle: 120,
    ...(type === 'input' && { inputType: 'text' }), ...(type === 'progress' && { thickness: 10 }),
    ...(['input', 'toggle'].includes(type) && { fieldName: variant }),
    ...(type === 'pricing' && { items: 'Unlimited projects\nTeam collaboration\nPriority support' }),
    ...(type === 'accordion' && { expanded: false }), ...(type === 'tooltip' && { side: 'Top' }),
    ...(type === 'toast' && { seconds: 0 }), ...(type === 'loader' && { duration: 1000 }),
    ...options,
  },
})));
