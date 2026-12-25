import type { Editor } from 'grapesjs';
import { getChartConfigs } from './configs/chartConfigs';
import { getTableConfig } from './configs/tableConfig';
import { getMetricCardConfig } from './configs/metricCardConfigs';
import { getMapConfig } from './configs/mapConfig';
import { registerChartComponent } from './component-registrars/registerChartComponent';
import { registerTableComponent } from './component-registrars/registerTableComponent';
import { registerMetricCardComponent } from './component-registrars/registerMetricCardComponent';
import { registerRecordDetailsComponent } from './component-registrars/registerRecordDetailsComponent';
import { registerCardListComponent } from './component-registrars/registerCardListComponent';
import { registerEmbedComponent } from './component-registrars/registerEmbedComponent';
import { registerMapComponent } from './component-registrars/registerMapComponent';
import { registerButtonComponent } from './component-registrars/registerButtonComponent';
import { registerLayoutComponents } from './component-registrars/registerLayoutComponents';
import { registerAgentComponent } from './component-registrars/registerAgentComponent';
import { setupLayoutBlocks } from './setup/setupLayoutBlocks';
import { setupInputBlocks } from './setup/setupInputBlocks';
import { setupModelNames } from './followModel';
import { setupGuiCurrency } from './setup/setupGuiCurrency';
import { setupMenuButtons } from './navigation/menuButton';
import registerColumnsManagerTrait from './traits/registerColumnsManagerTrait';
import { registerConditionTrait } from './traits/conditionTrait';

/**
 * Document of the canvas iframe. A project file can hold script in many places (on* attributes, `script`,
 * text HTML, javascript: URLs, srcdoc), and the canvas is same-origin with the editor, so none may run there.
 * BESSER's own components are rendered from the editor page and are not affected.
 */
export const CANVAS_FRAME_CONTENT =
  `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="script-src 'none'">`;

/**
 * `canvasCss`: a folded section (<details>) shows its content on the canvas, where it is edited. Not part of the
 * document above, whose head GrapesJS empties.
 */
export const CANVAS_CSS = 'details::details-content { content-visibility: visible; block-size: auto; }';

/**
 * Stylesheets of the canvas: the base every page is drawn on (the same as in the generated app), and the design
 * typefaces Inter and Fraunces, which the design system names and the CSP lets only our own origin serve.
 */
export const CANVAS_STYLES = ['/gui/canvas-base.css', '/fonts/design-fonts.css'];

/**
 * Register all shared custom components, blocks, and traits on a GrapesJS editor
 * instance. Called by both GraphicalUIEditor and AgentGUIEditor so that adding a
 * new component here automatically applies to both editors.
 */
export function registerAllComponents(editor: Editor): void {
  registerColumnsManagerTrait(editor);
  registerConditionTrait(editor);
  setupGuiCurrency(editor);
  setupModelNames(editor);
  setupLayoutBlocks(editor);
  setupInputBlocks(editor);
  getChartConfigs().forEach((config) => registerChartComponent(editor, config));
  registerTableComponent(editor, getTableConfig());
  registerMetricCardComponent(editor, getMetricCardConfig());
  registerRecordDetailsComponent(editor);
  registerCardListComponent(editor);
  registerEmbedComponent(editor);
  registerMapComponent(editor, getMapConfig());
  registerButtonComponent(editor);
  // registerFormComponents(editor); // Uncomment when form components are re-enabled
  registerLayoutComponents(editor);
  registerAgentComponent(editor);
  setupMenuButtons(editor);
}
