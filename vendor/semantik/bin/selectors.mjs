// Says if a data attribute can change which CSS selectors match an element of
// the checker's tree. A match is YES, NO or MAYBE: the checker does not know
// states, later content, template values or what a fragment leaves out.

export const attrOf = (element, name) => element.attrs.find((attr) => attr.name === name);
export function hasClass(element, name) {
  const attr = attrOf(element, 'class') ?? attrOf(element, 'classname');
  return Boolean(attr?.value && !attr.dynamic && attr.value.split(/[\t\n\f\r ]+/).includes(name));
}
export function* subtree(element) {
  yield element;
  for (const child of element.children) {
    if (child.scope === element.scope) yield* subtree(child);
  }
}
// The start tag shows each attribute that the element can get.
export const showsAttributes = (element) => !element.serverAttrs
  && !element.attrs.some(({ name }) => name === 'v-bind' || name === 'x-bind' || name.startsWith('{'));
// Vue or Alpine binds the attribute, so only the script knows its value.
export const isBound = (element, name) => [`:${name}`, `v-bind:${name}`, `x-bind:${name}`].some((bound) => attrOf(element, bound));
export const dynamic = (element, name) => isBound(element, name) || attrOf(element, name)?.dynamic
  || attrOf(element, `[${name}]`) || attrOf(element, `[attr.${name}]`);

// A plain HTML element name. A component can render any element.
export const HTML_NAME = /^[a-z][a-z\d]*$/;
const WRAPPERS = new Set(['template', 'slot', 'component', 'transition']);
// A table in one of these can have another parent in the rendered page.
export const TRANSPARENT = new Set([...WRAPPERS, 'p']);
// The element renders as its start tag says.
export const isElement = (element) => HTML_NAME.test(element.tag) && !WRAPPERS.has(element.tag);

const NO = 0;
const MAYBE = 0.5;
const YES = 1;
const LIST_PSEUDOS = new Set(['is', 'where', 'not', 'has']);
const ATTRIBUTE = /\[([\w-]+)(?:([~|^$*]?=)(?:"([^"\\]*)"|'([^'\\]*)'|([^\]\s"'\\]+))(\s+i)?)?\]/y;
// A script or the user can change any other attribute after the load.
const FIXED = /^(?:data-[\w-]+|role|type|popover|tabindex)$/;

// A selector list as complex selectors, each a list of { combinator, tests }.
// Undefined for syntax that this reader does not know.
function parse(source) {
  let at = 0;
  const eat = (pattern) => {
    pattern.lastIndex = at;
    const match = pattern.exec(source);
    if (match) at = pattern.lastIndex;
    return match;
  };
  const unreadable = () => { throw new SyntaxError(source); };

  function list() {
    const selectors = [complex()];
    while (eat(/\s*,/y)) selectors.push(complex());
    return selectors;
  }
  function complex() {
    const parts = [];
    let combinator = eat(/\s*([>+~]?)\s*/y)[1] || ' ';
    while (combinator) {
      parts.push({ combinator, tests: compound() });
      const next = eat(/\s*([>+~])\s*|\s+(?![\s,)]|$)/y);
      combinator = next && (next[1] ?? ' ');
    }
    return parts;
  }
  function compound() {
    const tests = [];
    for (let test; (test = simple(!tests.length));) tests.push(test);
    return tests.length ? tests : unreadable();
  }
  function simple(first) {
    let match;
    if (eat(/\*/y)) return { kind: 'any' };
    if ((match = eat(/\.(-?\w[\w-]*)/y))) return { kind: 'class', name: match[1] };
    // An id can change after the load, as a state can.
    if (eat(/#-?\w[\w-]*/y)) return { kind: 'state' };
    if ((match = eat(ATTRIBUTE))) {
      const [, name, operator, double, single, bare, flag] = match;
      return { kind: 'attribute', name: name.toLowerCase(), operator, value: double ?? single ?? bare, ignoreCase: Boolean(flag) };
    }
    if ((match = eat(/::?([\w-]+)/y))) return pseudo(match[1]);
    if (first && (match = eat(/[a-z][\w-]*/iy))) return { kind: 'type', name: match[0].toLowerCase() };
  }
  function pseudo(name) {
    if (!eat(/\(/y)) return { kind: 'state' };
    if (LIST_PSEUDOS.has(name)) {
      const args = list();
      if (!eat(/\s*\)/y)) unreadable();
      return { kind: name, args };
    }
    // Another function, such as :nth-child(), is a state unless it names a data attribute.
    const from = at;
    for (let depth = 1; depth;) depth += (eat(/[^()]*[()]/y) ?? unreadable())[0].endsWith('(') ? 1 : -1;
    return source.slice(from, at).includes('data-') ? unreadable() : { kind: 'state' };
  }

  try {
    const selectors = list();
    eat(/\s*/y);
    return at === source.length ? selectors : undefined;
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

// Every place where a selector asks for a data attribute, with the compounds
// that must be possible for its removal to matter. steps are about the element
// itself, host about the element of an enclosing :has(). named says that the
// selector asks for a value, and not only for the attribute.
function placesOf(selectors) {
  const places = [];
  function collect(parts, k, others, outer, host) {
    for (const test of parts[k].tests) {
      const steps = [...outer, { parts, k, others }];
      if (test.kind === 'attribute' && test.name.startsWith('data-')) places.push({ name: test.name, named: Boolean(test.operator), steps, host });
      for (const argument of test.args ?? []) {
        argument.forEach((_, j) => {
          if (test.kind === 'has') collect(argument, j, [], [], steps);
          else if (j === argument.length - 1) collect(argument, j, test.args.filter((other) => other !== argument), steps, host);
          // An earlier compound of an argument is about another element.
          else collect(argument, j, [], []);
        });
      }
    }
  }
  for (const parts of selectors) parts.forEach((_, k) => collect(parts, k, [], []));
  return places;
}

// The parsed selectors stay for the lifetime of the process, as the kit does.
const cache = new Map();
function read(selector) {
  if (!cache.has(selector)) {
    const selectors = parse(selector);
    cache.set(selector, selectors && placesOf(selectors));
  }
  return cache.get(selector);
}

// The highest score, which stops at YES.
function best(items, score) {
  let result = NO;
  for (const item of items) {
    result = Math.max(result, score(item));
    if (result === YES) break;
  }
  return result;
}

// Browsers insert a tbody around rows written directly under a table, and a
// body around content written directly under html.
function insertedParent(tag, parentTag) {
  if (parentTag === 'table' && tag === 'tr') return 'tbody';
  if (parentTag === 'html' && tag !== 'head' && tag !== 'body') return 'body';
}
function parentOf(element) {
  const { parent, scope } = element;
  if (!parent?.tag || parent.scope !== scope) return undefined;
  const tag = insertedParent(element.tag, parent.tag);
  return tag ? { tag, attrs: [], children: parent.children, parent, scope, wrapped: element } : parent;
}

// Matches selectors for one question: can this attribute of this element matter?
// With byValue: can a selector that names its value match, also if the element
// matches without it?
function matcher(target, name, closed, byValue) {
  // What an ancestor that the text does not show can match.
  const outside = closed ? NO : MAYBE;

  function attribute(element, { name, operator, value, ignoreCase }) {
    if (!FIXED.test(name)) return MAYBE;
    const attr = attrOf(element, name);
    if (dynamic(element, name) || attr?.unresolvedReference) return MAYBE;
    if (!attr) return isElement(element) && showsAttributes(element) ? NO : MAYBE;
    if (!operator) return YES;
    const fold = (text) => ignoreCase || name === 'type' ? text.toLowerCase() : text;
    const actual = fold(attr.value ?? '');
    if (operator === '=') return actual === fold(value) ? YES : NO;
    if (operator === '~=') return actual.split(/[\t\n\f\r ]+/).includes(fold(value)) ? YES : NO;
    return MAYBE;
  }
  // Another test of the asked attribute cannot be certain, because the question is what happens without it.
  function other(element, test) {
    const result = attribute(element, test);
    return result && element === target && test.name === name ? MAYBE : result;
  }
  function matchTest(element, test) {
    switch (test.kind) {
      case 'any': return YES;
      case 'type': return element.tag === test.name ? YES : isElement(element) ? NO : MAYBE;
      case 'class':
        if (hasClass(element, test.name)) return YES;
        return dynamic(element, 'class') || dynamic(element, 'classname')
          || !isElement(element) || !showsAttributes(element) ? MAYBE : NO;
      case 'attribute': return other(element, test);
      case 'is':
      case 'where': return best(test.args, (parts) => matches(element, parts));
      case 'not': return YES - best(test.args, (parts) => matches(element, parts));
      // A swap can add content, so a :has() that finds nothing stays possible.
      case 'has': return Math.max(MAYBE, best(test.args, (parts) =>
        best(subtree(element), (inner) => matches(inner, parts, parts.length - 1, (host) => host === element ? YES : NO))));
      default: return MAYBE;
    }
  }
  // Match parts up to k. For a relative selector, anchor tests the host of :has().
  function matches(element, parts, k = parts.length - 1, anchor) {
    let result = YES;
    for (const test of parts[k].tests) {
      result = Math.min(result, matchTest(element, test));
      if (result === NO) return NO;
    }
    return Math.min(result, before(element, parts, k, anchor));
  }
  function before(element, parts, k, anchor) {
    if (!k && !anchor) return YES;
    const previous = (candidate) => k ? matches(candidate, parts, k - 1, anchor) : anchor(candidate);
    const { combinator } = parts[k];
    const parent = parentOf(element);
    if (combinator === ' ') {
      let result = outside;
      for (let up = parent; up && result < YES; up = parentOf(up)) result = Math.max(result, previous(up));
      return result;
    }
    if (combinator === '>') {
      if (!parent) return outside;
      const unsure = element.unseenWrapper || TRANSPARENT.has(parent.tag) || !HTML_NAME.test(parent.tag);
      return Math.max(previous(parent), unsure ? MAYBE : NO);
    }
    // A swap can add a sibling, but a relative path must reach its actual host.
    const missing = k ? Math.min(MAYBE, before(element, parts, k - 1, anchor)) : anchor ? NO : MAYBE;
    const siblings = element.parent.children ?? [];
    let index = siblings.indexOf(element.wrapped ?? element);
    if (index < 0) return MAYBE;
    // An implied body or tbody starts at the first child in its group.
    if (element.wrapped) {
      for (let i = index - 1; i >= 0; i--) {
        const { tag } = siblings[i];
        if (insertedParent(tag, element.parent.tag) === element.tag) index = i;
        else if (element.tag !== 'tbody' || !['script', 'style', 'template'].includes(tag)) break;
      }
    }
    let result = missing;
    let certainty = YES;
    while (index && result < YES) {
      const sibling = siblings[--index];
      // A conditional branch or an empty loop can leave the next element adjacent.
      const optional = sibling.attrs.some(({ name }) => /^v-(?:if|else-if|else|for)$/.test(name));
      result = Math.max(result, Math.min(optional ? MAYBE : certainty, previous(sibling)));
      if (combinator === '+') {
        if (!optional) break;
        certainty = MAYBE;
      }
    }
    return result;
  }
  // A step is possible if no other alternative is certain and its parts can match.
  function admits(element, { parts, k, others }, anchor) {
    return (byValue || others.every((alternative) => matches(element, alternative) < YES))
      && matches(element, parts, k, anchor) > NO;
  }

  return (place) => {
    if (place.name !== name || (byValue && !place.named)) return false;
    const anchor = place.host && closed
      ? (host) => place.host.every((step) => admits(host, step)) ? YES : NO
      : undefined;
    return place.steps.every((step, i) => admits(target, step, i === 0 ? anchor : undefined));
  };
}

// Can the attribute change which of these selectors match the element? Only a
// certain "no" is false. complete says that the text shows the whole page.
export function hasEffect(element, name, selectors, complete, byValue = false) {
  const canMatter = matcher(element, name, complete && !element.scope, byValue);
  // An unreadable selector can ask for the attribute in any way.
  return selectors.some((selector) => read(selector)?.some(canMatter) ?? true);
}

// Does a selector that can match the element name the value of the attribute?
// A value can repeat the default of a component, so it needs no effect.
export const namesValue = (element, name, selectors, complete) =>
  hasEffect(element, name, selectors, complete, true);
