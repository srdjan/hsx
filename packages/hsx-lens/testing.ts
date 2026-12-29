// @light-fp adapter -- parse rendered HTML and construct HTTP requests
import { type Document, DOMParser, type Element } from "@b-fuze/deno-dom";
import { fail, ok, type Result } from "@srdjan/hsx/regions";
import { isIdSelector, isRecord } from "./manifest.ts";

/** The selector, control ID or attribute that prevented submission. */
export type FormProblem = {
  readonly tag: "submitter" | "control" | "unsupported";
  readonly detail: string;
};

type Fill = Readonly<Record<string, string | boolean>>;
type Selection = {
  readonly form: Element;
  readonly button?: Element;
  /** The element with the HTMX request: the button, or else the form. */
  readonly source: Element;
  readonly controls: readonly Element[];
};
type Field = {
  readonly control: Element;
  readonly name: string;
  readonly value: string;
};

const problem = (tag: FormProblem["tag"], detail: string) =>
  fail<FormProblem>({ tag, detail });
const unsupported = (detail: string) => problem("unsupported", detail);
const encoding = "application/x-www-form-urlencoded";
const nameOf = (control: Element) => control.getAttribute("name") ?? "";

const kinds: Readonly<Record<string, string>> = {
  button: "submit",
  input: "text",
};
/** The type of an input or a button, or the tag of a select or a textarea. */
const kindOf = (control: Element) => {
  const initial = kinds[control.localName];
  if (!initial) return control.localName;
  return control.getAttribute("type")?.toLowerCase() ?? initial;
};
const isToggle = (kind: string) => kind === "checkbox" || kind === "radio";
const buttonKinds = ["button", "submit", "reset", "image"];

/** The parent, its parent and so on. */
const ancestors = ({ parentElement }: Element): readonly Element[] =>
  parentElement ? [parentElement, ...ancestors(parentElement)] : [];

const disabled = (control: Element) =>
  control.hasAttribute("disabled") ||
  ancestors(control).some((parent) =>
    parent.matches("fieldset[disabled]") &&
    !parent.querySelector(":scope > legend")?.contains(control)
  );

function matchingElements(document: Document, selector: string) {
  const elements = [...document.querySelectorAll("*")];
  // id() can also contain punctuation or start with a digit. Prefer CSS.
  const named = elements.filter(({ id }) => id && "#" + id === selector);
  try {
    // deno-dom's ID lookup stops at the first match, even for duplicate IDs.
    const matches = elements.filter((element) => element.matches(selector));
    return matches.length ? matches : named;
  } catch {
    return named.length ? named : null;
  }
}

function findForm(
  document: Document,
  selector: string,
): Result<Selection, FormProblem> {
  const matches = matchingElements(document, selector);
  if (!matches) return problem("submitter", selector);
  if (matches.length !== 1) {
    return problem("submitter", `${matches.length} elements match ${selector}`);
  }
  const [selected] = matches;
  const owner = (control: Element) => {
    const id = control.getAttribute("form");
    return id === null ? control.closest("form") : document.getElementById(id);
  };
  const form = owner(selected);
  if (form?.localName !== "form") return problem("submitter", selector);

  const controls = [
    ...document.querySelectorAll("input,button,select,textarea"),
  ].filter((control) => owner(control) === form);
  const buttons = controls.filter((control) =>
    kindOf(control) === "submit" ||
    (control.localName === "input" && kindOf(control) === "image")
  );
  const button = buttons.find((candidate) =>
    (selected === form || selected === candidate) && !disabled(candidate)
  );
  if (!button && (selected !== form || buttons.length)) {
    return problem("submitter", selector);
  }
  if (button && kindOf(button) === "image") return unsupported("type");
  const source = button?.matches("[hx-post],[hx-get]") ? button : form;
  return ok({ form, button, source, controls });
}

const unsupportedInherited = /^(data-hx-|hx-.*:inherited|hx-ignore)/;
const unsupportedOwn =
  /^hx-(include|put|patch|delete|query|config|action|method|boost|encoding|trigger|.*:append$)/;

function unsupportedAttribute({ form, button, source }: Selection) {
  const charset = form.getAttribute("accept-charset")?.toLowerCase();
  if (charset && charset !== "utf-8") return "accept-charset";
  const inherited = (name: string) => unsupportedInherited.test(name);
  for (const node of button ? [form, button] : [form]) {
    const attribute = node.getAttributeNames().find((name) =>
      inherited(name) || unsupportedOwn.test(name)
    );
    if (attribute) return attribute;
    const key = node === form ? "enctype" : "formenctype";
    const mime = node.getAttribute(key)?.toLowerCase();
    if (mime && mime !== encoding) return key;
  }
  return ancestors(source).flatMap((node) => node.getAttributeNames())
    .find(inherited);
}

function selectValues(select: Element, fill?: string) {
  const options = [...select.querySelectorAll("option")];
  const enabled = (option: Element) =>
    !option.closest("option[disabled], optgroup[disabled]");
  const value = (option: Element) =>
    option.getAttribute("value") ??
      option.textContent.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
  if (fill !== undefined) {
    return options.some((option) => enabled(option) && value(option) === fill)
      ? [fill]
      : null;
  }
  const marked = options.filter((option) => option.hasAttribute("selected"));
  const initial = Number(select.getAttribute("size")) > 1
    ? []
    : options.filter(enabled).slice(0, 1);
  const chosen = select.hasAttribute("multiple")
    ? marked
    : [...initial, ...marked].slice(-1);
  return chosen.filter(enabled).map(value);
}

type Read = (control: Element, fill?: string) => readonly string[] | null;
const input =
  (clean: (value: string, control: Element) => string, initial = ""): Read =>
  (control, fill) => [
    clean(fill ?? control.getAttribute("value") ?? initial, control),
  ];
const same = (value: string) => value;
const line = (value: string) => value.replace(/[\r\n]/g, "");
const trimmed = (value: string) =>
  line(value).replace(/^[\t\f ]+|[\t\f ]+$/g, "");
const number = (value: string) =>
  /^-?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(value) &&
    Number.isFinite(Number(value))
    ? value
    : "";

/** How each supported control gives its values. Null: no option has the fill. */
const readers: ReadonlyMap<string, Read> = new Map(Object.entries(
  {
    select: selectValues,
    textarea: (control, fill) => [
      (fill ?? control.textContent).replace(/\r\n?/g, "\n"),
    ],
    text: input(line),
    tel: input(line),
    password: input(line),
    search: input(line),
    url: input(trimmed),
    email: input((value, control) =>
      (control.hasAttribute("multiple") ? value.split(",") : [value])
        .map(trimmed).join(",")
    ),
    number: input(number),
    hidden: input(same),
    submit: input(same),
    checkbox: input(same, "on"),
    radio: input(same, "on"),
  } satisfies Record<string, Read>,
));

/** One radio button of a group can be checked. A checkbox is its own group. */
const groupOf = (control: Element) =>
  kindOf(control) === "radio" ? nameOf(control) : control;

const fixedKinds = [...buttonKinds, "hidden", "file"];
const canFill = (control: Element) =>
  !disabled(control) && !control.closest("[hidden],datalist") &&
  !control.hasAttribute("readonly") && !fixedKinds.includes(kindOf(control));

function fillControls(
  document: Document,
  controls: readonly Element[],
  fill: Fill,
) {
  const texts = new Map<Element, string>();
  const checked = new Map(
    controls.filter((control) =>
      isToggle(kindOf(control)) && control.hasAttribute("checked")
    ).map((control) => [groupOf(control), control]),
  );
  for (const [id, value] of Object.entries(fill)) {
    const named = document.getElementById(id);
    const control = controls.find((item) => item === named && canFill(item));
    if (
      !control || isToggle(kindOf(control)) !== (typeof value === "boolean")
    ) return problem("control", id);
    const group = groupOf(control);
    if (typeof value === "string") texts.set(control, value);
    else if (value) checked.set(group, control);
    else if (checked.get(group) === control) checked.delete(group);
  }
  return ok({ texts, checked });
}

/** The successful controls in document order, with the button in its place. */
function readControls(
  document: Document,
  { controls, button }: Selection,
  fill: Fill,
) {
  const filled = fillControls(document, controls, fill);
  if (!filled.ok) return filled;
  const { texts, checked } = filled.value;
  const fields: Field[] = [];
  for (const control of controls) {
    const kind = kindOf(control);
    if (
      disabled(control) || control.closest("datalist") ||
      (buttonKinds.includes(kind) && control !== button)
    ) continue;
    const read = readers.get(kind);
    if (!read) return unsupported("type");
    if (control.hasAttribute("dirname")) return unsupported("dirname");
    if (control.getAttribute("wrap")?.toLowerCase() === "hard") {
      return unsupported("wrap");
    }
    const name = nameOf(control);
    if (kind === "hidden" && name.toLowerCase() === "_charset_") {
      return unsupported(name);
    }
    if (isToggle(kind) && checked.get(groupOf(control)) !== control) continue;
    const values = read(control, texts.get(control));
    if (!values) return problem("control", control.id);
    if (name) fields.push(...values.map((value) => ({ control, name, value })));
  }
  return ok(fields);
}

function address(url: URL, path: string) {
  const target = URL.parse(path, url);
  if (
    !target || !["http:", "https:"].includes(target.protocol) ||
    target.origin !== url.origin || target.username || target.password
  ) return null;
  target.hash = "";
  return target;
}

const accept =
  "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7";

const crlf = (value: string) => value.replace(/\r\n?|\n/g, "\r\n");

function nativeRequest(
  url: URL,
  { form, button }: Selection,
  fields: readonly Field[],
) {
  const setting = (key: "action" | "method") => {
    const own = button?.getAttribute("form" + key) ?? null;
    return own === null
      ? { key, value: form.getAttribute(key) }
      : { key: "form" + key, value: own };
  };
  const action = setting("action");
  const method = setting("method");
  const target = address(url, action.value ?? "");
  if (!target) return unsupported(action.key);
  const data = new URLSearchParams(
    fields.map(({ name, value }) => [crlf(name), crlf(value)]),
  );
  const navigation = { "Sec-Fetch-Mode": "navigate", Accept: accept };
  const verb = (method.value ?? "get").toUpperCase();
  if (verb === "GET") {
    target.search = data.toString();
    return ok(new Request(target, { headers: navigation }));
  }
  if (verb !== "POST") return unsupported(method.key);
  const headers = {
    ...navigation,
    Origin: url.origin,
    "Content-Type": encoding,
  };
  return ok(new Request(target, { method: verb, body: data, headers }));
}

function jsonEntries(source: Element, attribute: string) {
  try {
    const parsed: unknown = JSON.parse(source.getAttribute(attribute) ?? "{}");
    if (!isRecord(parsed)) return null;
    return Object.entries(parsed).map(([name, value]) =>
      [name, String(value)] as const
    );
  } catch {
    return null;
  }
}

const reservedHeaders = `
  accept-charset accept-encoding connection content-length cookie cookie2 date
  dnt expect host keep-alive origin referer set-cookie te trailer
  transfer-encoding upgrade via user-agent x-http-method x-http-method-override
  x-method-override
`.trim().split(/\s+/);

const reservedHeader = (name: string) =>
  /^(sec-|proxy-|access-control-request-)/i.test(name) ||
  reservedHeaders.includes(name.toLowerCase());

const label = (element: Element) =>
  element.localName + (element.id ? "#" + encodeURI(element.id) : "");

function htmxRequest(
  url: URL,
  document: Document,
  { source, button }: Selection,
  fields: readonly Field[],
  native: Request,
) {
  const post = source.hasAttribute("hx-post");
  const verb = post ? "hx-post" : "hx-get";
  const path = source.getAttribute(verb);
  if (path === null) return ok(native.clone());
  const targetURL = address(url, path);
  if (!targetURL) return unsupported(verb);

  // HTMX appends the submitter last. A GET button sends only its own value.
  const data = new URLSearchParams(
    [
      ...fields.filter(({ control }) =>
        control !== button && (post || source !== button)
      ),
      ...fields.filter(({ control }) => control === button),
    ].map(({ name, value }) => [name, value]),
  );
  const values = jsonEntries(source, "hx-vals");
  if (!values) return unsupported("hx-vals");
  for (const [name, value] of values) data.set(name, value);
  if (!post) {
    for (const name of data.keys()) targetURL.searchParams.delete(name);
    for (const [name, value] of data) {
      targetURL.searchParams.append(name, value);
    }
  }

  const custom = jsonEntries(source, "hx-headers");
  if (!custom || custom.some(([name]) => reservedHeader(name))) {
    return unsupported("hx-headers");
  }
  const selector = source.getAttribute("hx-target") || "this";
  if (!/^(this|body)$/.test(selector) && !isIdSelector(selector)) {
    return unsupported("hx-target");
  }
  const target = selector === "this"
    ? source
    : document.querySelector(selector);
  try {
    const full = target === document.body || source.getAttribute("hx-select");
    const headers = {
      "Sec-Fetch-Mode": "same-origin",
      Accept: "text/html",
      "HX-Request": "true",
      "HX-Current-URL": url.href,
      "HX-Source": label(source),
      ...(post && { Origin: url.origin }),
      ...(target && { "HX-Target": label(target) }),
      ...Object.fromEntries(custom),
      "HX-Request-Type": full ? "full" : "partial",
    };
    const init = post ? { method: "POST", headers, body: data } : { headers };
    return ok(new Request(targetURL, init));
  } catch {
    return unsupported("hx-headers");
  }
}

/**
 * Build the HTMX 4.0.2 and native requests without sending them. Select one
 * submit button or one form with CSS. A form uses its first enabled submit
 * button, or none if there are no submit buttons. Use control IDs as fill keys.
 * Only same-origin URL-encoded GET and POST forms are supported.
 * Tests can bypass required, maxlength and other browser constraints.
 */
export const formRequests = (
  url: URL,
  html: string,
  form: string,
  fill: Fill = {},
): Result<Readonly<{ htmx: Request; native: Request }>, FormProblem> => {
  const document = new DOMParser().parseFromString(html, "text/html");
  const selected = findForm(document, form);
  if (!selected.ok) return selected;
  if (document.querySelector("base[href]")) return unsupported("base href");
  const attribute = unsupportedAttribute(selected.value);
  if (attribute) return unsupported(attribute);

  const fields = readControls(document, selected.value, fill);
  if (!fields.ok) return fields;
  const native = nativeRequest(url, selected.value, fields.value);
  if (!native.ok) return native;
  const htmx = htmxRequest(
    url,
    document,
    selected.value,
    fields.value,
    native.value,
  );
  if (!htmx.ok) return htmx;
  return ok({ native: native.value, htmx: htmx.value });
};
