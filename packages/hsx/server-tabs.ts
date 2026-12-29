// @light-fp adapter -- render navigation links and the selected panel
import { type Id, idName, type Urlish } from "./hsx-types.ts";
import { type JSX, jsx, type Renderable } from "./jsx-runtime.ts";
import { fail, ok, type Result } from "./result.ts";

const validId = (id: unknown) =>
  typeof id === "string" && id.length > 0 && !/\s/.test(id);

// Six hex digits keep a following digit or letter out of the CSS escape.
const selector = (name: string) =>
  "#" + name.replace(
    /^\d|^-(?=\d|$)|[^\w-]/gu,
    (char) => `\\${char.codePointAt(0)!.toString(16).padStart(6, "0")}`,
  );

function tabs(
  { label, current, replace, items, panel }: Parameters<typeof ServerTabs>[0],
): Result<Renderable, string> {
  if (typeof label !== "string" || !label.trim()) {
    return fail("ServerTabs: expected a navigation label");
  }
  const wrapper = replace === undefined ? undefined : idName(replace);
  if (wrapper !== undefined && !validId(wrapper)) {
    return fail("ServerTabs: invalid wrapper id");
  }
  const ids = wrapper === undefined ? undefined : new Set([wrapper]);
  const target = wrapper === undefined ? undefined : selector(wrapper);
  const keys = new Set<string>();
  const links: Renderable[] = [];
  let selected: (typeof items)[number] | undefined;
  for (const [index, item] of items.entries()) {
    const at = `ServerTabs items[${index}]`;
    if (keys.has(item.key)) return fail(`${at}: duplicate key`);
    keys.add(item.key);
    const active = item.key === current;
    if (active) selected = item;
    let id = item.id;
    if (ids) {
      if (id === undefined) id = `${wrapper}-${item.key}`;
      if (!validId(id)) return fail(`${at}: invalid link id`);
      if (ids.has(id)) return fail(`${at}: duplicate link id`);
      ids.add(id);
    }
    const { url } = item;
    const path = typeof url === "string" ? url : url.path;
    links.push(jsx("a", {
      id,
      ...((target === undefined || path === "") && { href: url }),
      ...(target !== undefined && { get: url, target, swap: "outerHTML" }),
      "aria-current": active ? "page" : undefined,
      children: item.label,
    }));
  }
  if (!selected) return fail("ServerTabs: missing current key");
  return ok(jsx("div", {
    id: wrapper,
    class: "tabs",
    children: [
      jsx("nav", { "aria-label": label, children: links }),
      jsx("section", { ...panel, children: selected.render() }),
    ],
  }));
}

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
  const result = tabs(props);
  if (!result.ok) throw new TypeError(result.error);
  return result.value;
}
