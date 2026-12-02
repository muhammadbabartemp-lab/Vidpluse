import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TemplateGallery } from '@/components/TemplateGallery';
import { TEMPLATE_TOTAL, TEMPLATES, resolve, topPicks } from '@/lib/templates';
import { getFavoriteBases } from '@/lib/template-favorites';

type MountOptions = {
  src?: string;
  heading?: string;
  caption?: string;
  initial?: string;
  onPick?: (category: string, id: string | null) => void;
  onCategory?: (category: string) => void;
  onFavorites?: (bases: string[]) => void;
};

const roots = new WeakMap<HTMLElement, Root>();
const optionsByRoot = new WeakMap<HTMLElement, MountOptions>();

function mount(el: HTMLElement, options: MountOptions = {}) {
  if (!el) return;
  const host = el.shadowRoot ? el : el.attachShadow({ mode: 'open' });
  let style = host.querySelector('style[data-vp-source-templates]') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('data-vp-source-templates', '');
    host.appendChild(style);
  }
  style.textContent = (window as any).__VP_SOURCE_TEMPLATES_CSS__ || '';
  let reactRoot = host.querySelector('div[data-vp-source-react]') as HTMLElement | null;
  if (!reactRoot) {
    reactRoot = document.createElement('div');
    reactRoot.setAttribute('data-vp-source-react', '');
    host.appendChild(reactRoot);
  }
  const root = roots.get(reactRoot) || createRoot(reactRoot);
  roots.set(reactRoot, root);
  optionsByRoot.set(reactRoot, options);
  if (!reactRoot.dataset.vpCategoryBound) {
    reactRoot.dataset.vpCategoryBound = '1';
    reactRoot.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      const current = optionsByRoot.get(reactRoot);
      // Favorite stars live on cards, not on category tabs. Handle them before
      // the tab early-return so Create Video always syncs the pinned bases.
      const star = target && target.closest ? target.closest('button[aria-label^="Pin"], button[aria-label^="Unpin"]') : null;
      if (star && current && typeof current.onFavorites === 'function') {
        // React updates localStorage before this delegated listener runs.
        window.setTimeout(() => current.onFavorites && current.onFavorites(getFavoriteBases()), 0);
      }
      const tab = target && target.closest ? target.closest('[role="tab"]') : null;
      if (!tab) return;
      const tabs = [...reactRoot.querySelectorAll('[role="tab"]')];
      const index = tabs.indexOf(tab as Element);
      const category = Object.keys(TEMPLATES)[index];
      if (category && current && typeof current.onCategory === 'function') current.onCategory(category);
    });
  }
  const sample = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d3557"/><stop offset="1" stop-color="#0b0c0f"/></linearGradient></defs><rect width="1600" height="900" fill="url(#g)"/><circle cx="1220" cy="210" r="90" fill="#f5c451" opacity=".85"/><path d="M0 700 L420 360 L760 700 Z" fill="#2dd4bf" opacity=".45"/><path d="M480 700 L960 300 L1600 700 Z" fill="#183153" opacity=".8"/></svg>');
  root.render(
    <TemplateGallery
      src={options.src || sample}
      heading={options.heading || 'A System Older Than Canada'}
      caption={options.caption || 'A team of engineers in northern Ontario'}
      initial={options.initial as any}
      onPick={options.onPick as any}
    />
  );
}

function unmount(el: HTMLElement) {
  if (!el || !el.shadowRoot) return;
  const node = el.shadowRoot.querySelector('div[data-vp-source-react]') as HTMLElement | null;
  const root = node && roots.get(node);
  if (root) root.unmount();
}

(window as any).VPSourceTemplates = { mount, unmount, TEMPLATE_TOTAL, TEMPLATES, resolve, topPicks, getFavoriteBases };
