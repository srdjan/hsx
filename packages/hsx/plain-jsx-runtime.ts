/**
 * Set `jsxImportSource` to `@srdjan/hsx/plain` to use HTML and HSX attributes
 * without Semantik aliases. Each element keeps the rules of its JSX source
 * when you pass it to a component from another source.
 *
 * @module
 */
import {
  Fragment as StandardFragment,
  type JSX as Standard,
  plainJsx,
} from "./jsx-runtime.ts";

type BaseIntrinsicElements = Standard.BaseIntrinsicElements;

/** Types for the plain JSX source. */
export declare namespace JSX {
  /** Plain and standard JSX expressions produce the same element type. */
  export type Element = Standard.Element;
  /** Identifies the prop that receives JSX children. */
  export type ElementChildrenAttribute = Standard.ElementChildrenAttribute;
  /** HTML and HSX attributes for each tag, without Semantik aliases. */
  export interface IntrinsicElements extends BaseIntrinsicElements {}
}

/** Groups children without a wrapper element. */
export const Fragment: typeof StandardFragment = StandardFragment;
/** Creates an element with plain JSX attributes. */
export const jsx: typeof plainJsx = plainJsx;
/** JSX transform entry point for multiple children. */
export const jsxs: typeof plainJsx = jsx;
/** JSX transform entry point for development. */
export const jsxDEV: typeof plainJsx = jsx;
