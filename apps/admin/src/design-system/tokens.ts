/** Authoritative Astralink Unified Design System (AUDS) tokens synced with src/styles/design-tokens.css. */
export const ASTRALINK_TOKENS = {
  colors: [
    { name: 'Canvas', token: '--ds-canvas', hex: '#FAFAF8', role: 'Workspace backdrop (neutral calm canvas)' },
    { name: 'Surface', token: '--ds-surface', hex: '#FFFFFF', role: 'Primary cards, tables, dialogs, editors' },
    { name: 'Primary Text', token: '--ds-text', hex: '#242A30', role: 'Headings and primary body prose' },
    { name: 'Astralink Navy', token: '--ds-navy', hex: '#0A2A66', role: 'Primary actions, active navigation, focus rings' },
    { name: 'Astralink Copper', token: '--ds-copper', hex: '#CE6C2F', role: 'Warm brand accent, active step & attention highlights' },
    { name: 'Copper Shadow', token: '--ds-copper-shadow', hex: '#AD5528', role: 'Deep accent border and hover contrast' },
    { name: 'Copper Highlight', token: '--ds-copper-highlight', hex: '#E99E65', role: 'Restrained accent tint on dark surfaces' },
    { name: 'Muted Slate', token: '--ds-slate', hex: '#53647C', role: 'Secondary prose, icons, labels' },
  ],
  spacing: [
    { token: '--space-1', value: '4px' },
    { token: '--space-2', value: '8px' },
    { token: '--space-3', value: '12px' },
    { token: '--space-4', value: '16px' },
    { token: '--space-6', value: '24px' },
    { token: '--space-8', value: '32px' },
    { token: '--space-12', value: '48px' },
  ],
  radii: [
    { token: '--radius-control', value: '8px', usage: 'Buttons, inputs, selects, sidebar rows' },
    { token: '--radius-control-lg', value: '12px', usage: 'Tables, popovers, inline banners' },
    { token: '--radius-panel', value: '16px', usage: 'Sections, dialogs, workspace panels' },
  ],
  motion: [
    { token: '--motion-fast', value: '150ms', usage: 'Hover, press, border & focus feedback' },
    { token: '--motion-base', value: '200ms', usage: 'Tabs, sidebar collapse, disclosures' },
    { token: '--motion-panel', value: '240ms', usage: 'Dialogs, drawers, overlays' },
    { token: '--motion-progress', value: '320ms', usage: 'Segmented progress & checkmark completion' },
    { token: '--motion-milestone', value: '400ms', usage: '100% milestone completion confirmation' },
  ],
} as const;
