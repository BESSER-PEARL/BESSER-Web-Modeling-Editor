
import './seriesManagerPanel.css';
import { Z_INDEX } from '../../../../shared/constants/z-index';
import { getClassOptions } from '../diagram-helpers';
import 'vanilla-colorful/hex-color-picker.js';
import i18n from '@/main/shared/i18n';
import { getAggregationOptions } from '../configs/aggregation';
import { isValidEndpoint, markEndpointInput, normalizeEndpoint } from '../configs/endpoint';
import { readTheme } from '../theme/theme';
import { colorOf, isDateField, paletteOf, seriesBinding } from '../utils/chartBinding';
import type { FieldOption } from '../utils/fieldOptions';
import { readList } from '../utils/traitValues';
import { chartColors } from '../widgets/chartColors';
import { createConditionEditor } from './conditionTrait';

// Types for GrapesJS editor and component (minimal, for this file)
type GrapesJSEditor = any;
type GrapesJSComponent = {
  getAttributes: () => Record<string, any>;
  addAttributes: (attrs: Record<string, any>) => void;
  renderReactChart?: () => void;
};

export interface SeriesItem {
  name: string;
  'data-source'?: string;
  'label-field'?: string;
  'data-field'?: string;
  // The names of fields of related records, as an imported model writes them
  'label-field-path'?: string;
  'data-field-path'?: string;
  // How the records with one label are reduced to a number; none sums the data field, or counts without one
  aggregation?: string;
  // Puts date labels together per day, week, month or year
  'group-by'?: string;
  filter?: string;
  // Optional backend path the series reads its records from instead of the class's CRUD list
  'data-endpoint'?: string;
  // Without a colour the theme decides
  color?: string;
  // The colour was picked: some equal those every new chart used to get (chartBinding.ts)
  'color-chosen'?: boolean;
  // The chosen colours of the slices or bars of a pie or radial chart
  palette?: string[];
  // Sample values for the canvas; those of a radar chart may have a `subject` for a name
  data: Array<{ name: string; subject?: string; value: number; color?: string; fill?: string }>;
  _expanded?: boolean;
}

/**
 * Parse the serialised `series` attribute into a series list, with kebab-case keys.
 *
 * The attribute holds a JSON array string, or the array; anything else (unset, malformed)
 * yields an empty list. Older series used camelCase keys (`dataSource`, `labelField`,
 * `dataField`), which are converted.
 */
export function parseSeries(raw: unknown): SeriesItem[] {
  return readList(raw).map((s: any) => {
    const out: any = { ...s };
    if ('dataSource' in out && !('data-source' in out)) {
      out['data-source'] = out.dataSource;
      delete out.dataSource;
    }
    if ('labelField' in out && !('label-field' in out)) {
      out['label-field'] = out.labelField;
      delete out.labelField;
    }
    if ('dataField' in out && !('data-field' in out)) {
      out['data-field'] = out.dataField;
      delete out.dataField;
    }
    return out;
  });
}

/**
 * Set a series' `data-endpoint` from what was typed: an empty value removes it, a valid
 * one is stored normalised (a path gets its leading "/"). Returns false, leaving the
 * series unchanged, for a value BESSER would refuse (a space, "//host").
 */
export function setSeriesEndpoint(item: SeriesItem, typed: string): boolean {
  const value = normalizeEndpoint(typed);
  if (!value) {
    delete item['data-endpoint'];
    return true;
  }
  if (!isValidEndpoint(value)) return false;
  item['data-endpoint'] = value;
  return true;
}

/** Leave the colours of a series to the theme again. */
function clearColors(item: SeriesItem): void {
  delete item.color;
  delete item['color-chosen'];
  delete item.palette;
  item.data?.forEach((row) => { delete row.color; delete row.fill; });
}

/** Store a field, by id; another one takes the place of what an imported model wrote. */
function setSeriesField(item: SeriesItem, key: 'label-field' | 'data-field', value: string): void {
  item[key] = value;
  delete item[`${key}-path`];
}

/** The first "Series N" the chart does not have yet, in a colour of the theme. */
export function newSeries(series: SeriesItem[]): SeriesItem {
  let number = 1;
  while (series.some(({ name }) => name === `Series ${number}`)) number += 1;
  return {
    name: `Series ${number}`,
    data: ['A', 'B', 'C', 'D', 'E'].map((letter, index) => ({
      name: `Category ${letter}`, value: [40, 65, 85, 55, 75][(index + series.length) % 5],
    })),
  };
}

const PERIODS = ['day', 'week', 'month', 'year'];

const PALETTES = [
  ['#2D3142', '#4F5D75', '#BFC0C0', '#EF8354', '#1B263B'],
  ['#A3C4BC', '#E6B89C', '#ED6A5A', '#F6DFEB', '#C9BBCF'],
  ['#22223B', '#4A4E69', '#9A8C98', '#C9ADA7', '#F2E9E4'],
  ['#A98467', '#6F432A', '#C6AC8F', '#99775C', '#432818'],
  ['#264653', '#2A9D8F', '#E9C46A', '#F4A261', '#E76F51'],
  ['#F72585', '#B5179E', '#7209B7', '#3A0CA3', '#4361EE'],
];

export default function registerSeriesManagerTrait(editor: GrapesJSEditor) {
  editor.TraitManager.addType('series-manager', {
    createInput({ trait, component }: { trait: any; component: GrapesJSComponent }) {
  const el = document.createElement('div');
  el.className = 'series-manager-panel';

      // Parse current series from attributes or default, with robust check
      let series: SeriesItem[] = parseSeries(component.getAttributes()['series']);

    // Track React roots created for palette dropdowns so they can be
    // properly unmounted before the next render (prevents memory leaks).
    let paletteRoots: Array<{ unmount: () => void }> = [];

    // Render the UI
    const render = () => {
  // Unmount any previously mounted palette dropdown React roots
  paletteRoots.forEach(root => { try { root.unmount(); } catch {} });
  paletteRoots = [];
  el.innerHTML = '';
  // Add a title for the section
  const title = document.createElement('div');
  title.textContent = i18n.t('editors.gui.seriesManager.title');
  title.className = 'series-title';
  el.appendChild(title);
  // Add a horizontal line after the title
  const hr = document.createElement('hr');
  hr.className = 'series-title-separator';
  el.appendChild(hr);

  // Detect the chart type (for single-series restriction)
  const isPieOrRadial = ['pie-chart', 'radial-bar-chart'].includes((component as any).get('type'));


        const tokens = readTheme(editor);
        const theme = { primary: tokens['--ds-primary'], surface: tokens['--ds-surface'] };
        const colors = chartColors(series.length, series.map(colorOf), theme);

        series.forEach((s: SeriesItem, idx: number) => {
          const row = document.createElement('div');
          // Collapsible state
          let expanded = true;
          if (typeof s["_expanded"] === "boolean") expanded = s["_expanded"];
          row.className = 'series-row' + (expanded ? '' : ' collapsed');

          // Header bar
          const header = document.createElement('div');
          header.className = 'series-row-header';
          header.style.display = 'flex';
          header.style.alignItems = 'center';
          header.style.justifyContent = 'space-between';
          header.style.cursor = 'pointer';
          header.style.userSelect = 'none';
          header.style.marginBottom = expanded ? '10px' : '0';

          // Chevron icon
          const chevron = document.createElement('span');
          chevron.innerHTML = expanded ? '&#9660;' : '&#9654;';
          chevron.style.fontSize = '16px';
          chevron.style.marginRight = '8px';
          chevron.style.transition = 'transform 0.2s';

          // The series' colour, on a swatch of its own: as the colour of the name, a dark or light one was unreadable
          const swatch = document.createElement('span');
          swatch.className = 'series-row-swatch';
          swatch.setAttribute('aria-hidden', 'true');
          swatch.style.backgroundColor = colors[idx];

          // Series name (inline editable)
          let editingName = false;
          const nameSpan = document.createElement('span');
          nameSpan.className = 'series-row-name';
          nameSpan.textContent = s.name || `Series ${idx + 1}`;
          nameSpan.style.fontWeight = '600';
          nameSpan.style.flex = '1';
          nameSpan.style.overflow = 'hidden';
          nameSpan.style.textOverflow = 'ellipsis';
          nameSpan.style.whiteSpace = 'nowrap';
          nameSpan.style.cursor = 'text';

          // Inline editing logic
          nameSpan.addEventListener('click', (e) => {
            if (editingName) return;
            editingName = true;
            const input = document.createElement('input');
            input.type = 'text';
            input.value = s.name || '';
            input.style.fontWeight = '600';
            input.style.fontSize = '15px';
            input.style.flex = '1';
            input.style.overflow = 'hidden';
            input.style.textOverflow = 'ellipsis';
            input.style.whiteSpace = 'nowrap';
            input.style.border = '1.5px solid hsl(var(--ring))';
            input.style.borderRadius = '4px';
            input.style.padding = '2px 6px';
            input.style.background = 'hsl(var(--background))';
            input.style.margin = '0';
            input.style.minWidth = '60px';
            input.style.maxWidth = '100%';
            input.addEventListener('input', (e: any) => {
              s.name = e.target.value;
            });
            input.addEventListener('blur', () => {
              editingName = false;
              update();
            });
            input.addEventListener('keydown', (e: KeyboardEvent) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                input.blur();
              }
            });
            header.replaceChild(input, nameSpan);
            input.focus();
            input.select();
          });

          // Remove button (in header)
          const removeBtn = document.createElement('button');
          removeBtn.innerHTML = '&times;';
          removeBtn.setAttribute('data-remove', idx.toString());
          removeBtn.type = 'button';
          removeBtn.className = 'remove-btn remove-btn-x';

          header.appendChild(swatch);
          header.appendChild(chevron);
          header.appendChild(nameSpan);
          header.appendChild(removeBtn);
          row.appendChild(header);

          // Details section (collapsible)
          const details = document.createElement('div');
          details.className = 'series-row-details';
          details.style.display = expanded ? 'block' : 'none';

          // (Name label and input removed; now handled inline in header)

          // Data Source (dropdown only)
          const dsLabel = document.createElement('label');
          dsLabel.textContent = i18n.t('editors.gui.seriesManager.dataSource');
          const dsSelect = document.createElement('select');
          dsSelect.setAttribute('data-ds-idx', idx.toString());
          dsSelect.setAttribute('aria-label', dsLabel.textContent);
          const dsBlank = document.createElement('option');
          dsBlank.value = '';
          dsBlank.textContent = i18n.t('editors.gui.traits.chooseClass');
          dsSelect.appendChild(dsBlank);
          // Always use getClassOptions for Data Source
          let dataSourceOptions: Array<{ value: string; name: string }> = [];
          try {
            const classOptions = getClassOptions();
            dataSourceOptions = classOptions.map((opt: any) => ({ value: opt.value, name: opt.label || opt.value }));
          } catch (e) {}
          const { classId, options: fields, label: labelField, data: dataField } = seriesBinding(s);
          dataSourceOptions.forEach(opt => {
            const option = document.createElement('option');
            option.value = opt.value;
            option.textContent = opt.name;
            if (opt.value === classId) option.selected = true;
            dsSelect.appendChild(option);
          });

          const addSelect = (
            labelText: string,
            options: { value: string; label: string }[],
            selected: string,
            onChange: (value: string) => void,
          ): HTMLElement[] => {
            const label = document.createElement('label');
            label.textContent = labelText;
            const select = document.createElement('select');
            select.setAttribute('aria-label', labelText);
            // A value that is no longer offered stays visible: opening the settings must not change the chart.
            const shown = options.some(({ value }) => value === selected)
              ? options
              : [...options, { value: selected, label: i18n.t('editors.gui.conditions.unknown', { name: selected }) }];
            shown.forEach(({ value, label: text }) => select.add(new Option(text, value, false, value === selected)));
            select.addEventListener('change', () => { onChange(select.value); update(); });
            return [label, select];
          };

          const labelSelect = addSelect(
            i18n.t('editors.gui.seriesManager.labelField'),
            [{ value: '', label: i18n.t('editors.gui.seriesManager.chooseField') }, ...fields],
            labelField?.value ?? (s['label-field'] || s['label-field-path'] || ''),
            (value) => {
              setSeriesField(s, 'label-field', value);
              if (!isDateField(fields.find((field) => field.value === value))) delete s['group-by'];
            },
          );

          const groupBySelect = isDateField(labelField)
            ? addSelect(
                i18n.t('editors.gui.traits.groupBy'),
                [
                  { value: '', label: i18n.t('editors.gui.seriesManager.groupByOptions.automatic') },
                  ...PERIODS.map((value) => ({ value, label: i18n.t(`editors.gui.seriesManager.groupByOptions.${value}`) })),
                ],
                s['group-by'] ?? '',
                (value) => { if (value) s['group-by'] = value; else delete s['group-by']; },
              )
            : [];

          const dataSelect = addSelect(
            i18n.t('editors.gui.seriesManager.dataField'),
            [
              { value: '', label: i18n.t('editors.gui.numberOfRecords') },
              ...fields.filter((field: FieldOption) => field.isNumeric || field === dataField),
            ],
            dataField?.value ?? (s['data-field'] || s['data-field-path'] || ''),
            (value) => setSeriesField(s, 'data-field', value),
          );

          const chartAggregation = component.getAttributes().aggregation;
          const aggregationSelect = addSelect(
            i18n.t('editors.gui.traits.aggregation'),
            getAggregationOptions(),
            s.aggregation || chartAggregation || '',
            (value) => {
              // An older line chart has one setting for all its series: each takes its own copy.
              if (chartAggregation) {
                series.forEach((one) => { one.aggregation ||= chartAggregation; });
                component.addAttributes({ aggregation: '' });
              }
              if (value) s.aggregation = value; else delete s.aggregation;
            },
          );

          const filterLabel = document.createElement('label');
          filterLabel.textContent = i18n.t('editors.gui.conditions.title');
          const filterEditor = createConditionEditor({
            classId,
            value: s.filter,
            onChange: (filter) => {
              if (filter) s.filter = filter; else delete s.filter;
              // Without a render of the settings, which would close the row being filled in.
              persistSeries(true);
              component.renderReactChart?.();
            },
          });

          // Endpoint (text input, optional)
          const endpointLabel = document.createElement('label');
          endpointLabel.textContent = i18n.t('editors.gui.seriesManager.endpoint');
          const endpointInput = document.createElement('input');
          endpointInput.type = 'text';
          endpointInput.value = s['data-endpoint'] || '';
          endpointInput.placeholder = i18n.t('editors.gui.seriesManager.endpointPlaceholder');
          endpointInput.setAttribute('data-endpoint-idx', idx.toString());
          endpointInput.style.width = '100%';
          endpointInput.style.margin = '4px 0 8px 0';
          markEndpointInput(endpointInput, endpointInput.value);

          // Color (GrapesJS-style: text + preview + popover picker, no alpha)

          const colorLabel = document.createElement('label');
          colorLabel.textContent = i18n.t('editors.gui.seriesManager.color');
          let colorInputContainer: HTMLElement;
          if (isPieOrRadial) {
            // Dropdown for palette sets (list of lists)
            colorInputContainer = document.createElement('div');
            colorInputContainer.className = 'color-picker-container';
            // First the colours of the theme, then those in use when they are not one of the sets.
            const current = paletteOf(s);
            const known = PALETTES.some((palette) => palette.join() === current.join());
            const palettes = [chartColors(5, [], theme), ...(current.length && !known ? [current] : []), ...PALETTES];
            const value = palettes.findIndex((palette) => palette.join() === current.join());
            // Mount React PaletteDropdown
            import('./mountPaletteDropdown').then(({ mountPaletteDropdown }) => {
              const paletteRoot = mountPaletteDropdown({
                container: colorInputContainer,
                palettes,
                value: Math.max(value, 0),
                onChange: (idx: number) => {
                  clearColors(s);
                  if (idx > 0) {
                    s.palette = palettes[idx];
                    s.color = palettes[idx][0];
                  }
                  update();
                },
              });
              paletteRoots.push(paletteRoot);
            });
          } else {
            // Improved stylish hex input + color preview + popover color picker
            colorInputContainer = document.createElement('div');
            colorInputContainer.className = 'color-picker-container';
            colorInputContainer.style.position = 'relative';
            const hexInput = document.createElement('input');
            hexInput.type = 'text';
            hexInput.value = colorOf(s) ?? '';
            hexInput.placeholder = i18n.t('editors.gui.seriesManager.themeColor');
            hexInput.setAttribute('data-color-idx', idx.toString());
            hexInput.style.width = '110px';
            hexInput.style.marginRight = '8px';
            // Color preview box
            const colorBox = document.createElement('div');
            colorBox.className = 'color-box';
            colorBox.style.background = colors[idx];
            colorBox.title = i18n.t('editors.gui.seriesManager.pickColor');
            colorBox.style.display = 'inline-block';
            colorBox.style.width = '28px';
            colorBox.style.height = '28px';
            colorBox.style.border = '1.5px solid hsl(var(--ring))';
            colorBox.style.borderRadius = '4px';
            colorBox.style.cursor = 'pointer';
            colorBox.style.verticalAlign = 'middle';
            colorBox.style.marginLeft = '2px';
            colorBox.style.position = 'relative';

            let popover: HTMLElement | null = null;
            function closePopover() {
              if (popover) {
                popover.remove();
                popover = null;
                document.removeEventListener('mousedown', handleDocumentMouseDown, true);
              }
            }
            function handleDocumentMouseDown(ev: MouseEvent) {
              if (!popover) return;
              const target = ev.target as Node;
              if (popover.contains(target) || target === colorBox) return;
              closePopover();
            }
            colorBox.addEventListener('click', (e) => {
              // Only one popover at a time
              closePopover();
              popover = document.createElement('div');
              popover.style.position = 'absolute';
              popover.style.zIndex = String(Z_INDEX.DROPDOWN);
              popover.style.bottom = '38px';
              popover.style.background = 'hsl(var(--popover))';
              popover.style.border = '1.5px solid hsl(var(--ring))';
              popover.style.borderRadius = '8px';
              popover.style.boxShadow = 'var(--shadow-elevation-2)';
              popover.style.padding = '8px';
              popover.style.display = 'flex';
              popover.style.justifyContent = 'center';
              popover.style.alignItems = 'center';
              popover.style.minWidth = '140px';
              popover.style.maxWidth = '180px';
              popover.style.minHeight = '60px';
              popover.style.transform = 'translateY(-8px)';
              // Auto-position left or right based on available space
              const boxRect = colorBox.getBoundingClientRect();
              const parentRect = colorInputContainer.getBoundingClientRect();
              const popoverWidth = 160; // reduced estimate
              const spaceRight = window.innerWidth - boxRect.right;
              const spaceLeft = boxRect.left;
              if (spaceRight > popoverWidth || spaceRight > spaceLeft) {
                popover.style.left = '0';
              } else {
                popover.style.right = '0';
              }
              const picker = document.createElement('hex-color-picker');
              picker.setAttribute('color', colors[idx]);
              picker.addEventListener('color-changed', (ev: any) => {
                const val = ev.detail.value;
                hexInput.value = val;
                colorBox.style.background = val;
                s.color = val;
                s['color-chosen'] = true;
                update();
              });
              popover.appendChild(picker);
              colorInputContainer.appendChild(popover);
              setTimeout(() => {
                document.addEventListener('mousedown', handleDocumentMouseDown, true);
              }, 0);
            });
            hexInput.addEventListener('input', (e: any) => {
              const val = e.target.value.trim();
              if (/^#[0-9a-fA-F]{3,8}$/.test(val)) {
                colorBox.style.background = val;
                s.color = val;
                s['color-chosen'] = true;
                update();
              }
            });
            colorInputContainer.appendChild(hexInput);
            colorInputContainer.appendChild(colorBox);
            if (colorOf(s)) {
              const reset = document.createElement('button');
              reset.type = 'button';
              reset.className = 'series-theme-color';
              reset.textContent = i18n.t('editors.gui.seriesManager.useThemeColor');
              reset.onclick = () => { clearColors(s); update(); };
              colorInputContainer.appendChild(reset);
            }
          }

          // Append all fields to details
          details.appendChild(dsLabel);
          details.appendChild(dsSelect);
          details.append(...labelSelect, ...groupBySelect, ...dataSelect, ...aggregationSelect);
          details.appendChild(filterLabel);
          details.appendChild(filterEditor);
          details.appendChild(endpointLabel);
          details.appendChild(endpointInput);
          details.appendChild(colorLabel);
          details.appendChild(colorInputContainer);

          row.appendChild(details);

          // Toggle expand/collapse
          header.addEventListener('click', (e) => {
            const target = e.target as HTMLElement;
            // Only toggle if not clicking the remove button or the name span/input
            if (target.classList.contains('remove-btn') || target === nameSpan || target.tagName === 'INPUT') return;
            expanded = !expanded;
            s["_expanded"] = expanded;
            details.style.display = expanded ? 'block' : 'none';
            chevron.innerHTML = expanded ? '&#9660;' : '&#9654;';
            header.style.marginBottom = expanded ? '10px' : '0';
            if (expanded) {
              row.classList.remove('collapsed');
            } else {
              row.classList.add('collapsed');
            }
          });

          el.appendChild(row);
        });

        // Add button (disabled/hidden for PieChart and RadialBarChart if already one series)
    if (!(isPieOrRadial && series.length >= 1)) {
      const addBtn = document.createElement('button');
      addBtn.innerHTML = '<span class="add-btn-plus">&#43;</span>';
      addBtn.type = 'button';
      addBtn.className = 'add-btn add-btn-circle';
      addBtn.title = i18n.t('editors.gui.seriesManager.addSeries');
      addBtn.onclick = () => {
        series.push(newSeries(series));
        update();
      };
      el.appendChild(addBtn);
    }
      };

      // Update component attribute when changed
      const persistSeries = (silent = false) => {
        // Output kebab-case keys for data binding, and keep 'data' property for chart rendering
        const cleanSeries = series.map((s: any) => ({ ...s }));
        const seriesStr = JSON.stringify(cleanSeries);
        component.addAttributes({ series: seriesStr });
        // Also update the trait value directly for GrapesJS persistence
        if (typeof (component as any).set === 'function') {
          if (silent) {
            (component as any).set('series', seriesStr, { silent: true });
          } else {
            (component as any).set('series', seriesStr);
          }
        }
        if (!silent && typeof (component as any).trigger === 'function') {
          (component as any).trigger('change:series');
        }
      };

      const update = () => {
        persistSeries(false);
        render();
      };

      // Listen for remove and input changes
      el.addEventListener('click', (e: Event) => {
        const target = e.target as HTMLElement | null;
        if (target && target instanceof HTMLElement && target.dataset.remove !== undefined) {
          series.splice(Number(target.dataset.remove), 1);
          update();
        }
      });
      el.addEventListener('input', (e: Event) => {
        const target = e.target as HTMLInputElement | HTMLSelectElement | null;
        if (!target) return;
        // Data Source
        if (target.tagName === 'SELECT' && target.dataset.dsIdx !== undefined) {
          const idx = Number(target.dataset.dsIdx);
          series[idx]['data-source'] = target.value;
          // Reset label-field and data-field when data-source changes
          setSeriesField(series[idx], 'label-field', '');
          setSeriesField(series[idx], 'data-field', '');
          delete series[idx]['group-by'];
          update(); // This will re-render and update the dropdowns
        }
        // Endpoint
        if (target.tagName === 'INPUT' && target.dataset.endpointIdx !== undefined) {
          const idx = Number(target.dataset.endpointIdx);
          const input = target as HTMLInputElement;
          markEndpointInput(input, input.value);
          // An invalid value is shown as such and not saved; the last valid one stays.
          if (setSeriesEndpoint(series[idx], input.value)) persistSeries(true);
        }
        // Color
        if (target.type === 'color' && target.dataset.colorIdx !== undefined) {
          const idx = Number(target.dataset.colorIdx);
          series[idx].color = target.value;
          update();
        }
      });

      render();
      return el;
    },
    onEvent({ elInput, component }: { elInput: HTMLElement; component: GrapesJSComponent }) {
      // No-op: handled in createInput
    }
  });
}

