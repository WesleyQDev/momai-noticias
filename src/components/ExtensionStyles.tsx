// src/components/ExtensionStyles.tsx
// Extension-local utilities that are not guaranteed to exist in the host
// Tailwind stylesheet. Extension source is served directly in dev and bundled
// separately in production, so utility classes introduced here (or missing
// from the host theme) must be shipped with the extension itself.
const EXTENSION_STYLES = `
@media (min-width: 640px) {
  .sm\\:col-span-1 { grid-column: span 1 / span 1; }
  .sm\\:col-span-2 { grid-column: span 2 / span 2; }
  .sm\\:h-64 { height: 16rem; }
  .sm\\:max-w-\\[460px\\] { max-width: 460px; }
  .sm\\:opacity-0 { opacity: 0; }
  .sm\\:pointer-events-none { pointer-events: none; }
  .sm\\:pt-10 { padding-top: 2.5rem; }
  .group:hover .sm\\:group-hover\\:opacity-100 { opacity: 1; }
  .group:hover .sm\\:group-hover\\:pointer-events-auto { pointer-events: auto; }
  .group:focus-within .sm\\:group-focus-within\\:opacity-100 { opacity: 1; }
  .group:focus-within .sm\\:group-focus-within\\:pointer-events-auto { pointer-events: auto; }
}
@media (min-width: 768px) {
  .md\\:max-w-\\[560px\\] { max-width: 560px; }
}
.h-52 { height: 13rem; }
.pb-10 { padding-bottom: 2.5rem; }
.pt-6 { padding-top: 1.5rem; }
.mr-3\\.5 { margin-right: 0.875rem; }
.bg-sidebar\\/95 { background-color: rgb(var(--bg-sidebar) / 0.95); }
.border-y { border-top-width: 1px; border-bottom-width: 1px; }
.shadow-xs { box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05); }
.hover\\:shadow-xs:hover { box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05); }
.hover\\:shadow-md:hover { box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1); }
.group:hover .group-hover\\:shadow-md { box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1); }
.hover\\:bg-sidebar:hover { background-color: rgb(var(--bg-sidebar) / 1); }
.hover\\:bg-sidebar\\/40:hover { background-color: rgb(var(--bg-sidebar) / 0.4); }
.hover\\:opacity-95:hover { opacity: 0.95; }
.active\\:opacity-80:active { opacity: 0.8; }
.group:hover .group-hover\\:decoration-text\\/40 { text-decoration-color: rgb(var(--text-primary) / 0.4); }
.group:hover .group-hover\\:text-text-muted\\/90 { color: rgb(var(--text-muted) / 0.9); }
.group:hover .group-hover\\:text-text\\/85 { color: rgb(var(--text-primary) / 0.85); }
.group:hover .group-hover\\:translate-x-1\\.5 { transform: translateX(0.375rem); }
.group:hover .group-hover\\:underline-offset-2 { text-underline-offset: 2px; }
.group:hover .group-hover\\:underline-offset-4 { text-underline-offset: 4px; }
.line-clamp-4 {
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
}
.transition-shadow {
  transition-property: box-shadow;
  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
  transition-duration: 150ms;
}
.will-change-transform { will-change: transform; }
`

export const ExtensionStyles = () => <style>{EXTENSION_STYLES}</style>
