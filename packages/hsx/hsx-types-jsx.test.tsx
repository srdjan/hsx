import { id, route } from "./hsx-types.ts";

function assertJsxRouteTypes(): void {
  const detail = route("/items/:id");
  const valid = (
    <button type="button" get={detail.bind({ id: 1 })}>
      Open
    </button>
  );
  // @ts-expect-error route templates must be bound before JSX use
  const unbound = <button type="button" get={detail}>Open</button>;
  // @ts-expect-error disconnected params are no longer part of JSX
  const disconnected = <button type="button" params={{ id: 1 }}>Open</button>;
  void valid;
  void unbound;
  void disconnected;
}

void assertJsxRouteTypes;

function assertClosedAttributeTypes(): void {
  const list = id("list");

  // Each HTML element accepts the HSX attributes.
  void <dialog swapOob>Saved</dialog>;
  void <label get="/hint" trigger="revealed" target={list}>Name</label>;
  void <h2 id="title" swapOob="innerHTML">Title</h2>;
  // HTML ignores the case of an attribute name.
  void <input inputmode="numeric" readonly autocomplete="off" />;
  void <input inputMode="numeric" readOnly autoComplete="off" />;
  void <div popover="auto" inert spellcheck="false">Menu</div>;
  // A name with a hyphen and a spread object can hold any attribute.
  void <div data-x="1" aria-busy="true" x-show="open" {...{ _: "on click" }} />;
  void <user-card name="Ada" get="/users/1" swap="innerHTML">Ada</user-card>;

  // @ts-expect-error a misspelled HSX attribute
  void <button type="button" get="/items" tagret={list}>Load</button>;
  // @ts-expect-error a misspelled HTML attribute
  void <input plceholder="Name" />;
  // @ts-expect-error false would leave the attribute out, which means "auto"
  void <div draggable={false}>Card</div>;
  // @ts-expect-error a custom element checks the HSX attributes
  void <user-card get="/users/1" swap="inerHTML">Ada</user-card>;
}

void assertClosedAttributeTypes;
