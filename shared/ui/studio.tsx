import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App.tsx';
import { StudioStore } from './store.ts';
import type { StudioBridge } from './types.ts';

export async function mount(bridge: StudioBridge) {
  const store = new StudioStore(bridge);
  const host = document.getElementById('app');
  if (!host) throw new Error('找不到 #app 挂载容器');
  const root = createRoot(host);
  root.render(<App store={store} />);
  await store.init();
  return store;
}
