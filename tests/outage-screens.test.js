import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTraceIndex } from '../src/core/impact/trace.js';
import { buildOutageMap } from '../src/core/outage/outageMap.js';

// Each case is a small app whose database is off, so its `/api/orders` route answers with an error. Does the screen
// tell the user?

const SERVER = { 'server.js': `import express from 'express';
import pg from 'pg';
const app = express(), pool = new pg.Pool();
async function orders(req, res) {
  try { res.json((await pool.query('select * from orders')).rows); } catch { res.status(500).json({ error: 'No orders' }); }
}
app.get('/api/orders', orders);
app.post('/api/orders', orders);` };
const AXIOS = "import axios from 'axios';\n";
const inScreen = (code, extra = '') => ({ 'src/Orders.jsx': `${AXIOS}${extra}export default function Orders() {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  ${code}
  return <button onClick={load}>{error}{orders.length}</button>;
}` });
/** A component whose click handler is \`load\`. */
const inLoad = (code, extra) => inScreen(`async function load() { ${code} }`, extra);
const query = (hook, body) => `export default function Orders() { ${hook} return ${body}; }`;
/** A hook of the project that keeps the error itself, and a screen that uses it. */
const byHook = (line, body, extra = '') => ({ 'src/useFetch.js': `export function useFetch(path) { const [data, setData] = useState(null); const [error, setError] = useState(null);
  useEffect(() => { fetch(path).then((r) => { if (!r.ok) throw new Error('bad'); return r.json(); }).then(setData).catch(setError); }, [path]);${extra}
  return { data, error }; }`, 'src/Orders.jsx': `import { useFetch } from './useFetch.js';\n${query(line, body)}` });

function endsOf(files, mode = 'reply') {
  const map = buildOutageMap(buildTraceIndex(Object.entries({ ...SERVER, ...files }).map(([path, content]) => ({ path, content }))));
  return map.requests.flatMap((request) => request.ends[mode]);
}

const CASES = [
  // Caught in place
  ['a catch block that only logs', 'hides logged', inLoad("try { const r = await fetch('/api/orders'); if (!r.ok) throw new Error('x'); setOrders(await r.json()); } catch (e) { console.error(e); }")],
  ['a request in a catch block that stops the message after it', 'hides uncaught', inLoad("try { await open(); } catch (e) { await axios.post('/api/orders', { text: e.message }); setError('Could not open'); }")],
  ['a request in a catch block with a message before it', 'shows message', inLoad("try { await open(); } catch (e) { setError('Could not open'); await axios.post('/api/orders').catch(() => {}); }")],
  ['a request in a catch block that fails after the message', 'shows message', inLoad("try { await open(); } catch (e) { setError('Could not open'); await axios.post('/api/orders'); }")],
  ['a request in a finally block', 'hides uncaught', inLoad("try { await open(); } finally { await axios.post('/api/orders'); }")],
  ['a message and an error that travels on', 'shows message', inLoad("try { await axios.get('/api/orders'); } catch (e) { setError(e.message); throw e; }")],
  ['a message in a helper and an empty catch block around it', 'shows message', inScreen("const read = async () => { try { return await axios.get('/api/orders'); } catch (e) { setError(e.message); throw e; } };\n  async function load() { try { setOrders(await read()); } catch {} }")],
  ['an empty catch block', 'hides empty', inLoad("try { setOrders((await axios.get('/api/orders')).data); } catch {}")],
  ['a checked reply and an error message', 'shows message', inLoad("try { const r = await fetch('/api/orders'); if (!r.ok) throw new Error('bad'); setOrders(await r.json()); } catch (err) { setError(err.message); }")],
  ['a reply that is never checked', 'hides unchecked', inLoad("try { const r = await fetch('/api/orders'); setOrders(await r.json()); } catch (err) { setError(err.message); }")],
  ['a message without the error', 'shows message', inLoad("try { await axios.get('/api/orders'); } catch { setError('Could not load your orders'); }")],
  ['an error flag', 'shows message', inScreen("const [failed, setFailed] = useState(false); async function load() { try { await axios.get('/api/orders'); } catch { setFailed(true); } } if (failed) return <p>No luck</p>;")],
  ['a handler that only clears the old error', 'hides empty', inLoad("try { await axios.get('/api/orders'); } catch { setError(''); setOrders([]); }")],
  ['an error that is stored but never drawn', 'hides unshown', { 'src/Orders.jsx': `${AXIOS}export default function Orders() { const [problem, setError] = useState(''); async function load() { try { await axios.get('/api/orders'); } catch (e) { setError(e.message); } } return <button onClick={load} />; }` }],
  ['only one status handled', 'hides empty', inLoad("try { await axios.get('/api/orders'); } catch (err) { if (err.response?.status === 401) logout(); }")],
  ['a special case before the message', 'shows message', inLoad("try { await axios.get('/api/orders'); } catch (err) { if (err.name === 'AbortError') return; setError(err.message); }")],
  ['a special case and then only a log', 'hides logged', inLoad("try { await axios.get('/api/orders'); } catch (err) { if (axios.isCancel(err)) return; console.error(err); }")],
  ['a guard for screens that are gone', 'shows message', inLoad("try { await axios.get('/api/orders'); } catch (err) { if (!mounted.current) return; setError(err.message); }")],
  ['an optimistic change that is undone quietly', 'hides empty', inLoad("const before = orders; setOrders([]); try { await axios.post('/api/orders', {}); } catch { setOrders(before); }")],
  ['a browser alert', 'shows toast', inLoad("try { await axios.get('/api/orders'); } catch { alert('Could not load'); }")],
  ['a toast that closes the loading toast', 'hides empty', inLoad("try { await axios.get('/api/orders'); } catch { toast.dismiss(id); }")],
  ['a shared showToast from a context', 'shows toast', inLoad("try { await axios.get('/api/orders'); } catch { showToast({ title: 'Orders', text: 'Please try later' }); }")],
  ['a page for errors', 'shows page', inLoad("try { await axios.get('/api/orders'); } catch { navigate('/error'); }")],
  ['a form library', 'shows message', inLoad("try { await axios.post('/api/orders', {}); } catch (e) { form.setError('root', { message: e.message }); }")],
  ['a reducer', 'shows message', inLoad("try { await axios.get('/api/orders'); } catch (e) { dispatch({ type: 'LOAD_FAILED' }); }")],
  ['a reducer that only stops loading', 'hides empty', inLoad("try { await axios.get('/api/orders'); } catch { dispatch({ type: 'DONE' }); }")],
  ['an error that joins a list of unsaved orders', 'shows message', inScreen("const [unsaved, setUnsaved] = useState([]); async function load() { let failed = []; try { await axios.post('/api/orders', {}); } catch (e) { failed = [{ error: e.message }]; } setUnsaved((list) => [...list, ...failed]); } if (unsaved.length) return <p>{unsaved[0].error}</p>;")],
  ['a list that only gets what worked', 'hides empty', inScreen("async function load() { let saved = []; try { saved = [await axios.post('/api/orders', {})]; } catch {} setOrders((list) => [...list, ...saved]); }")],
  ['a class component', 'shows message', { 'src/Orders.jsx': `${AXIOS}export default class Orders extends React.Component { async load() { try { await axios.get('/api/orders'); } catch (error) { this.setState({ error }); } } render() { return <button onClick={() => this.load()}>{this.state.error}</button>; } }` }],
  ['an unknown helper that gets the error', 'unsure handed', inLoad("try { await axios.get('/api/orders'); } catch (e) { handleApiError(e); }", "import { handleApiError } from 'some-package';\n")],
  // Checking the reply
  ['only the good reply handled', 'hides quiet', inLoad("const r = await fetch('/api/orders'); if (r.ok) setOrders(await r.json());")],
  ['a bad reply that just stops', 'hides quiet', inLoad("const r = await fetch('/api/orders'); if (!r.ok) return; setOrders(await r.json());")],
  ['a bad reply with a message', 'shows message', inLoad("const r = await fetch('/api/orders'); if (!r.ok) { setError('Something went wrong'); return; } setOrders(await r.json());")],
  ['a status above 399', 'shows message', inLoad("const r = await fetch('/api/orders'); if (r.status >= 400) { const body = await r.json(); setError(body.error); return; } setOrders([]);")],
  ['the error field of the answer', 'shows message', inLoad("const r = await fetch('/api/orders'); const data = await r.json(); if (data.error) setError(data.error); else setOrders(data);")],
  ['a missing list replaced by an empty one', 'hides unchecked', inLoad("const r = await fetch('/api/orders'); const data = await r.json(); setOrders(data?.orders ?? []);")],
  ['a crash on the missing list inside try', 'shows message', inLoad("try { const r = await fetch('/api/orders'); const data = await r.json(); setOrders(data.orders.slice(0, 5)); } catch (e) { setError(e.message); }")],
  ['a success message after an unchecked reply', 'hides unchecked', inScreen("const [message, setMessage] = useState(''); async function load() { await fetch('/api/orders', { method: 'POST' }); setMessage('Saved'); } if (message) return <p>{message}</p>;")],
  // Promises
  ['.catch(setError)', 'shows message', inScreen("const load = () => axios.get('/api/orders').then((r) => setOrders(r.data)).catch(setError);")],
  ['.catch(console.error)', 'hides logged', inScreen("const load = () => axios.get('/api/orders').then((r) => setOrders(r.data)).catch(console.error);")],
  ['then with a second handler', 'shows toast', inScreen("const load = () => axios.get('/api/orders').then((r) => setOrders(r.data), () => toast.error('No orders'));")],
  ['a chain that never checks', 'hides unchecked', inScreen("const load = () => { fetch('/api/orders').then((r) => r.json()).then(setOrders); };")],
  ['a chain that checks and throws', 'shows message', inScreen("const load = () => { fetch('/api/orders').then((r) => { if (!r.ok) throw new Error('bad'); return r.json(); }).then(setOrders).catch((e) => setError(e.message)); };")],
  ['no catch at all', 'hides uncaught', inScreen("const load = () => {}; useEffect(() => { axios.get('/api/orders').then((r) => setOrders(r.data)); }, []);")],
  ['a call that nobody waits for', 'hides floating', inLoad("axios.post('/api/orders', {}); setOrders([]);")],
  ['return without await in try', 'hides uncaught', inLoad("try { return axios.get('/api/orders'); } catch (e) { setError(e.message); }")],
  ['Promise.all', 'shows message', inLoad("try { const [a, b] = await Promise.all([axios.get('/api/orders'), other()]); setOrders(a.data); } catch (e) { setError(e.message); }")],
  ['Promise.allSettled with the failures ignored', 'hides unchecked', inLoad("const all = await Promise.allSettled([axios.get('/api/orders'), other()]); setOrders(all.filter((r) => r.status === 'fulfilled').map((r) => r.value));")],
  ['Promise.allSettled with the failures counted', 'shows message', inLoad("const all = await Promise.allSettled([axios.get('/api/orders'), other()]); const bad = all.filter((r) => r.status === 'rejected'); if (bad.length) setError(`${bad.length} did not load`);")],
  ['an effect with its own async function', 'shows message', inScreen("const load = () => {}; useEffect(() => { let gone = false; (async () => { try { const r = await axios.get('/api/orders'); if (!gone) setOrders(r.data); } catch (e) { if (!gone) setError(e.message); } })(); return () => { gone = true; }; }, []);")],
  ['a flag that is read after the try block', 'shows message', inLoad("let ok = false; try { await axios.get('/api/orders'); ok = true; } catch (e) { console.error(e); } if (!ok) setError('Try again');")],
  // Through helpers
  ['a helper file and a toast', 'shows toast', { 'src/api.js': `${AXIOS}export async function getOrders() { const r = await axios.get('/api/orders'); return r.data; }`, ...inLoad("try { setOrders(await getOrders()); } catch { toast.error('Could not load'); }", "import { getOrders } from './api.js';\n") }],
  ['a helper that hides it by returning nothing', 'hides replaced', { 'src/api.js': `${AXIOS}export async function getOrders() { try { return (await axios.get('/api/orders')).data; } catch { return []; } }`, ...inLoad('setOrders(await getOrders());', "import { getOrders } from './api.js';\n") }],
  ['a helper that returns null and a screen that checks', 'shows message', { 'src/api.js': `${AXIOS}export async function getOrders() { try { return (await axios.get('/api/orders')).data; } catch { return null; } }`, ...inLoad("const list = await getOrders(); if (!list) { setError('Could not load'); return; } setOrders(list);", "import { getOrders } from './api.js';\n") }],
  ['a helper that returns a result object', 'shows message', { 'src/api.js': `${AXIOS}export const saveOrder = async (o) => { try { await axios.post('/api/orders', o); return { ok: true }; } catch (e) { return { ok: false, reason: e.message }; } };`, ...inLoad("const result = await saveOrder({}); if (!result.ok) setError(result.reason);", "import { saveOrder } from './api.js';\n") }],
  ['a result object that nobody looks at', 'hides replaced', { 'src/api.js': `${AXIOS}export const saveOrder = async (o) => { try { await axios.post('/api/orders', o); return { ok: true }; } catch (e) { return { ok: false }; } };`, ...inLoad('await saveOrder({}); setOrders([]);', "import { saveOrder } from './api.js';\n") }],
  ['a shared request function that throws', 'shows message', { 'src/http.js': "const BASE = '/api';\nexport async function http(path, options) { const res = await fetch(`${BASE}${path}`, options); if (!res.ok) throw new Error(await res.text()); return res.json(); }", ...inLoad("try { setOrders(await http('/orders')); } catch (e) { setError(e.message); }", "import { http } from './http.js';\n") }],
  ['a shared request function that never checks', 'hides unchecked', { 'src/http.js': 'export const http = (path) => fetch(path).then((r) => r.json());', ...inLoad("try { setOrders(await http('/api/orders')); } catch (e) { setError(e.message); }", "import { http } from './http.js';\n") }],
  ['a client object with methods', 'shows message', { 'src/client.js': "async function send(method, path, body) { const r = await fetch('/api' + path, { method, body }); if (!r.ok) throw new Error('failed'); return r.json(); }\nexport const api = { get: (path) => send('GET', path), post: (path, body) => send('POST', path, body) };", ...inLoad("api.post('/orders', {}).catch((e) => setError(e.message));", "import { api } from './client.js';\n") }],
  ['an axios client whose address is a setting', 'shows message', { 'src/client.js': `${AXIOS}export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL });`, ...inLoad("try { await api.get('/orders'); } catch (e) { setError(e.message); }", "import { api } from './client.js';\n") }],
  ['a helper that runs a callback and hides its failure', 'hides replaced', { 'src/safely.js': 'export async function safely(run) { try { return await run(); } catch { return null; } }', ...inLoad("setOrders(await safely(() => axios.get('/api/orders')));", "import { safely } from './safely.js';\n") }],
  ['a helper that tries three times', 'shows message', { 'src/retry.js': 'export async function retry(run) { for (let i = 0; i < 3; i++) { try { return await run(); } catch (e) { if (i === 2) throw e; } } }', ...inLoad("try { setOrders(await retry(() => axios.get('/api/orders'))); } catch (e) { setError(e.message); }", "import { retry } from './retry.js';\n") }],
  ['an error class of the project', 'shows message', { 'src/http.js': 'export class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }\nexport async function http(path) { const r = await fetch(path); if (!r.ok) throw new ApiError(r.statusText, r.status); return r.json(); }', ...inLoad("try { await http('/api/orders'); } catch (e) { if (e instanceof ApiError) setError(e.message); else throw e; }", "import { ApiError, http } from './http.js';\n") }],
  ['a function that the project uses to show errors', 'shows toast', { 'src/errors.js': "import { toast } from 'sonner';\nexport function handleError(e) { console.error(e); toast.error('Something went wrong'); }", ...inLoad("try { await axios.get('/api/orders'); } catch (e) { handleError(e); }", "import { handleError } from './errors.js';\n") }],
  // Hooks and contexts
  ['useQuery with the error ignored', 'hides query', { 'src/Orders.jsx': AXIOS + query("const { data = [] } = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') });", '<p>{data.length}</p>') }],
  ['useQuery with the error drawn', 'shows page', { 'src/Orders.jsx': AXIOS + query("const { data, isError } = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') }); if (isError) return <p>No orders today</p>;", '<p>{data}</p>') }],
  ['useQuery with a result object', 'shows page', { 'src/Orders.jsx': AXIOS + query("const orders = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') });", '<div>{orders.error ? <Broken /> : <List items={orders.data} />}</div>') }],
  ['useQuery stuck on the loading text', 'hides query', { 'src/Orders.jsx': AXIOS + query("const { data } = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') }); if (!data) return <p>Loading…</p>;", '<p>{data.length}</p>') }],
  ['useQuery that leaves the screen blank', 'hides blank', { 'src/Orders.jsx': AXIOS + query("const { data, isLoading } = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') }); if (isLoading) return <p>Loading…</p>;", '<ul>{data.map((o) => <li key={o.id} />)}</ul>') }],
  ['useQuery whose error becomes a toast', 'shows toast', { 'src/Orders.jsx': AXIOS + query("const { data, error } = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') }); useEffect(() => { if (error) toast.error(error.message); }, [error]);", '<p>{data?.length}</p>') }],
  ['an own hook around useQuery, error drawn', 'shows page', { 'src/useOrders.js': `${AXIOS}export const useOrders = () => useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') });`, 'src/Orders.jsx': "import { useOrders } from './useOrders.js';\n" + query('const { data, error } = useOrders();', '<div>{error && <p>Failed</p>}{data}</div>') }],
  ['an own hook around useQuery, error ignored', 'hides query', { 'src/useOrders.js': `${AXIOS}export function useOrders() { const q = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') }); return { orders: q.data ?? [], problem: q.error }; }`, 'src/Orders.jsx': "import { useOrders } from './useOrders.js';\n" + query('const { orders } = useOrders();', '<p>{orders.length}</p>') }],
  ['an own hook that keeps the error, drawn', 'shows page', byHook("const { data, error } = useFetch('/api/orders');", '<p>{error ? <b>No orders</b> : data?.length}</p>')],
  ['an own hook that keeps the error, ignored', 'hides query', byHook("const { data } = useFetch('/api/orders');", '<p>{data?.length}</p>')],
  ['an own hook that keeps the error and shows a toast', 'shows toast', byHook("const { data } = useFetch('/api/orders');", '<p>{data?.length}</p>', " useEffect(() => { if (error) toast.error('No orders'); }, [error]);")],
  ['useSWR with a fetcher that adds the base', 'shows page', { 'src/Orders.jsx': "import useSWR from 'swr';\nconst fetcher = async (path) => { const r = await fetch(`/api${path}`); if (!r.ok) throw new Error('bad'); return r.json(); };\n" + query("const { data, error } = useSWR('/orders', fetcher);", '<p>{error ? <b>No orders</b> : data?.length}</p>') }],
  ['useQuery and one handler for the whole app', 'shows toast', { 'src/main.jsx': "import { toast } from 'sonner';\nconst client = new QueryClient({ queryCache: new QueryCache({ onError: (e) => toast.error(e.message) }) });", 'src/Orders.jsx': AXIOS + query("const { data } = useQuery({ queryKey: ['o'], queryFn: () => axios.get('/api/orders') });", '<p>{data?.length}</p>') }],
  ['useMutation with onError', 'shows toast', { 'src/Orders.jsx': AXIOS + query("const save = useMutation({ mutationFn: (o) => axios.post('/api/orders', o), onError: () => toast.error('Not saved') });", '<button onClick={() => save.mutate({})} />') }],
  ['mutate with its own onError', 'shows toast', { 'src/Orders.jsx': AXIOS + query("const { mutate } = useMutation({ mutationFn: (o) => axios.post('/api/orders', o) });", "<button onClick={() => mutate({}, { onError: () => toast.error('Not saved') })} />") }],
  ['mutateAsync inside try', 'shows message', { 'src/Orders.jsx': AXIOS + query("const [error, setError] = useState(''); const save = useMutation({ mutationFn: (o) => axios.post('/api/orders', o) }); async function submit() { try { await save.mutateAsync({}); } catch (e) { setError(e.message); } }", '<button onClick={submit}>{error}</button>') }],
  ['a mutation nobody checks', 'hides query', { 'src/Orders.jsx': AXIOS + query("const { mutate, isPending } = useMutation({ mutationFn: (o) => axios.post('/api/orders', o) });", '<button disabled={isPending} onClick={() => mutate({})} />') }],
  ['useSWR with a fetcher that throws', 'shows page', { 'src/Orders.jsx': "import useSWR from 'swr';\nconst fetcher = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error('bad'); return r.json(); };\n" + query("const { data, error } = useSWR('/api/orders', fetcher); if (error) return <p>Failed</p>;", '<p>{data?.length}</p>') }],
  ['useSWR with a fetcher that never throws', 'hides unchecked', { 'src/Orders.jsx': "import useSWR from 'swr';\nconst fetcher = (url) => fetch(url).then((r) => r.json());\n" + query("const { data, error } = useSWR('/api/orders', fetcher); if (error) return <p>Failed</p>;", '<p>{data?.length}</p>') }],
  ['an axios interceptor that shows a toast', 'shows toast', { 'src/client.js': `${AXIOS}import { toast } from 'sonner';\nexport const api = axios.create({ baseURL: '/api' });\napi.interceptors.response.use((r) => r, (error) => { toast.error('Request failed'); return Promise.reject(error); });`, ...inLoad("try { await api.get('/orders'); } catch {}", "import { api } from './client.js';\n") }],
  ['an axios interceptor that only passes it on', 'hides logged', { 'src/client.js': `${AXIOS}export const api = axios.create({ baseURL: '/api' });\napi.interceptors.response.use((r) => r, (error) => { if (error.response?.status === 401) location.assign('/login'); return Promise.reject(error); });`, ...inLoad("try { await api.get('/orders'); } catch (e) { console.log(e); }", "import { api } from './client.js';\n") }],
  ['one handler for all uncaught failures', 'shows toast', { 'src/main.js': "import { toast } from 'sonner';\nwindow.addEventListener('unhandledrejection', () => toast.error('Something broke'));", ...inLoad("await axios.get('/api/orders');") }],
  ['a context whose user shows the error', 'shows toast', { 'src/OrdersContext.jsx': `${AXIOS}export const OrdersContext = createContext(null);\nexport function OrdersProvider({ children }) { const reload = useCallback(async () => { await axios.get('/api/orders'); }, []); const value = useMemo(() => ({ reload }), [reload]); return <OrdersContext.Provider value={value}>{children}</OrdersContext.Provider>; }`, 'src/Orders.jsx': "import { useContext } from 'react';\nimport { OrdersContext } from './OrdersContext.jsx';\n" + query("const { reload } = useContext(OrdersContext); const load = () => reload().catch(() => toast.error('Could not load'));", '<button onClick={load} />') }],
  ['a store that keeps the error', 'shows message', { 'src/store.js': `import { create } from 'zustand';\n${AXIOS}export const useOrders = create((set) => ({ orders: [], load: async () => { try { set({ orders: (await axios.get('/api/orders')).data }); } catch (e) { set({ error: e.message }); } } }));`, 'src/Orders.jsx': "import { useOrders } from './store.js';\n" + query('const { load, error } = useOrders();', '<button onClick={load}>{error}</button>') }],
  ['a Redux Toolkit thunk whose failure is stored', 'shows message', { 'src/ordersSlice.js': `${AXIOS}export const loadOrders = createAsyncThunk('orders/load', async () => (await axios.get('/api/orders')).data);\nexport const slice = createSlice({ name: 'orders', extraReducers: (b) => { b.addCase(loadOrders.rejected, (state, action) => { state.error = action.error.message; }); } });`, 'src/Orders.jsx': "import { loadOrders } from './ordersSlice.js';\n" + query('const dispatch = useDispatch();', '<button onClick={() => dispatch(loadOrders())} />') }],
  ['a loader of React Router', 'shows boundary', { 'src/http.js': "export async function http(path) { const r = await fetch(path); if (!r.ok) throw new Error('bad'); return r.json(); }", 'src/routes/orders.jsx': "import { http } from '../http.js';\nexport async function loader() { return http('/api/orders'); }\nexport default function Orders() { return <p>{useLoaderData().length}</p>; }" }],
  // Between components
  ['a child that catches what the parent passed', 'shows message', { 'src/Form.jsx': "export function Form({ onSave }) { const [error, setError] = useState(''); async function submit() { try { await onSave({}); } catch (e) { setError(e.message); } } return <button onClick={submit}>{error}</button>; }", 'src/Orders.jsx': `import { Form } from './Form.jsx';\n${AXIOS}${query("const save = (o) => axios.post('/api/orders', o);", '<Form onSave={save} />')}` }],
  ['a child that reports the error to its parent', 'shows message', { 'src/Loader.jsx': `${AXIOS}export function Loader({ onError }) { async function load() { try { await axios.get('/api/orders'); } catch (e) { onError(e); } } return <button onClick={load} />; }`, 'src/Orders.jsx': "import { Loader } from './Loader.jsx';\n" + query("const [error, setError] = useState('');", '<div>{error}<Loader onError={(e) => setError(e.message)} /></div>') }],
  ['a child button that just calls it', 'hides uncaught', { 'src/Button.jsx': 'export const Button = ({ onClick, children }) => <button onClick={onClick}>{children}</button>;', 'src/Orders.jsx': `import { Button } from './Button.jsx';\n${AXIOS}${query("const load = async () => { await axios.get('/api/orders'); };", '<Button onClick={load}>Load</Button>')}` }],
  ['TypeScript', 'shows message', { 'src/Orders.tsx': `${AXIOS}type Order = { id: string };\nexport default function Orders({ id }: { id: string }) { const [error, setError] = useState<string | null>(null); const load = async (): Promise<void> => { try { const r = await axios.get<Order[]>('/api/orders'); setOrders(r.data as Order[]); } catch (e: unknown) { setError((e as Error).message); } }; return <button onClick={load}>{error}</button>; }` }],
  ['plain JavaScript without a framework', 'shows message', { 'src/orders.js': "const box = document.querySelector('#orders');\nasync function load() { try { const r = await fetch('/api/orders'); if (!r.ok) throw new Error('bad'); box.textContent = await r.text(); } catch { box.textContent = 'Could not load'; } }\nload();" }],
];

for (const [name, expected, files] of CASES) {
  test(`a failed request: ${name}`, () => {
    assert.deepEqual([...new Set(endsOf(files).map((end) => `${end.verdict} ${end.why}`))], [expected]);
  });
}

test('Each screen has to read the error that a shared hook keeps', () => {
  const files = byHook("const { data, error } = useFetch('/api/orders');", '<p>{error ? <b>No orders</b> : data?.length}</p>');
  const other = "import { useFetch } from './useFetch.js';\nexport const useCount = () => useFetch('/api/orders');\nexport default function Count() {\n  const { data } = useCount();\n  return <p>{data?.length}</p>;\n}";
  const places = endsOf({ ...files, 'src/Count.jsx': other }).map(({ verdict, path, line, name }) => [verdict, path, line, name]);
  assert.deepEqual(places, [['shows', 'src/Orders.jsx', 2, undefined], ['hides', 'src/Count.jsx', 4, 'useCount']]);
});

test('Without an answer, fetch throws, so a catch block is enough', () => {
  const files = inLoad("try { const r = await fetch('/api/orders'); setOrders(await r.json()); } catch (err) { setError(err.message); }");
  assert.deepEqual(endsOf(files, 'silence').map((end) => end.verdict), ['shows']);
  assert.deepEqual(endsOf(files, 'gateway').map((end) => end.verdict), ['shows'], 'the error page of a host is not JSON, so reading it throws');
  assert.deepEqual(endsOf(files, 'reply').map((end) => end.verdict), ['hides']);
});
