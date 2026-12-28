// @light-fp adapter -- parse rendered HTML and construct HTTP requests
import { type Document, DOMParser, type Element } from "@b-fuze/deno-dom";
import { fail, ok, type Result } from "@srdjan/hsx/regions";
import { isRecord } from "./manifest.ts";

/** The selector, control ID or attribute that prevented submission. */
export type FormProblem = {
  readonly tag: "submitter" | "control" | "unsupported";
  readonly detail: string;
};

type Fill = Readonly<Record<string, string | boolean>>;
type Selection = {
  readonly form: Element;
  readonly button?: Element;
  readonly source: Element;
  readonly controls: readonly Element[];
};

const problem = (tag: FormProblem["tag"], detail: string) =>
  fail<FormProblem>({ tag, detail });
const unsupported = (detail: string) => problem("unsupported", detail);
const encoding = "application/x-www-form-urlencoded";
const controlType = (control: Element) =>
  control.getAttribute("type")?.toLowerCase() ??
    (control.localName === "button" ? "submit" : "text");
const nameOf = (control: Element) => control.getAttribute("name") ?? "";

function disabled(control: Element) {
  if (control.hasAttribute("disabled")) return true;
  for (
    let parent = control.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    if (!parent.matches("fieldset[disabled]")) continue;
    if (!parent.querySelector(":scope > legend")?.contains(control)) {
      return true;
    }
  }
  return false;
}

function matchingElements(document: Document, selector: string) {
  let matches: readonly Element[] | null;
  try {
    // deno-dom's ID lookup stops at the first match, even for duplicate IDs.
    matches = selector.includes("#")
      ? [...document.querySelectorAll("*")].filter((element) =>
        element.matches(selector)
      )
      : [...document.querySelectorAll(selector)];
  } catch {
    matches = null;
  }
  // id() can also contain punctuation or start with a digit. Prefer CSS.
  if (!matches?.length && selector.startsWith("#") && selector.length > 1) {
    const id = selector.slice(1);
    const exact = [...document.querySelectorAll("[id]")].filter((element) =>
      element.id === id
    );
    if (exact.length) return exact;
  }
  return matches;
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
  const form = selected.localName === "form" ? selected : owner(selected);
  if (form?.localName !== "form") return problem("submitter", selector);

  const fields = document.querySelectorAll("input,button,select,textarea");
  const controls = [...fields].filter((control) => owner(control) === form);
  const buttons = controls.filter((control) =>
    (control.matches("button,input") && controlType(control) === "submit") ||
    (control.localName === "input" && controlType(control) === "image")
  );
  if (selected !== form && !buttons.includes(selected)) {
    return problem("submitter", selector);
  }
  const button = selected === form
    ? buttons.find((candidate) => !disabled(candidate))
    : selected;
  if (buttons.length && (!button || disabled(button))) {
    return problem("submitter", selector);
  }
  if (button && controlType(button) === "image") return unsupported("type");
  const source = button?.matches("[hx-post],[hx-get]") ? button : form;
  return ok({ form, button, source, controls });
}

const unsupportedHtmx = [
  "hx-include",
  "hx-put",
  "hx-patch",
  "hx-delete",
  "hx-query",
  "hx-config",
  "hx-action",
  "hx-method",
  "hx-boost",
  "hx-encoding",
  "hx-trigger",
];

function unsupportedAttribute({ form, button, source }: Selection) {
  const charset = form.getAttribute("accept-charset")?.toLowerCase();
  if (charset && charset !== "utf-8") return "accept-charset";
  const nodes = new Set([form]);
  if (button) nodes.add(button);
  for (
    let parent = source.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    nodes.add(parent);
  }
  for (const node of nodes) {
    const direct = node === form || node === button;
    for (const attribute of node.getAttributeNames()) {
      if (/^(data-hx-|hx-.*:inherited|hx-ignore)/.test(attribute)) {
        return attribute;
      }
      if (!direct || !attribute.startsWith("hx-")) continue;
      if (
        attribute.endsWith(":append") ||
        unsupportedHtmx.some((prefix) => attribute.startsWith(prefix))
      ) return attribute;
    }
    if (!direct) continue;
    const key = node === form ? "enctype" : "formenctype";
    const mime = node.getAttribute(key)?.toLowerCase();
    if (mime && mime !== encoding) return key;
  }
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
  if (select.hasAttribute("multiple")) return marked.filter(enabled).map(value);
  const chosen = marked.at(-1) ??
    (Number(select.getAttribute("size")) > 1 ? null : options.find(enabled));
  return chosen && enabled(chosen) ? [value(chosen)] : [];
}

const isToggle = (type: string) => type === "checkbox" || type === "radio";
const buttonTypes = ["button", "submit", "reset", "image"];

function fillControls(
  document: Document,
  controls: readonly Element[],
  fill: Fill,
) {
  const edits = new Map<Element, string | boolean>();
  const radios = new Map<string, Element>();
  for (const control of controls) {
    if (controlType(control) === "radio" && control.hasAttribute("checked")) {
      radios.set(nameOf(control), control);
    }
  }
  for (const [id, value] of Object.entries(fill)) {
    const control = document.getElementById(id);
    if (
      !control || !controls.includes(control) || disabled(control) ||
      control.closest("[hidden],datalist") || control.hasAttribute("readonly")
    ) {
      return problem("control", id);
    }
    const type = controlType(control);
    if (
      buttonTypes.includes(type) || type === "hidden" || type === "file" ||
      (typeof value === "boolean") !== isToggle(type)
    ) return problem("control", id);
    edits.set(control, value);
    if (type === "radio" && value) radios.set(nameOf(control), control);
  }
  return ok({ edits, radios });
}

function controlValues(control: Element, type: string, fill?: string) {
  if (control.localName === "select") return selectValues(control, fill);
  if (control.localName === "textarea") {
    return [(fill ?? control.textContent).replace(/\r\n?/g, "\n")];
  }
  const value = fill ?? control.getAttribute("value") ??
    (isToggle(type) ? "on" : "");
  if (type === "number") {
    const valid = /^-?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(value);
    return [valid && Number.isFinite(Number(value)) ? value : ""];
  }
  if (type === "hidden" || type === "submit" || isToggle(type)) return [value];
  const line = value.replace(/[\r\n]/g, "");
  if (type !== "email" && type !== "url") return [line];
  const multiple = type === "email" && control.hasAttribute("multiple");
  const parts = multiple ? line.split(",") : [line];
  return [
    parts.map((part) => part.replace(/^[\t\f ]+|[\t\f ]+$/g, "")).join(","),
  ];
}

const crlf = (value: string) => value.replace(/\r\n?|\n/g, "\r\n");

function readControls(
  document: Document,
  { controls, button }: Selection,
  fill: Fill,
) {
  const filled = fillControls(document, controls, fill);
  if (!filled.ok) return filled;
  const { edits, radios } = filled.value;
  const native = new URLSearchParams();
  const htmx = new URLSearchParams();
  for (const control of controls) {
    if (disabled(control) || control.closest("datalist")) continue;
    const type = controlType(control);
    const name = nameOf(control);
    if (buttonTypes.includes(type) && control !== button) continue;
    if (
      !isToggle(type) && control !== button &&
      !["text", "tel", "email", "password", "url", "search", "number", "hidden"]
        .includes(type)
    ) {
      return unsupported("type");
    }
    if (control.hasAttribute("dirname")) return unsupported("dirname");
    if (control.getAttribute("wrap")?.toLowerCase() === "hard") {
      return unsupported("wrap");
    }
    if (type === "hidden" && name.toLowerCase() === "_charset_") {
      return unsupported(name);
    }

    const edit = edits.get(control);
    if (isToggle(type) && !(edit ?? control.hasAttribute("checked"))) continue;
    if (type === "radio" && radios.get(name) !== control) continue;
    const values = controlValues(
      control,
      type,
      typeof edit === "string" ? edit : undefined,
    );
    if (!values) return problem("control", control.id);
    if (!name) continue;
    for (const value of values) {
      native.append(crlf(name), crlf(value));
      if (control !== button) htmx.append(name, value);
    }
  }
  return ok({ native, htmx });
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

function nativeRequest(
  url: URL,
  { form, button }: Selection,
  data: URLSearchParams,
) {
  const attribute = (key: string) =>
    button?.hasAttribute("form" + key) ? "form" + key : key;
  const value = (key: string) =>
    button?.getAttribute("form" + key) ?? form.getAttribute(key);
  const method = (value("method") ?? "get").toUpperCase();
  const target = address(url, value("action") ?? "");
  if (!target) return unsupported(attribute("action"));
  const navigation = { "Sec-Fetch-Mode": "navigate", Accept: accept };
  if (method === "GET") {
    target.search = data.toString();
    return ok(new Request(target, { headers: navigation }));
  }
  if (method !== "POST") return unsupported(attribute("method"));
  const headers = {
    ...navigation,
    Origin: url.origin,
    "Content-Type": encoding,
  };
  return ok(new Request(target, { method, body: data, headers }));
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

function htmxData({ source, button }: Selection, controls: URLSearchParams) {
  // HTMX appends the submitter last. A GET button sends only its own value.
  const data = source === button && !source.hasAttribute("hx-post")
    ? new URLSearchParams()
    : controls;
  if (button && nameOf(button)) {
    data.append(nameOf(button), button.getAttribute("value") ?? "");
  }
  const values = jsonEntries(source, "hx-vals");
  if (!values) return null;
  for (const [name, value] of values) data.set(name, value);
  return data;
}

function htmxRequest(
  url: URL,
  document: Document,
  selection: Selection,
  controls: URLSearchParams,
  native: Request,
) {
  const { source } = selection;
  const post = source.hasAttribute("hx-post");
  const verb = post ? "hx-post" : "hx-get";
  const path = source.getAttribute(verb);
  if (path === null) return ok(native.clone());
  const targetURL = address(url, path);
  if (!targetURL) return unsupported(verb);
  const data = htmxData(selection, controls);
  if (!data) return unsupported("hx-vals");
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
  if (!/^(this|body|#-?[a-zA-Z_][\w-]*)$/.test(selector)) {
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

  const data = readControls(document, selected.value, fill);
  if (!data.ok) return data;
  const native = nativeRequest(url, selected.value, data.value.native);
  if (!native.ok) return native;
  const htmx = htmxRequest(
    url,
    document,
    selected.value,
    data.value.htmx,
    native.value,
  );
  if (!htmx.ok) return htmx;
  return ok({ native: native.value, htmx: htmx.value });
};
