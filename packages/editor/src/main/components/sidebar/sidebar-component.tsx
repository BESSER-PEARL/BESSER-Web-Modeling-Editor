import React, { Component, ComponentClass } from 'react';
import { connect } from 'react-redux';
import { compose } from 'redux';
import { EditorRepository } from '../../services/editor/editor-repository';
import { ApollonMode, ApollonView } from '../../services/editor/editor-types';
import { CreatePane } from '../create-pane/create-pane';
import { I18nContext } from '../i18n/i18n-context';
import { localized } from '../i18n/localized';
import { ModelState } from '../store/model-state';
import { Container, ResizeHandle } from './sidebar-styles';
import { SelectableState } from '../../services/uml-element/selectable/selectable-types';
import { settingsService } from '../../services/settings/settings-service';
import { LayouterRepository } from '../../services/layouter/layouter-repository';
import { PreviewElement } from '../../packages/compose-preview';

declare global {
  interface Window {
    apollon?: any;
  }
}

type OwnProps = {};

type StateProps = {
  readonly: boolean;
  mode: ApollonMode;
  view: ApollonView;
  selected: SelectableState;
  diagramType: string;
  palette: PreviewElement[];
};

type DispatchProps = {
  changeView: typeof EditorRepository.changeView;
  layout: typeof LayouterRepository.layout;
};

type Props = OwnProps & StateProps & DispatchProps & I18nContext;

const enhance = compose<ComponentClass<OwnProps>>(
  localized,
  connect<StateProps, DispatchProps, OwnProps, ModelState>(
    (state) => {
      return {
        readonly: state.editor.readonly,
        mode: state.editor.mode,
        view: state.editor.view,
        selected: state.selected,
        diagramType: state.diagram.type,
        palette: state.palette,
      };
    },
    {
      changeView: EditorRepository.changeView,
      layout: LayouterRepository.layout,
    },
  ),
);

const MIN_SIDEBAR_WIDTH = 128;
const MAX_SIDEBAR_WIDTH = 1000;
const RESIZE_STEP = 16;

interface SidebarComponentState {
  sidebarWidth: number;
  showIcon: boolean;
}

/** Width for the widest top-level palette item, including room for the focus ring. */
export const userPaletteWidth = (palette: PreviewElement[]): number | undefined => {
  const widths = palette.filter(item => !item.owner && Number.isFinite(item.bounds?.width) && item.bounds.width > 0)
    .map(item => item.bounds.width);
  return widths.length ? Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.ceil(Math.max(...widths) + 24))) : undefined;
};

export class SidebarComponent extends Component<Props, SidebarComponentState> {
  private userResized = false;
  constructor(props: Props) {
    super(props);
    this.state = {
      sidebarWidth: 250,
      showIcon: settingsService.shouldShowIconView(),
    };
  }

  componentDidMount() {
    this.enforceUserDiagramIconView();
    this.sizeUserPalette();
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.diagramType !== this.props.diagramType) {
      this.userResized = false;
      this.enforceUserDiagramIconView();
    }
    if (prevProps.palette !== this.props.palette || prevProps.diagramType !== this.props.diagramType) {
      this.sizeUserPalette();
    }
  }

  private sizeUserPalette() {
    if (this.userResized || !this.props.diagramType.includes('User')) return;
    const width = userPaletteWidth(this.props.palette);
    if (width !== undefined && width !== this.state.sidebarWidth) this.setState({ sidebarWidth: width });
  }

  /**
   * User Profile diagrams are only meaningful in icon view: each box shows its
   * metamodel class icon, and several classes (User, Competence, Accessibility)
   * have no attribute rows at all, so in normal view they render as bare, empty
   * boxes. Force icon view on when a User diagram is shown, then re-layout so
   * the change actually takes effect — mirroring handleToggleIconMode. The
   * missing layout() call is why agent-injected user models rendered as blank
   * boxes: the flag flipped during render but the already-laid-out canvas kept
   * the normal view.
   */
  private enforceUserDiagramIconView() {
    const isUserDiagram = this.props.diagramType.includes('User');
    if (isUserDiagram && !settingsService.shouldShowIconView()) {
      settingsService.updateSetting('showIconView', true);
      this.setState({ showIcon: true });
      this.props.layout();
    }
  }

  render() {
    const { readonly, mode, view, diagramType, translate, changeView } = this.props;
    const { sidebarWidth, showIcon } = this.state;
    const isUserDiagram = diagramType.includes('User');
    const isObjectDiagram = diagramType.includes('Object') || isUserDiagram;
    const shouldUseIconMode = isUserDiagram ? true : showIcon;
    if (readonly || mode === ApollonMode.Assessment) return null;

    // Sidebar content
    const sidebarContent = (
      <div
        id="modeling-editor-sidebar"
        data-cy="modeling-editor-sidebar"
        ref={this.handleSidebarRef}
        style={{
          width: sidebarWidth,
          minWidth: 128,
          maxWidth: 1000,
          resize: 'none',
          overflow: 'auto',
          borderRight: '1px solid var(--apollon-gray, #e9ecef)',
        }}
      >
        {mode === ApollonMode.Exporting && (
          <div className="dropdown" style={{ width: 128 }}>
            <select
              value={view}
              onChange={e => changeView(e.target.value as ApollonView)}
              color="primary"
            >
              <option value={ApollonView.Modelling}>{translate('views.modeling')}</option>
              <option value={ApollonView.Exporting}>{translate('views.interactive')}</option>
            </select>
          </div>
        )}
        {view === ApollonView.Modelling ? (
          <>

            {(isObjectDiagram && !isUserDiagram) && (
              <label
                htmlFor="toggleIconMode"
                style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '8px 4px 6px', fontSize: 12, lineHeight: 1.3, cursor: 'pointer' }}
              >
                <input
                  id="toggleIconMode"
                  type="checkbox"
                  checked={shouldUseIconMode}
                  onChange={this.handleToggleIconMode}
                  style={{ margin: 0, flexShrink: 0, accentColor: 'var(--apollon-primary, #2a8fbd)' }}
                />
                {translate('views.iconMode')}
              </label>
            )}
            {/* Force CreatePane to rerender when showIcon changes by using key */}
            <CreatePane key={isUserDiagram ? (showIcon ? 'user-icon' : 'user-initial') : (shouldUseIconMode ? 'icon' : 'default')} />
          </>
        ) : (
          <label htmlFor="toggleInteractiveElementsMode">
            <input
              id="toggleInteractiveElementsMode"
              type="checkbox"
              checked={view === ApollonView.Exporting}
              onChange={this.toggleInteractiveElementsMode}
            />
            {translate('views.highlight')}
          </label>
        )}
      </div>
    );

    // Resize handle
    const resizeHandle = (
      <ResizeHandle
        onMouseDown={this.handleResizeMouseDown}
        onKeyDown={this.handleResizeKeyDown}
        role="separator"
        aria-orientation="vertical"
        aria-label={translate('sidebar.resize') || 'Resize palette'}
        aria-valuenow={Math.round(sidebarWidth)}
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={MAX_SIDEBAR_WIDTH}
        tabIndex={0}
      />
    );

    return (
      <div style={{ display: 'flex', flexDirection: 'row', height: '100%' }}>
        {sidebarContent}
        {resizeHandle}
      </div>
    );
  }

  handleSidebarRef = (el: HTMLDivElement | null) => {
    if (el && !this.props.diagramType.includes('User') && this.state.sidebarWidth === 250) {
      // Only set initial width once
      const rect = el.getBoundingClientRect();
      if (rect.width > 150) {
        el.style.width = 'auto';
        const autoWidth = el.getBoundingClientRect().width;
        el.style.width = '';
        this.setState({ sidebarWidth: autoWidth });
      }
    }
  };

  handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    // Arrow keys would otherwise also move the selected canvas elements.
    e.stopPropagation();
    this.userResized = true;
    const delta = e.key === 'ArrowRight' ? RESIZE_STEP : -RESIZE_STEP;
    this.setState(({ sidebarWidth }) => ({
      sidebarWidth: Math.min(Math.max(sidebarWidth + delta, MIN_SIDEBAR_WIDTH), MAX_SIDEBAR_WIDTH),
    }));
  };

  handleResizeMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    this.userResized = true;
    document.body.style.cursor = 'col-resize';
    const startX = e.clientX;
    const startWidth = this.state.sidebarWidth;
    const onMouseMove = (moveEvent: MouseEvent) => {
      const newWidth = Math.min(
        Math.max(startWidth + moveEvent.clientX - startX, 128),
        1000,
      );
      this.setState({ sidebarWidth: newWidth });
    };
    const onMouseUp = () => {
      document.body.style.cursor = '';
      const sidebarElement = document.getElementById('modeling-editor-sidebar');
      if (sidebarElement) {
        const contentWidth = sidebarElement.scrollWidth;
        if (this.state.sidebarWidth >= contentWidth) {
          this.setState({ sidebarWidth: contentWidth });
        }
      }
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  toggleInteractiveElementsMode = (event: React.FormEvent<HTMLInputElement>) => {
    const { checked } = event.currentTarget;
    const view: ApollonView = checked ? ApollonView.Exporting : ApollonView.Highlight;
    this.props.changeView(view);
  };

  handleToggleIconMode = () => {
    const newValue = !this.state.showIcon;
    settingsService.updateSetting('showIconView', newValue);
    this.setState({ showIcon: newValue });
    
    // Force re-render of the entire diagram by triggering a layout refresh
    // This will cause all components to re-render and check their visibility conditions
    this.props.layout();
  };

}

export const Sidebar = enhance(SidebarComponent);
