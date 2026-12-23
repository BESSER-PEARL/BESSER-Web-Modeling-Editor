import path from 'path';
import express, { Router } from 'express';

/**
 * Serves the built webapp. A file under `assets/` has a content hash in its name, so a browser may keep it for good;
 * the others (`index.html`, `theme-init.js`) are checked on every visit.
 */
export const webappFiles = (webappPath: string): Router => {
  const router = express.Router();
  router.use('/assets', express.static(path.join(webappPath, 'assets'), { immutable: true, maxAge: '1y' }));
  router.use(express.static(webappPath));
  return router;
};
