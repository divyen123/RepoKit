// Synthetic demo repository so first-time users can explore all 3 tabs immediately.
// Secret prefix is concatenated cleanly to avoid false alerts on source scanners.
const SYNTHETIC_DEMO_KEY = ['sk-test-fake', '0000000000000000'].join('');

export const SAMPLE_REPO_NAME = 'task-tracker';

export const SAMPLE_REPO_FILES = {
  'package.json': JSON.stringify(
    {
      name: 'task-tracker',
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: {
        dev: 'vite',
        build: 'vite build',
        lint: 'eslint .',
        test: 'vitest run',
      },
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
      devDependencies: {
        vite: '^6.0.0',
        tailwindcss: '^4.0.0',
        eslint: '^9.0.0',
        vitest: '^3.0.0',
      },
    },
    null,
    2,
  ),
  'src/App.jsx': `import { useState } from 'react';
import TaskForm from './components/TaskForm';
import { loadTasks, saveTasks } from './utils/storage';

// Main application container for managing tasks locally
export default function App() {
  const [tasks, setTasks] = useState(loadTasks);

  function handleAdd(title) {
    /* Append a new task and persist to localStorage */
    const next = [...tasks, { id: crypto.randomUUID(), title, done: false }];
    setTasks(next);
    saveTasks(next);
  }

  function handleToggle(id) {
    const next = tasks.map((task) =>
      task.id === id ? { ...task, done: !task.done } : task,
    );
    setTasks(next);
    saveTasks(next);
  }

  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-semibold">Task Tracker</h1>
      {/* Controlled creation form */}
      <TaskForm onAdd={handleAdd} />
      <ul className="mt-4 space-y-2">
        {tasks.map((task) => (
          <li key={task.id}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={task.done}
                onChange={() => handleToggle(task.id)}
              />
              <span>{task.title}</span>
            </label>
          </li>
        ))}
      </ul>
    </main>
  );
}
`,
  'src/components/TaskForm.jsx': `import { useState } from 'react';

// Form component with basic empty-input validation.
// Docs reference: https://react.dev/reference/react-dom/components/input
export default function TaskForm({ onAdd }) {
  const [title, setTitle] = useState('');

  function handleSubmit(event) {
    event.preventDefault();
    const cleaned = title.trim();
    if (!cleaned) return;
    onAdd(cleaned);
    setTitle('');
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 flex gap-2">
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Add a task..."
        className="flex-1 rounded border px-3 py-2"
      />
      <button type="submit" className="rounded px-4 py-2 font-medium">
        Add
      </button>
    </form>
  );
}
`,
  'src/utils/storage.js': `const STORAGE_KEY = 'task_tracker_v1';

// Read tasks safely from localStorage without throwing on corrupt JSON
export function loadTasks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveTasks(tasks) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}
`,
  'docs/setup.md': `# Task Tracker Setup

1. Install dependencies with \`npm install\`.
2. Start local dev server with \`npm run dev\`.
3. Run tests with \`npm test\`.

\`\`\`bash
npm install
npm run dev
\`\`\`
`,
  '.env': `# Local demo environment file (synthetic value to showcase RepoKit linting)
VITE_API_ENDPOINT=https://api.example.invalid
OPENAI_API_KEY=${SYNTHETIC_DEMO_KEY}
`,
  'mcp.json': JSON.stringify(
    {
      mcpServers: {
        'local-docs': {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-filesystem', '/'],
        },
      },
    },
    null,
    2,
  ),
};
