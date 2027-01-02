/**
 * HSX core types: bound routes, branded element IDs, and HTMX modes.
 * @module hsx-types
 */

import { isObject } from "./is-object.ts";

type SegmentParam<Segment extends string> = Segment extends `:${infer Name}`
  ? Name extends "" ? never : Name
  : never;

type PathParams<Path extends string> = Path extends
  `${infer Segment}/${infer Rest}` ? SegmentParam<Segment> | PathParams<Rest>
  : SegmentParam<Path>;

/** Values accepted while binding a route template. */
export type BuildParamsFromPath<Path extends string> =
  [PathParams<Path>] extends [never] ? Readonly<Record<string, never>>
    : { readonly [Name in PathParams<Path>]: string | number };

/** Values returned after matching and decoding a pathname. */
export type MatchedParamsFromPath<Path extends string> =
  [PathParams<Path>] extends [never] ? Readonly<Record<string, never>>
    : { readonly [Name in PathParams<Path>]: string };

/** A route value that is safe to place in HTML and HTMX URL attributes. */
export type BoundRoute<Path extends string = string> = {
  readonly tag: "bound-route";
  readonly template: Path;
  readonly path: string;
};

type RouteBinder<Path extends string> = [PathParams<Path>] extends [never] ? {
    readonly bind: () => BoundRoute<Path>;
  }
  : {
    readonly bind: (params: BuildParamsFromPath<Path>) => BoundRoute<Path>;
  };

/** A route template that must be bound before it can be rendered as a URL. */
export type Route<Path extends string> = {
  readonly path: Path;
  readonly match: (pathname: string) => MatchedParamsFromPath<Path> | null;
} & RouteBinder<Path>;

const fail = (message: string): never => {
  throw new TypeError(message);
};

function parameterNames(
  path: string,
  segments: readonly string[],
): readonly string[] {
  const names = segments.flatMap((segment) => {
    if (segment.startsWith(":")) {
      const name = segment.slice(1);
      if (name.length === 0) {
        return fail("Route parameter names must not be empty.");
      }
      return [name];
    }
    if (segment.includes(":")) {
      return fail(
        `Route parameters must occupy a complete path segment: "${segment}"`,
      );
    }
    return [];
  });
  const duplicate = names.find((name, index) => names.indexOf(name) !== index);
  if (duplicate !== undefined) {
    return fail(
      `Duplicate path parameter ":${duplicate}" in route "${path}". ` +
        "Each parameter name must be unique.",
    );
  }
  return names;
}

/**
 * Encode the characters outside ASCII as they appear in a `Request` pathname.
 * ASCII stays as written, so an encoded template is not encoded again.
 */
const encodeStatic = (segment: string): string =>
  segment.replace(/\P{ASCII}+/gu, (text) => encodeURIComponent(text));

type RouteSegment =
  | { readonly name: string }
  | { readonly literal: string; readonly encoded: string };

function pathPattern(segments: readonly RouteSegment[]): RegExp {
  const pattern = segments.map((segment) => {
    if ("name" in segment) return "([^/]+)";
    const forms = [segment.literal, segment.encoded].map((form) =>
      form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    );
    return `(?:${forms.join("|")})`;
  }).join("/");
  return new RegExp(`^${pattern}$`);
}

function failInvalidParams(
  path: string,
  names: readonly string[],
  params: Record<string, unknown>,
  keys: readonly string[],
): never {
  const missing = names.filter((name) => !Object.hasOwn(params, name));
  const extra = keys.filter((name) => !names.includes(name));
  const details = [
    missing.length > 0 ? `missing: ${missing.join(", ")}` : "",
    extra.length > 0 ? `extra: ${extra.join(", ")}` : "",
  ].filter(Boolean).join("; ");
  return fail(`Invalid parameters for route "${path}" (${details})`);
}

function encodeParam(path: string, name: string, value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") {
    return fail(`Route parameter "${name}" must be a string or number`);
  }
  const text = typeof value === "string" ? value : String(value);
  if (text === "" || text === "." || text === "..") {
    return fail(
      `Route parameter "${name}" of "${path}" must not be empty, ".", or ".."`,
    );
  }
  return encodeURIComponent(text);
}

function bindPath(
  path: string,
  segments: readonly RouteSegment[],
  names: readonly string[],
  staticPath: string | undefined,
  raw: unknown,
): string {
  if (staticPath !== undefined) {
    if (raw === undefined || !isObject(raw)) return staticPath;
    const keys = Object.keys(raw);
    if (keys.length === 0) return staticPath;
    return failInvalidParams(path, names, raw, keys);
  }
  const params: Record<string, unknown> = isObject(raw) ? raw : {};
  const keys = Object.keys(params);
  if (keys.length !== names.length) {
    return failInvalidParams(path, names, params, keys);
  }
  for (const name of names) {
    if (!Object.hasOwn(params, name)) {
      return failInvalidParams(path, names, params, keys);
    }
  }

  let out = "";
  let first = true;
  for (const segment of segments) {
    const part = "encoded" in segment
      ? segment.encoded
      : encodeParam(path, segment.name, params[segment.name]);
    out = first ? part : `${out}/${part}`;
    first = false;
  }
  return out;
}

/** Create a template-derived route with encoded binding and decoded matching. */
export function route<Path extends string>(path: Path): Route<Path> {
  const parts = path.split("/");
  const names = parameterNames(path, parts);
  const segments = parts.map((segment): RouteSegment =>
    segment.startsWith(":")
      ? { name: segment.slice(1) }
      : { literal: segment, encoded: encodeStatic(segment) }
  );
  const staticPath = names.length === 0
    ? segments.map((s) => ("encoded" in s ? s.encoded : "")).join("/")
    : undefined;
  const pattern = pathPattern(segments);
  const bind = (params?: BuildParamsFromPath<Path>): BoundRoute<Path> => ({
    tag: "bound-route",
    template: path,
    path: bindPath(path, segments, names, staticPath, params),
  });
  const match = (pathname: string): MatchedParamsFromPath<Path> | null => {
    const captures = pathname.match(pattern);
    if (captures === null) return null;
    const params: Record<string, string> = {};
    try {
      names.forEach((name, index) => {
        params[name] = decodeURIComponent(captures[index + 1]);
      });
    } catch {
      return null;
    }
    return params as MatchedParamsFromPath<Path>;
  };

  return { path, bind, match } as Route<Path>;
}

/** A branded element ID type that ensures CSS selector format (#name). */
export type Id<Name extends string> = `#${Name}` & { readonly __idBrand: Name };

export function id<Name extends string>(name: Name): Id<Name> {
  return `#${name}` as Id<Name>;
}

const isBareNameOf = <Name extends string>(
  candidate: string,
  branded: Id<Name>,
): candidate is Name => branded === `#${candidate}`;

/** Return the bare HTML `id` attribute name for a branded {@link Id}. */
export const idName = <Name extends string>(branded: Id<Name>): Name => {
  const name = branded.slice(1);
  return isBareNameOf(name, branded)
    ? name
    : fail(`Invalid branded Id: "${branded}"`);
};

/** A branded client-bus event name that carries its detail payload type. */
export type EventName<Name extends string, Detail = void> =
  & Name
  & { readonly __eventBrand: Name; readonly __detail: Detail };

export function event<Detail = void, Name extends string = string>(
  name: Name,
): EventName<Name, Detail> {
  return name as EventName<Name, Detail>;
}

/** Pair a typed client-bus event with its compile-time checked detail payload. */
export const emitProps = <Name extends string, Detail extends Params>(
  name: EventName<Name, Detail>,
  detail: NoInfer<Detail>,
): {
  readonly emit: EventName<Name, Detail>;
  readonly emitDetail: Detail;
} => ({ emit: name, emitDetail: detail });

/**
 * The client bus sends this event when a live region that `place()` made loses
 * its stream. The region keeps its last state. `target` is the ID of the region.
 */
export const liveLost: EventName<"hsx:live-lost", { readonly target: string }> =
  event(
    "hsx:live-lost",
  );

/** The client bus sends this event when a lost live region is live again. */
export const liveBack: EventName<"hsx:live-back", { readonly target: string }> =
  event(
    "hsx:live-back",
  );

/** The name of the hidden key of `once()`. */
export const ONCE_FIELD = "hsx-once";

/**
 * The client bus sends this event when a form with a `once()` key gets no
 * answer, and goes out again. `target` is the ID of the form.
 */
export const saveLost: EventName<"hsx:save-lost", { readonly target: string }> =
  event(
    "hsx:save-lost",
  );

/**
 * The client bus sends this event when the wait after `saveLost` ends: an
 * answer arrived, or the person changed the form.
 */
export const saveBack: EventName<"hsx:save-back", { readonly target: string }> =
  event(
    "hsx:save-back",
  );

/**
 * The client bus sends this event while a request with a file goes out, when
 * an element listens for it with `on`. `percent` is the part of the body that
 * left the browser, from 0 to 100. `target` is the ID of the form.
 */
export const uploadProgress: EventName<
  "hsx:upload-progress",
  { readonly target: string; readonly percent: number }
> = event("hsx:upload-progress");

/**
 * Publish this event with `emit` to stop each request with a file that has no
 * answer. The form keeps its content, and its button works again.
 */
export const uploadStop: EventName<"hsx:upload-stop"> = event(
  "hsx:upload-stop",
);

export type HsxSwapStyle =
  | "innerHTML"
  | "outerHTML"
  | "innerMorph"
  | "outerMorph"
  | "outerSync"
  | "textContent"
  | "beforebegin"
  | "afterbegin"
  | "beforeend"
  | "afterend"
  | "delete"
  | "none";

export type HsxSwap = HsxSwapStyle | `${HsxSwapStyle} ${string}`;

export type HsxTrigger =
  | "click"
  | "change"
  | "submit"
  | "revealed"
  | "load"
  | `every ${number}s`
  | (string & Readonly<Record<never, never>>);

/** A URL that is already concrete and safe to serialize. */
export type Urlish = string | BoundRoute;

/** JSON-like attribute values such as hx-vals and event details. */
export type Params = Readonly<Record<string, unknown>>;
