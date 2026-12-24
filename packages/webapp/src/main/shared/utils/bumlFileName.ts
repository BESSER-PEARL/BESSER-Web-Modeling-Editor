/**
 * A diagram title as the base name (no extension) of its B-UML file. The export names files with it and the import
 * recognises them by it, so a file imported again finds the diagram it came from.
 */
export const bumlFileBaseName = (diagramTitle: string): string =>
  diagramTitle.trim().toLowerCase().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_') || 'exported_buml';
