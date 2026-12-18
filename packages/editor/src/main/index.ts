/**
 * Main entry point for the BESSER Web Modeling Editor package.
 *
 * This file serves as a "barrel export" that creates a clean, well-organized public API
 * by selectively re-exporting functionality from various internal modules. The goal is to:
 *
 * - Provide a single, convenient entry point for package consumers
 * - Expose only the necessary public API while keeping internal implementation details private
 * - Maintain type safety through TypeScript type exports
 * - Support backward compatibility through compatibility exports
 * - Allow internal refactoring without breaking the public interface
 */

// Export all type definitions and interfaces used throughout the package
// Provides TypeScript users with access to all data structures and type contracts
export * from './typings';

// Export the main editor component and its related functionality
// This is the primary entry point for users who want to embed the UML editor
export * from './apollon-editor';
export { sanitizeSvg } from './utils/sanitize-svg';

// Export the headless ELK auto-layout helper (pure model -> laid-out model)
export { layoutModel } from './services/layouter/model-layout';

// Export compatibility helper functions
// These utilities help with backward compatibility and cross-version support
export * from './compat/helpers';

// Export the class-diagram association navigability rules (legacy defaults,
// "at least one navigable end", composition part end always navigable)
export * from './packages/common/uml-association/uml-association-navigability';

// Export the diagram bridge service
// Handles communication between different parts of the editor and external integrations
export * from './services/diagram-bridge';

// Export the settings service
// Provides configuration management for standalone applications
export * from './services/settings/settings-service';

// Export the on-demand loader for non-English UI labels
export { loadLocale, I18nProvider } from './components/i18n/i18n-provider';

// Export BPMN flow semantics + validation (consumed by the webapp's BPMN
// import / export + the Phase C vitest coverage).
export * from './packages/bpmn/bpmn-flow/bpmn-flow-semantics';
export * from './packages/bpmn/bpmn-flow/bpmn-flow-validator';

// Export the BPMN common attribute types and helpers, including the agentic
// BPMN attributes (BPMNAgentRole / BPMNReflectionMode / clampTrustScore) and the
// governance DSL generator.
export * from './packages/bpmn/common/types';
export * from './packages/bpmn/common/governance-dsl';

// Export the agentic Component-diagram stereotype vocabulary (mirrors the
// BESSER `uml_component/agentic.py` enums) and its token helpers.
export * from './packages/uml-component-diagram/component-tokens';

// Export the multiplicity helpers used by the ER-notation rendering
// (parseMultiplicity / toERCardinality). Pure functions, safe to import
// from tests and from consumer webapps.
export * from './packages/common/uml-association/multiplicity';

// Export the agent-model normalizer (flat → canonical nested transition shape).
// plus the agent-components migration (elements / legacy agentComponents → components).
// Pure functions, used by the webapp to normalize models that bypass the editor
// (e.g. agentBaseModels snapshots written straight to localStorage).
export { normalizeAgentModel, normalizeAgentComponents } from './packages/agent-state-diagram/normalize-agent-model';

// Agent element / component type names, so consumers don't re-declare the string constants.
export { AgentElementType, AgentRelationshipType, AgentComponentType } from './packages/agent-state-diagram';

// Default predefined type of a new agent transition ('auto'), so model
// generators emit the same transition the editor creates.
export { NEW_TRANSITION_PREDEFINED_TYPE } from './packages/agent-state-diagram/agent-state-transition/agent-state-transition';

// Export the canonical LLM provider list so the webapp derives its dropdown,
// its stored-config union, and its localStorage whitelist from one array
// instead of re-declaring the key set in every consumer.
export {
  AGENT_LLM_PROVIDERS,
  LEGACY_AGENT_LLM_PROVIDER_ALIASES,
  ACCEPTED_AGENT_LLM_PROVIDERS,
  NON_CHAT_AGENT_LLM_PROVIDERS,
  isAcceptedAgentLLMProvider,
  canonicalizeAgentLLMProvider,
} from './packages/agent-state-diagram/agent-llm/agent-llm';
export type {
  AgentLLMProviderType,
  LegacyAgentLLMProviderType,
} from './packages/agent-state-diagram/agent-llm/agent-llm';

// Export only the Patch type (not the implementation) for type safety
// Used when working with patching operations in TypeScript
export type { Patch } from './services/patcher';

// Public type for the agent-diagram linker callback object; the host
// implements this and passes it to `editor.setAgentDiagramLinker`.
export type { AgentDiagramLinker } from './components/agent-diagram-linker/AgentDiagramLinkerContext';

// Public types for the cross-diagram element-picker provider; the host
// implements `ElementPickerProvider` and passes it to
// `editor.setElementPickerProvider` (see `useElementPickerProvider`).
export type { ElementPickerProvider, PickableElement } from './components/element-picker/ElementPickerContext';

// Public types for the derived-element lineage provider; the host implements
// `LineageProvider` and passes it to `editor.setLineageProvider`.
export type { LineageProvider, ResolvedSource } from './components/lineage/LineageContext';

// Public type for the traceability provider; the host implements `TraceabilityProvider` and passes it to
// `editor.setTraceabilityProvider` so element popups link to the element's traceability.
export type { TraceabilityProvider } from './components/traceability/TraceabilityContext';
export type { GatewayGovernanceRequest } from './components/gateway-governance/GatewayGovernanceContext';

// Export only the UMLModelCompat type for compatibility purposes
// Provides type definitions for compatibility with different UML model versions
export type { UMLModelCompat } from './compat';

// Export the supported-locale enum so consumers (the webapp language selector)
// can drive the editor's UI language via the `locale` setter.
export { Locale } from './services/editor/editor-types';

// User-profile modeling: which metamodel attributes are hidden from the
// modeling frontend (editor-only concrete syntax; the model still transmits
// them as placeholders). Consumed by the webapp's User Profile form.
export {
  HIDDEN_USER_MODEL_ATTRIBUTES,
  isHiddenUserModelAttribute,
} from './packages/user-modeling/hidden-attributes';

// User-profile modeling: which grouping classes are hidden from the CANVAS
// (empty containers whose children attach directly under User). Display-only —
// the transmitted model still contains them. Consumed by the webapp.
export {
  HIDDEN_USER_MODEL_CONTAINERS,
  isHiddenUserModelContainer,
} from './packages/user-modeling/hidden-containers';

// User-profile modeling: per-element personalization spec (content /
// presentation / modality) attached to profile + attribute elements. Replaces
// the separate agent-config personalization tab; consumed by the webapp form
// and aggregation.
export type {
  UserPersonalizationSpec,
  UserPresentationSpec,
  UserModalitySpec,
  UserContentSpec,
  UserGuiPresentationSpec,
  UserGuiPersonalizationSpec,
} from './packages/user-modeling/personalization-spec';
export {
  isUserPersonalizationSpec,
  isPersonalizationSpecEmpty,
} from './packages/user-modeling/personalization-spec';
// Export the port direction enum used by the public relationship typings, so
// consumers that build models can type `source.direction` / `target.direction`.
export { Direction } from './services/uml-element/uml-element-port';

export { PersonalizationEditor } from './packages/user-modeling/personalization/PersonalizationEditor';
export { getSuggestedPersonalizationFields } from './packages/user-modeling/personalization/personalization-field-config';
export { PERSONALIZATION_OPTIONS, cleanPersonalizationSpec } from './packages/user-modeling/personalization-spec';
