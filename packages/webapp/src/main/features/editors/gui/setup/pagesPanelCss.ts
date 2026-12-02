/** The stylesheet of the GUI editor's Pages panel, added once per document. */
export function addPagesPanelCSS() {
  // Check if CSS is already added
  if (document.getElementById('gjs-pages-panel-css')) return;

  const style = document.createElement('style');
  style.id = 'gjs-pages-panel-css';
  style.textContent = `
    /* Pages Panel - Integrated into GrapesJS sidebar */
    .gjs-pages-panel {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: var(--card);
      display: flex;
      flex-direction: column;
      font-family: var(--font-ui); font-size: 13px;
    }
    
    .gjs-pages-header {
      display: flex;
      justify-content: flex-start;
      align-items: center;
      padding: 10px 12px;
      background: var(--muted);
      border-bottom: 1px solid var(--border);
    }
    
    .gjs-pages-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--foreground);
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    
    .gjs-pages-actions {
      display: flex;
      gap: 6px;
      padding: 8px 12px;
      border-bottom: 1px solid var(--border);
    }

    .gjs-pages-map-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 10px;
      background: transparent;
      border: 1px solid var(--border);
      border-radius: 4px;
      color: var(--foreground);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: border-color 150ms ease-out, color 150ms ease-out;
    }

    .gjs-pages-map-btn:hover {
      border-color: var(--brand);
      color: var(--brand);
    }
    
    .gjs-pages-add-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      width: 100%;
      height: 34px;
      background: var(--brand);
      border: none;
      border-radius: 4px;
      color: var(--brand-foreground);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 150ms ease-out;
    }
    
    .gjs-pages-add-btn:hover {
      background: var(--brand-dark);
    }
    
    .gjs-pages-add-btn svg {
      flex-shrink: 0;
    }
    
    .gjs-pages-search-container {
      padding: 8px 12px;
    }
    
    .gjs-pages-search {
      width: 100%;
      padding: 8px 12px;
      border: 1px solid var(--input);
      border-radius: 4px;
      font-size: 13px;
      background: var(--background);
      color: var(--foreground);
      box-sizing: border-box;
    }
    
    .gjs-pages-search:focus {
      outline: none;
      border-color: var(--ring);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--ring) 15%, transparent);
    }
    
    .gjs-pages-search::placeholder {
      color: var(--muted-foreground);
    }
    
    .gjs-pages-list {
      flex: 1;
      overflow-y: auto;
      padding: 8px;
    }
    
    .gjs-page-item {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
      padding: 10px 12px;
      margin-bottom: 4px;
      background: var(--background);
      border: 1px solid var(--border);
      border-radius: 6px;
      cursor: pointer;
      transition: background-color 150ms ease-out, border-color 150ms ease-out;
    }
    
    .gjs-page-item:hover {
      background: var(--muted);
      border-color: var(--brand);
    }
    
    .gjs-page-item.selected {
      background: var(--brand);
      border-color: var(--brand);
    }
    
    .gjs-page-info {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      gap: 2px;
    }

    .gjs-page-profile {
      display: inline-flex;
      align-self: flex-start;
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--brand) 12%, transparent);
      color: var(--brand);
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }
    
    .gjs-page-name {
      font-size: 13px;
      font-weight: 500;
      color: var(--foreground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    
    .gjs-page-route {
      font-size: 11px;
      color: var(--muted-foreground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: monospace;
    }
    
    .gjs-page-item.selected .gjs-page-name {
      color: var(--brand-foreground);
    }
    
    .gjs-page-item.selected .gjs-page-route {
      color: color-mix(in srgb, var(--brand-foreground) 75%, transparent);
    }

    .gjs-page-audio-hint {
      font-size: 12px;
      color: var(--brand);
    }

    .gjs-page-item.selected .gjs-page-audio-hint {
      color: var(--brand-foreground);
    }
    
    .gjs-page-actions {
      display: none;
      flex-wrap: wrap;
      gap: 4px;
      justify-content: flex-end;
      align-items: center;
    }

    .gjs-page-item:hover .gjs-page-actions,
    .gjs-page-item.selected .gjs-page-actions {
      display: flex;
    }
    
    .gjs-page-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      background: transparent;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      color: var(--muted-foreground);
      transition: background-color 150ms ease-out, color 150ms ease-out;
    }
    
    .gjs-page-btn:hover {
      background: color-mix(in srgb, var(--foreground) 8%, transparent);
      color: var(--foreground);
    }
    
    .gjs-page-item.selected .gjs-page-btn {
      color: color-mix(in srgb, var(--brand-foreground) 80%, transparent);
    }
    
    .gjs-page-item.selected .gjs-page-btn:hover {
      background: color-mix(in srgb, var(--brand-foreground) 20%, transparent);
      color: var(--brand-foreground);
    }
    
    .gjs-page-btn.delete-page-btn:hover {
      background: var(--destructive);
      color: var(--destructive-foreground);
    }
    
    .gjs-page-item.selected .gjs-page-btn.delete-page-btn:hover {
      background: var(--destructive);
    }
    
    /* Scrollbar styling */
    .gjs-pages-list::-webkit-scrollbar {
      width: 6px;
    }
    
    .gjs-pages-list::-webkit-scrollbar-track {
      background: transparent;
    }
    
    .gjs-pages-list::-webkit-scrollbar-thumb {
      background: color-mix(in srgb, var(--muted-foreground) 25%, transparent);
      border-radius: 3px;
    }
    
    .gjs-pages-list::-webkit-scrollbar-thumb:hover {
      background: color-mix(in srgb, var(--muted-foreground) 40%, transparent);
    }
    
    /* Hide the old floating panel if it exists */
    .pages-panel-container {
      display: none !important;
    }
  `;
  document.head.appendChild(style);
}
