// Loaded only for React 19 apps whose installed renderer exceeds the text import limit.
// Hooks, JSX and the renderer must all share the same React instance inside the sandbox.
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as compiler from 'react/compiler-runtime';
import ReactDOM from 'react-dom';
import * as client from 'react-dom/client';

window.__rk.react = {
  'react/index.js': React,
  'react/jsx-runtime.js': jsx,
  'react/compiler-runtime.js': compiler,
  'react-dom/index.js': ReactDOM,
  'react-dom/client.js': client,
  'react-dom/cjs/react-dom-client.production.js': client,
};
