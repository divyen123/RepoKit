import {
  ClipboardCheck,
  FileCode2,
  GitBranch,
  Handshake,
  ListTodo,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { HUB_TABS } from '../core/suites.js';

const ICONS = {
  overview: ListTodo, dna: GitBranch, impact: Workflow, audit: ClipboardCheck, packer: Package,
  smart: Sparkles, agents: FileCode2, mcp: Plug, handoff: Handshake,
};
const NAV_GROUPS = [...new Set(HUB_TABS.map((tab) => tab.group))].map((label) => ({
  id: label.toLowerCase(),
  label,
  items: HUB_TABS.filter((tab) => tab.group === label).map((tab) => ({ ...tab, icon: ICONS[tab.id] })),
}));

export default function ModuleNavSidebar({
  activeTab,
  onSelect,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  renderBadge,
}) {
  const navRef = useRef(null);
  const firstActiveRef = useRef(null);

  useEffect(() => {
    if (mobileOpen) firstActiveRef.current?.focus();
  }, [mobileOpen]);

  function handleKeyDown(event) {
    if (event.key === 'Escape' && mobileOpen) {
      onCloseMobile();
      return;
    }
    const buttons = Array.from(navRef.current?.querySelectorAll('[role="tab"]') || []);
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    let next = -1;
    if (event.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    if (next >= 0) {
      event.preventDefault();
      buttons[next].focus();
      const id = buttons[next].getAttribute('data-workspace-tab');
      if (id) onSelect(id);
    }
  }

  return (
    <aside
      aria-label="Workspace modules"
      className={`rk-nav-rail ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`}
      onKeyDown={handleKeyDown}
    >
      <div className="rk-nav-mobile-head lg:hidden">
        <span className="text-xs font-semibold text-[var(--text-primary)]">Modules</span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rk-ws-icon-btn"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav ref={navRef} aria-label="Workspace workflow" className="rk-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        <div role="tablist" aria-label="RepoKit modules" aria-orientation="vertical" className="flex flex-col gap-3">
          {NAV_GROUPS.map((group) => (
            <div key={group.id} className="rk-nav-group">
              {!collapsed && <span className="rk-nav-group-label">{group.label}</span>}
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const selected = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      ref={selected ? firstActiveRef : undefined}
                      id={`tab-${item.id}`}
                      data-workspace-tab={item.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      onClick={() => {
                        onSelect(item.id);
                        if (mobileOpen) onCloseMobile();
                      }}
                      className={`rk-nav-item ${selected ? 'is-active' : ''}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                      {!collapsed && renderBadge?.(item.id)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </nav>

      <div className="hidden border-t border-[var(--border-subtle)] p-2 lg:block">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar navigation' : 'Collapse sidebar navigation'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="rk-nav-collapse-btn"
        >
          {collapsed
            ? <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            : <PanelLeftClose className="h-4 w-4 shrink-0" aria-hidden="true" />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
