/**
 * Values and handlers a view renders, produced by the view models (features/<feature>/viewModel.js).
 *
 * The view models were ported from the untyped mockup, so this type is deliberately loose.
 * As each feature moves onto the real API it gets its own typed props instead.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ViewModel = Record<string, any>;

export interface ViewProps {
  v: ViewModel;
}

/** One row of a list in the view model (loosely typed, see ViewModel). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Item = any;
