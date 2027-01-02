import { STATES } from '../components/catalog.js';
import { componentName, hasAction } from '../components/design.js';
import { componentExport } from '../components/export.js';
import { generateTokens } from '../tokens/theme.js';
import { tokenFiles } from '../tokens/export.js';
import { withTokens } from '../tokens/bindings.js';
import { interactionFiles } from './interactions.js';
import { appearances, propName, sizes, systemJSON, systemName, textProps, variantStyles } from './system.js';

const json = (value) => JSON.stringify(value, null, 2) + '\n';
const union = (values) => values.map((value) => JSON.stringify(value)).join(' | ');

function wrapper(entry, name, scope) {
  const original = componentName(entry.design);
  const options = Object.fromEntries([['default', { size: entry.size, appearance: entry.appearance }],
    ...entry.variants.map(({ name, size, appearance }) => [name, { size, appearance }])]);
  const omitted = entry.hidden.length ? union(entry.hidden.map(propName)) : 'never';
  const fixed = entry.hidden.map((key) => propName(key) + '={undefined}').join(' ');
  return `import type { ComponentProps } from 'react';
import { ${original} } from './View';

const variants = ${JSON.stringify(options, null, 2)} as const;

export interface ${name}Props extends Omit<ComponentProps<typeof ${original}>, ${omitted}> {
  variant?: keyof typeof variants;
  size?: ${union(sizes)};
  appearance?: ${union(appearances)};
}

export function ${name}({ variant = 'default', size, appearance, state = '${entry.state}', ...props }: ${name}Props) {
  const defaults = variants[variant] ?? variants.default;
  return (
    <div className="${scope}" data-size={size ?? defaults.size} data-appearance={appearance ?? defaults.appearance}>
      <${original} {...props} state={state} ${fixed}/>
    </div>
  );
}
`;
}

function stories(entry, name) {
  const variants = ['default', ...entry.variants.map((v) => v.name)];
  return `import type { Meta, StoryObj } from '@storybook/react-vite';
import { ${name} } from '../components/${name}';

const meta = {
  title: 'Components/${name}',
  component: ${name},
  argTypes: {
    state: { control: 'select', options: ${JSON.stringify(STATES)} },
    size: { control: 'select', options: ${JSON.stringify(sizes)} },
    appearance: { control: 'select', options: ${JSON.stringify(appearances)} },
    variant: { control: 'select', options: ${JSON.stringify(variants)} },
  },
} satisfies Meta<typeof ${name}>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Disabled: Story = { args: { state: 'disabled' } };
export const Loading: Story = { args: { state: 'loading' } };
${variants.slice(1).map((key, i) => `export const Variant${i + 1}: Story = { name: '${key}', args: { variant: '${key}' } };`).join('\n')}
`;
}

function usage(entry, name) {
  const inputs = textProps(entry.design).filter((key) => !entry.hidden.includes(key)).map(propName);
  const events = [hasAction(entry.design) && 'onAction', entry.design.base.fieldName != null && 'onChange'].filter(Boolean);
  return `# ${name}

    import { ${name} } from '../../index'

    <${name} variant="${entry.variants[0]?.name || 'default'}" />

The default size is ${entry.size} and the appearance is ${entry.appearance}. Pass size or appearance to override a variant.

- Variants include ${['default', ...entry.variants.map((v) => v.name)].join(', ')}.
- Sizes include ${sizes.join(', ')}.
- Appearances include ${appearances.join(', ')}.
- States include ${STATES.join(', ')}. The initial state is ${entry.state}.
- Editable text props include ${inputs.join(', ') || 'none'}.
- Event props include ${events.join(', ') || 'none'}.

The exported ${name}Props interface includes the supported props. View.tsx contains the original component, state overrides and styles.
`;
}

export function systemFiles(system) {
  const manifest = systemJSON(system);
  const tokens = generateTokens(system.theme);
  const scope = 'rk-library-' + system.name;
  const files = {
    'design-system.json': manifest,
    'package.json': json({
      name: system.name, private: true, version: '0.1.0', type: 'module', exports: './index.ts',
      scripts: { test: 'node tests/interactions.mjs', typecheck: 'tsc --noEmit', storybook: 'storybook dev -p 6006', 'build-storybook': 'storybook build' },
      peerDependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      devDependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0',
        typescript: '^5.9.0', 'playwright-core': '^1.56.0', vite: '^8.4.5', storybook: '^11.1.2', '@storybook/react-vite': '^11.1.2' },
    }),
    'tsconfig.json': json({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: true, skipLibCheck: true, noEmit: true },
      include: ['index.ts', 'components', 'stories', 'styles.d.ts', '.storybook'] }),
    'styles.d.ts': "declare module '*.css';\n",
    '.storybook/main.ts': `import type { StorybookConfig } from '@storybook/react-vite';

const config: StorybookConfig = {
  stories: ['../stories/**/*.stories.tsx'],
  framework: '@storybook/react-vite',
  viteFinal(config) {
    const build = config.build ??= {};
    const roll = build.rolldownOptions ??= {};
    const output = roll.output ??= {};
    if (!Array.isArray(output)) {
      output.codeSplitting = { groups: [
        { name: 'preview', test: /storybook\\/dist\\/preview\\/_chunks\\//, maxSize: 640000 }
      ] };
    }
    return config;
  }
};
export default config;
`,
    '.storybook/preview.ts': `import '../tokens/${tokens.prefix}-tokens.css';
import '../themes/variants.css';

export default {
  initialGlobals: { theme: '${system.mode}' },
  globalTypes: { theme: { description: 'Colour mode', toolbar: { icon: 'paintbrush', items: ['light', 'dark'] } } },
  decorators: [(Story: () => unknown, context: { globals: { theme?: string } }) => {
    document.documentElement.dataset.theme = context.globals.theme || '${system.mode}';
    return Story();
  }],
};
`,
    'themes/variants.css': variantStyles(scope, tokens) + '\n',
    'themes/light.json': json(tokens.light), 'themes/dark.json': json(tokens.dark),
  };
  const shared = tokenFiles({ ...tokens, defaultMode: system.mode });
  for (const [filename, text] of Object.entries(shared)) files['tokens/' + filename] = text;
  const lines = [`import './tokens/${tokens.prefix}-tokens.css';`, "import './themes/variants.css';", ''];
  const components = [];
  for (const entry of system.entries.filter((item) => item.included)) {
    const design = withTokens(entry.design, tokens, system.mode), name = systemName(design);
    const folder = 'components/' + name + '/';
    components.push([name, design.type]);
    files[folder + 'View.tsx'] = componentExport(design, 'TypeScript').text + '\n';
    files[folder + 'index.tsx'] = wrapper(entry, name, scope);
    files[folder + 'README.md'] = usage(entry, name);
    files['stories/' + name + '.stories.tsx'] = stories(entry, name);
    lines.push(`export { ${name}, type ${name}Props } from './components/${name}';`);
  }
  files['index.ts'] = lines.join('\n') + '\n';
  files['README.md'] = `# ${system.name}

This editable React 19 source library includes ${components.length} components. Use Node 24 and run npm install, npm run typecheck and npm test. Tests use a local Vite server and installed Google Chrome. Run npm run storybook to explore the controls or npm run build-storybook for static documentation.

Import from index.ts to include the shared tokens and variants. The default mode is ${system.mode}. Set data-theme="dark" or data-theme="light" on a parent to switch modes. Each component folder contains usage details and editable source.

    import { ${components[0][0]} } from './index'

    <${components[0][0]} size="compact" />

To edit the system in another browser, open Asset Workbench → Components → Design system and import design-system.json. Source changes made outside RepoKit are separate from that file.

## Components

${components.map(([name]) => '- [' + name + '](components/' + name + '/README.md)').join('\n')}
`;
  return { ...files, ...interactionFiles(components) };
}
