import { assertEquals, assertExists } from "@std/assert";
import { DOMParser } from "@b-fuze/deno-dom";
import { h } from "preact";
import type { Renderable } from "@srdjan/hsx/core";
import { fail, ok } from "../result.ts";
import type { Widget } from "../widget.ts";

type ElementLike = {
  appendChild(node: unknown): unknown;
  insertBefore(node: unknown, reference: unknown): unknown;
  querySelector(selector: string): ElementLike | null;
  querySelectorAll(selector: string): { readonly length: number };
  setAttribute(name: string, value: string): void;
  textContent: string;
  readonly firstChild: unknown;
};

class FakeShadowRoot {
  constructor(readonly root: ElementLike) {}

  querySelector(selector: string): ElementLike | null {
    return this.root.querySelector(selector);
  }

  querySelectorAll(selector: string): { readonly length: number } {
    return this.root.querySelectorAll(selector);
  }

  prepend(node: unknown): void {
    this.root.insertBefore(node, this.root.firstChild);
  }

  appendChild(node: unknown): unknown {
    return this.root.appendChild(node);
  }
}

class FakeHTMLElement {
  readonly attributes = new Map<string, string>();
  readonly lightRoot: ElementLike;
  isConnected = true;
  attachedShadow?: FakeShadowRoot;

  constructor() {
    this.lightRoot = globalThis.document.createElement(
      "div",
    ) as unknown as ElementLike;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  attachShadow(): FakeShadowRoot {
    this.attachedShadow = new FakeShadowRoot(
      globalThis.document.createElement("div") as unknown as ElementLike,
    );
    return this.attachedShadow;
  }

  querySelector(selector: string): ElementLike | null {
    return this.lightRoot.querySelector(selector);
  }

  appendChild(node: unknown): unknown {
    return this.lightRoot.appendChild(node);
  }
}

Deno.test("custom elements validate, render, style, observe, and deduplicate", async () => {
  const doc = new DOMParser().parseFromString(
    "<html><body></body></html>",
    "text/html",
  );
  const definitions = new Map<string, CustomElementConstructor>();
  const errors: unknown[][] = [];
  const original = {
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    ShadowRoot: globalThis.ShadowRoot,
    customElements: globalThis.customElements,
    consoleError: console.error,
  };

  try {
    Object.assign(globalThis, {
      document: doc,
      HTMLElement: FakeHTMLElement,
      ShadowRoot: FakeShadowRoot,
      customElements: {
        get: (name: string) => definitions.get(name),
        define: (name: string, constructor: CustomElementConstructor) => {
          definitions.set(name, constructor);
        },
      },
    });
    console.error = (...values: unknown[]) => errors.push(values);
    const { toCustomElement } = await import(
      `./preact-element.ts?case=${crypto.randomUUID()}`
    );
    const shadowWidget: Widget<{ name: string }> = {
      tag: "hsx-shadow-test",
      styles: "p { color: red; }",
      shadow: "open",
      observed: ["name"],
      props: {
        validate(raw) {
          return typeof raw === "object" && raw !== null &&
              typeof (raw as { name?: unknown }).name === "string"
            ? ok({ name: (raw as { name: string }).name })
            : fail({ tag: "validation_error", message: "name required" });
        },
      },
      render: ({ name }) => h("p", null, name) as unknown as Renderable,
    };

    toCustomElement(shadowWidget);
    toCustomElement(shadowWidget);
    assertEquals(definitions.size, 1);
    const ShadowElement = definitions.get(shadowWidget.tag);
    assertExists(ShadowElement);
    assertEquals(
      (ShadowElement as unknown as { observedAttributes: string[] })
        .observedAttributes,
      ["data-props", "data-name"],
    );

    const element = new ShadowElement() as unknown as FakeHTMLElement & {
      connectedCallback(): void;
      attributeChangedCallback(): void;
    };
    element.connectedCallback();
    element.setAttribute("data-props", JSON.stringify({ name: "Ada" }));
    element.connectedCallback();
    const shadow = element.attachedShadow;
    assertExists(shadow);
    assertEquals(
      shadow.querySelector("style[data-hsx]")?.textContent,
      shadowWidget.styles,
    );
    assertEquals(shadow.querySelector("p")?.textContent, "Ada");

    element.setAttribute("data-props", JSON.stringify({ name: "Grace" }));
    element.attributeChangedCallback();
    assertEquals(shadow.querySelectorAll("style[data-hsx]").length, 1);
    assertEquals(shadow.querySelector("p")?.textContent, "Grace");
    element.isConnected = false;
    element.setAttribute("data-props", JSON.stringify({ name: "Ignored" }));
    element.attributeChangedCallback();
    assertEquals(shadow.querySelector("p")?.textContent, "Grace");

    const lightWidget: Widget<{ name: string }> = {
      ...shadowWidget,
      tag: "hsx-light-test",
      styles: "",
      shadow: "none",
    };
    toCustomElement(lightWidget);
    const LightElement = definitions.get(lightWidget.tag);
    assertExists(LightElement);
    const light = new LightElement() as unknown as FakeHTMLElement & {
      connectedCallback(): void;
      attributeChangedCallback(): void;
    };
    light.setAttribute("data-props", "not-json");
    light.connectedCallback();
    light.setAttribute("data-props", "{}");
    light.connectedCallback();
    light.setAttribute("data-props", JSON.stringify({ name: "Lin" }));
    light.connectedCallback();
    assertEquals(light.querySelector("p")?.textContent, "Lin");
    assertEquals(errors.length, 2);
  } finally {
    console.error = original.consoleError;
    Object.assign(globalThis, {
      document: original.document,
      HTMLElement: original.HTMLElement,
      ShadowRoot: original.ShadowRoot,
      customElements: original.customElements,
    });
  }
});
