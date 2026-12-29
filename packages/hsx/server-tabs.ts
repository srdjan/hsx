// @light-fp adapter -- render navigation links and the selected panel
import { type Id, idName, type Urlish } from "./hsx-types.ts";
import { type JSX, jsx, type Renderable } from "./jsx-runtime.ts";

const fail = (message: string): never => {
  throw new TypeError(message);
};

const validId = (id: unknown) =>
  typeof id === "string" && id.length > 0 && !/\s/.test(id);

// Six hex digits keep a following digit or letter out of the CSS escape.
const selector = (name: string) =>
  "#" + name.replace(
    /^\d|^-(?=\d|$)|[^\w-]/gu,
    (char) => `\\${char.codePointAt(0)!.toString(16).padStart(6, "0")}`,
  );

/** Show one panel. Supply a wrapper ID to replace the tabs with HTMX. */
export function ServerTabs<const Key extends string>(props: {
  readonly label: string;
  readonly current: NoInfer<Key>;
  readonly replace?: Id<string>;
  readonly panel?: Omit<JSX.IntrinsicElements["section"], "children"> & {
    readonly children?: never;
  };
  readonly items: readonly {
    readonly key: Key;
    readonly id?: string;
    readonly label: string;
    readonly url: Urlish;
    readonly render: () => Renderable;
  }[];
}): Renderable {
  const { label, current, replace, items, panel } = props;
  if (typeof label !== "string" || !label.trim()) {
    fail("ServerTabs: expected a navigation label");
  }
  const wrapper = replace === undefined ? undefined : idName(replace);
  if (wrapper !== undefined && !validId(wrapper)) {
    fail("ServerTabs: invalid wrapper id");
  }
  const target = wrapper && selector(wrapper);
  const ids = new Set([wrapper]);
  const keys = new Set<string>();
  const links = items.map((item, index) => {
    const at = `ServerTabs items[${index}]`;
    if (keys.has(item.key)) fail(`${at}: duplicate key`);
    keys.add(item.key);
    const id = item.id ?? (wrapper && `${wrapper}-${item.key}`);
    if (wrapper) {
      if (!validId(id)) fail(`${at}: invalid link id`);
      if (ids.has(id)) fail(`${at}: duplicate link id`);
      ids.add(id);
    }
    return jsx("a", {
      id,
      href: item.url,
      ...(target && { get: item.url, target, swap: "outerHTML" }),
      "aria-current": item.key === current ? "page" : undefined,
      children: item.label,
    });
  });
  const selected = items.find(({ key }) => key === current) ??
    fail("ServerTabs: missing current key");
  return jsx("div", {
    id: wrapper,
    class: "tabs",
    children: [
      jsx("nav", { "aria-label": label, children: links }),
      jsx("section", { ...panel, children: selected.render() }),
    ],
  });
}
