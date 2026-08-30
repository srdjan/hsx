import { route } from "./hsx-types.ts";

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
