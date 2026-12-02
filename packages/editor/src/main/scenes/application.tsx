import React from 'react';
import { DeepPartial } from 'redux';
import { Canvas, CanvasComponent } from '../components/canvas/canvas';
import { CanvasContext, CanvasProvider } from '../components/canvas/canvas-context';
import { Editor } from '../components/canvas/editor';
import { KeyboardEventListener } from '../components/canvas/keyboard-eventlistener';
import { DraggableLayer } from '../components/draggable/draggable-layer';
import { I18nProvider } from '../components/i18n/i18n-provider';
import { Sidebar } from '../components/sidebar/sidebar-component';
import { PartialModelState } from '../components/store/model-state';
import { ModelStore, StoreProvider } from '../components/store/model-store';
import { Styles } from '../components/theme/styles';
import { Theme } from '../components/theme/theme';
import { PropertiesPanel } from '../components/properties-panel';
import { UpdatePane } from '../components/update-pane/update-pane';
import { AssociationPopupComponent } from '../components/association-popup/association-popup';
import { ILayer } from '../services/layouter/layer';
import { Locale } from '../services/editor/editor-types';
import { Layout } from './application-styles';
import { RootContext, RootProvider } from '../components/root/root-context';
import { UMLModel } from '../typings';
import { Patcher } from '../services/patcher';
import { MouseEventListener } from '../components/canvas/mouse-eventlistener';
import { settingsService, ClassNotation } from '../services/settings/settings-service';
import { ComponentEditDialog } from '../packages/uml-component-diagram/component-edit-dialog';

type Props = {
  patcher: Patcher<UMLModel>;
  state?: PartialModelState;
  styles?: DeepPartial<Styles>;
  locale?: Locale;
};

type State = {
  canvas: ILayer | null;
  root: HTMLDivElement | null;
  usePropertiesPanel: boolean;
  classNotation: ClassNotation;
};

const initialState: State = Object.freeze({
  canvas: null,
  root: null,
  usePropertiesPanel: settingsService.shouldUsePropertiesPanel(),
  classNotation: settingsService.getClassNotation(),
});

export class Application extends React.Component<Props, State> {
  state = { ...initialState };

  store?: ModelStore;

  private resolveInitialized: () => void = () => undefined;
  private initializedPromise: Promise<void> = new Promise((resolve) => {
    this.resolveInitialized = resolve;
  });
  private unsubscribeSettings?: () => void;

  componentDidMount() {
    this.unsubscribeSettings = settingsService.onSettingsChange((settings) => {
      this.setState({
        usePropertiesPanel: settings.usePropertiesPanel,
        classNotation: settings.classNotation,
      });
    });
  }

  componentWillUnmount() {
    this.unsubscribeSettings?.();
  }

  setCanvas = (ref: CanvasComponent) => {
    if (ref && ref.layer.current) {
      this.setState({ canvas: { ...ref, layer: ref.layer.current } });
    }
  };

  setLayout = (ref: HTMLDivElement) => {
    if (ref) {
      this.setState({ root: ref });
    }
  };

  render() {
    const canvasContext: CanvasContext | null = this.state.canvas ? { canvas: this.state.canvas } : null;
    const rootContext: RootContext | null = this.state.root ? { root: this.state.root } : null;

    return (
      <CanvasProvider value={canvasContext}>
        <RootProvider value={rootContext}>
          <StoreProvider
            initialState={this.props.state}
            patcher={this.props.patcher}
            ref={(ref) => {
              this.store ??= ref as ModelStore;
              this.resolveInitialized();
            }}
          >
            <I18nProvider locale={this.props.locale}>
              <Theme styles={this.props.styles}>
                <Layout className="apollon-editor" ref={this.setLayout}>
                  {rootContext && (
                    <>
                      <div style={{ flex: '1 1 0%', minWidth: 0, position: 'relative', display: 'flex' }}>
                        <DraggableLayer>
                          {canvasContext && (
                            <>
                              {!this.state.usePropertiesPanel && <UpdatePane />}
                              <AssociationPopupComponent />
                              <Sidebar />
                              <KeyboardEventListener />
                            </>
                          )}
                          <Editor>
                            <Canvas ref={this.setCanvas} />
                          </Editor>
                          {canvasContext && (
                            <MouseEventListener />
                          )}
                        </DraggableLayer>
                      </div>
                      {canvasContext && this.state.usePropertiesPanel && <PropertiesPanel />}
                      {canvasContext && <ComponentEditDialog />}
                    </>
                  )}
                </Layout>
              </Theme>
            </I18nProvider>
          </StoreProvider>
        </RootProvider>
      </CanvasProvider>
    );
  }

  get initialized(): Promise<void> {
    return this.initializedPromise;
  }
}
