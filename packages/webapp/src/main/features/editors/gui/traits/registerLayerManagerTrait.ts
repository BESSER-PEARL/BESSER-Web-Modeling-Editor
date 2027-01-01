
import { getClassOptions } from '../diagram-helpers';
import i18n from '@/main/shared/i18n';
import { resolveClassId } from '../utils/chartBinding';
import { FieldOption, getFieldOptions } from '../utils/fieldOptions';

// Types for GrapesJS editor and component (minimal, for this file)
type GrapesJSEditor = any;
type GrapesJSComponent = {
  getAttributes: () => Record<string, any>;
  addAttributes: (attrs: Record<string, any>) => void;
};

export interface LayerItem {
  name: string;
  type: 'points' | 'geojson' | 'choropleth' | 'heatmap';
  dataSource?: string;
  latitudeField?: string;
  longitudeField?: string;
  labelField?: string;
  weightField?: string;
  geojsonField?: string;
  valueField?: string;
}

/** Layer types offered in the per-row type selector, with their i18n label keys. */
const LAYER_TYPES = [
  { value: 'points', labelKey: 'editors.gui.layerManager.typePoints' },
  { value: 'geojson', labelKey: 'editors.gui.layerManager.typeGeojson' },
  { value: 'choropleth', labelKey: 'editors.gui.layerManager.typeChoropleth' },
  { value: 'heatmap', labelKey: 'editors.gui.layerManager.typeHeatmap' },
] as const;

/**
 * Return the field-key names that are relevant for a given layer type.
 * Field selects rendered in the UI are limited to this set.
 */
function getFieldsForType(type: string): string[] {
  switch (type) {
    case 'points':     return ['latitudeField', 'longitudeField', 'labelField'];
    case 'geojson':    return ['geojsonField', 'labelField'];
    case 'choropleth': return ['geojsonField', 'valueField', 'labelField'];
    case 'heatmap':    return ['latitudeField', 'longitudeField', 'weightField'];
    default:           return ['latitudeField', 'longitudeField'];
  }
}

/** i18n keys for the label shown beside each field selector. */
const FIELD_LABEL_KEYS: Record<string, string> = {
  latitudeField:  'editors.gui.traits.latitudeField',
  longitudeField: 'editors.gui.traits.longitudeField',
  labelField:     'editors.gui.traits.markerLabelField',
  weightField:    'editors.gui.layerManager.weightField',
  geojsonField:   'editors.gui.layerManager.geometryField',
  valueField:     'editors.gui.layerManager.valueField',
};

/**
 * Parse the serialised `map-layers` attribute into a layer list.
 *
 * The attribute holds a JSON array string; anything else — unset, malformed, or
 * a non-array payload — yields an empty list so every caller can just iterate.
 * Shared with `registerMapComponent`'s `buildMapProps` so the editor preview and
 * the trait panel always read the attribute the same way.
 */
export function parseLayers(raw: unknown): LayerItem[] {
  if (typeof raw !== 'string' || !raw.trim().startsWith('[')) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const NUMERIC_FIELDS = ['latitudeField', 'longitudeField', 'weightField', 'valueField'];

const COORDINATE_NAMES = { latitudeField: /^lat(itude)?$/i, longitudeField: /^(lng|lon|long|longitude)$/i };

/** Choose the coordinates of a class that calls them latitude and longitude; a field that was chosen stays. */
export function preselectCoordinates(layer: LayerItem, fields: FieldOption[]): void {
  if (!getFieldsForType(layer.type).includes('latitudeField')) return;
  (['latitudeField', 'longitudeField'] as const).forEach((key) => {
    layer[key] ||= fields.find(({ path, isNumeric }) => isNumeric && COORDINATE_NAMES[key].test(path))?.value;
  });
}

/**
 * Register a custom GrapesJS trait type `layer-manager`.
 *
 * Used by `mapConfig.ts` via `{ type: 'layer-manager', name: 'map-layers' }`.
 * The trait renders a repeatable panel — one collapsible row per layer — and
 * serialises the whole list to the `map-layers` component attribute as a JSON
 * string.  The format mirrors the `series` attribute of the series-manager so
 * the converters can apply the same parse-then-iterate pattern.
 *
 * Each row contains:
 *  - A name text input
 *  - A type <select> (points / geojson / choropleth / heatmap)
 *  - A data-source <select> populated from the current class diagram
 *  - Conditional field <select>s driven by the chosen type
 *
 * Modelled after `registerSeriesManagerTrait.ts` — reuses the same CSS classes.
 */
export default function registerLayerManagerTrait(editor: GrapesJSEditor) {
  editor.TraitManager.addType('layer-manager', {
    // The panel has its own title and needs the whole width.
    noLabel: true,
    createInput({ trait, component }: { trait: any; component: GrapesJSComponent }) {
      const el = document.createElement('div');
      el.className = 'series-manager-panel'; // reuse existing panel CSS

      // ── Parse current layers from the component attribute ──
      const layers: LayerItem[] = parseLayers(component.getAttributes()['map-layers']);

      // ── Write the serialised layer list back to the component ──
      const persist = (silent = false) => {
        const str = JSON.stringify(layers);
        component.addAttributes({ 'map-layers': str });
        if (typeof (component as any).set === 'function') {
          if (silent) {
            (component as any).set('map-layers', str, { silent: true });
          } else {
            (component as any).set('map-layers', str);
          }
        }
        if (!silent && typeof (component as any).trigger === 'function') {
          (component as any).trigger('change:map-layers');
        }
      };

      const update = () => {
        persist(false);
        render();
      };

      // ── Main render ──
      const render = () => {
        el.innerHTML = '';

        // Class list backing every data-source select — one lookup per render.
        let classOptions: Array<{ value: string; label: string }> = [];
        try {
          classOptions = getClassOptions();
        } catch (_) {
          // diagram-helpers warns on its own when no class diagram is loaded
        }

        // Section title
        const title = document.createElement('div');
        title.textContent = i18n.t('editors.gui.layerManager.title');
        title.className = 'series-title';
        el.appendChild(title);

        const hr = document.createElement('hr');
        hr.className = 'series-title-separator';
        el.appendChild(hr);

        // One row per layer
        layers.forEach((layer, idx) => {
          const row = document.createElement('div');
          row.className = 'series-row';
          row.style.cssText = 'padding:8px 0 4px;border-bottom:1px solid #e9ecef;';

          // ── Row header: name input + remove button ──
          const header = document.createElement('div');
          header.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:6px;';

          const nameInput = document.createElement('input');
          nameInput.type = 'text';
          nameInput.placeholder = i18n.t('editors.gui.layerManager.defaultLayerName', { index: idx + 1 });
          nameInput.value = layer.name || '';
          nameInput.style.cssText =
            'flex:1;min-width:0;font-weight:600;font-size:13px;' +
            'border:1px solid #ccc;border-radius:4px;padding:3px 6px;';
          nameInput.addEventListener('input', () => {
            layer.name = nameInput.value;
            persist(true); // persist without re-render to avoid losing focus
          });

          const typeSelect = document.createElement('select');
          typeSelect.setAttribute('aria-label', i18n.t('editors.gui.layerManager.layerType'));
          typeSelect.style.cssText = 'width:100%;margin:2px 0 6px;font-size:12px;';
          LAYER_TYPES.forEach(lt => {
            const opt = document.createElement('option');
            opt.value = lt.value;
            opt.textContent = i18n.t(lt.labelKey);
            if (lt.value === (layer.type || 'points')) opt.selected = true;
            typeSelect.appendChild(opt);
          });
          typeSelect.addEventListener('change', () => {
            layer.type = typeSelect.value as LayerItem['type'];
            // Clear field refs that may not apply to the new type
            layer.latitudeField  = undefined;
            layer.longitudeField = undefined;
            layer.labelField     = undefined;
            layer.weightField    = undefined;
            layer.geojsonField   = undefined;
            layer.valueField     = undefined;
            preselectCoordinates(layer, getFieldOptions(resolveClassId(layer.dataSource), { related: false }));
            update();
          });

          const removeBtn = document.createElement('button');
          removeBtn.innerHTML = '&times;';
          removeBtn.type = 'button';
          removeBtn.className = 'remove-btn remove-btn-x';
          removeBtn.title = i18n.t('editors.gui.layerManager.removeLayer');
          removeBtn.addEventListener('click', () => {
            layers.splice(idx, 1);
            update();
          });

          header.appendChild(nameInput);
          header.appendChild(removeBtn);
          row.appendChild(header);
          row.appendChild(typeSelect);

          // ── Data source select ──
          const dsLabel = document.createElement('label');
          dsLabel.textContent = i18n.t('editors.gui.seriesManager.dataSource');
          dsLabel.style.cssText = 'display:block;font-size:12px;margin-top:4px;';

          const dsSelect = document.createElement('select');
          dsSelect.style.cssText = 'width:100%;margin:2px 0 6px;font-size:12px;';

          const dsBlank = document.createElement('option');
          dsBlank.value = '';
          dsBlank.textContent = i18n.t('editors.gui.layerManager.none');
          dsSelect.appendChild(dsBlank);

          // An imported model stores the class NAME, the editor stores its id.
          const selectedClassId = resolveClassId(layer.dataSource);
          classOptions.forEach(opt => {
            const o = document.createElement('option');
            o.value = opt.value;
            o.textContent = opt.label || opt.value;
            if (opt.value === selectedClassId) o.selected = true;
            dsSelect.appendChild(o);
          });

          dsSelect.addEventListener('change', () => {
            layer.dataSource = dsSelect.value || undefined;
            // Reset all field refs when the class changes
            layer.latitudeField  = undefined;
            layer.longitudeField = undefined;
            layer.labelField     = undefined;
            layer.weightField    = undefined;
            layer.geojsonField   = undefined;
            layer.valueField     = undefined;
            preselectCoordinates(layer, getFieldOptions(resolveClassId(layer.dataSource), { related: false }));
            update();
          });

          row.appendChild(dsLabel);
          row.appendChild(dsSelect);

          // ── Conditional field selects (determined by layer type) ──
          const activeFields = getFieldsForType(layer.type || 'points');

          const attrOptions = getFieldOptions(selectedClassId, { related: false });

          activeFields.forEach(fieldKey => {
            const fLabel = document.createElement('label');
            const labelKey = FIELD_LABEL_KEYS[fieldKey];
            fLabel.textContent = labelKey ? i18n.t(labelKey) : fieldKey;
            fLabel.style.cssText = 'display:block;font-size:12px;margin-top:4px;';

            const fSelect = document.createElement('select');
            fSelect.style.cssText = 'width:100%;margin:2px 0 6px;font-size:12px;';

            const blankOpt = document.createElement('option');
            blankOpt.value = '';
            blankOpt.textContent = i18n.t('editors.gui.layerManager.none');
            fSelect.appendChild(blankOpt);

            // Same id-or-name resolution as the data source above.
            const stored = (layer as any)[fieldKey];
            const selectedFieldId = attrOptions.find(({ value, path }) => value === stored || path === stored)?.value;
            attrOptions.filter(({ value, isNumeric }) =>
              isNumeric || !NUMERIC_FIELDS.includes(fieldKey) || value === selectedFieldId,
            ).forEach(opt => {
              const o = document.createElement('option');
              o.value = opt.value;
              o.textContent = opt.label;
              if (opt.value === selectedFieldId) o.selected = true;
              fSelect.appendChild(o);
            });

            fSelect.addEventListener('change', () => {
              (layer as any)[fieldKey] = fSelect.value || undefined;
              persist(true);
            });

            row.appendChild(fLabel);
            row.appendChild(fSelect);
          });

          el.appendChild(row);
        });

        // ── Add-layer button ──
        const addBtn = document.createElement('button');
        addBtn.innerHTML = '<span class="add-btn-plus">&#43;</span>';
        addBtn.type = 'button';
        addBtn.className = 'add-btn add-btn-circle';
        addBtn.title = i18n.t('editors.gui.layerManager.addLayer');
        addBtn.addEventListener('click', () => {
          layers.push({
            name: i18n.t('editors.gui.layerManager.defaultLayerName', { index: layers.length + 1 }),
            type: 'points',
          });
          update();
        });
        el.appendChild(addBtn);
      };

      render();
      return el;
    },
  });
}
