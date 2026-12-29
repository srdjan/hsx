/** JSX source for applications that use literal HTML and HSX attributes only. */
import {
  Fragment as StandardFragment,
  type JSX as Standard,
  plainJsx,
} from "./jsx-runtime.ts";

type BaseIntrinsicElements = Standard.BaseIntrinsicElements;

export declare namespace JSX {
  export type Element = Standard.Element;
  export type ElementChildrenAttribute = Standard.ElementChildrenAttribute;
  export interface IntrinsicElements extends BaseIntrinsicElements {}
}

export const Fragment = StandardFragment;
export const jsx = plainJsx;
export const jsxs = jsx;
export const jsxDEV = jsx;
