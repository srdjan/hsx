// semantik check: lists every class, data attribute and markup pattern in your
// pages that Alloy CSS does not allow, so a made-up one (an AI's or your own
// typo) can't slip through.
//
//   semantik check [paths... | - | --options file:line] [--in page.html#id] [--css your.css ...] [--allow name,name]
//
// Paths are files or folders (default: the current folder), or - for rendered
// HTML on standard input. The kit's vocabulary comes from dist/alloy.css, so
// it grows with the kit. --css adds the classes and data values your own
// stylesheets define. --allow names classes to skip, such as an icon font's.
// --in reads each path or standard input as a fragment in the element that
// receives it, and reports only what the fragment causes.
// --options lists the kit attributes that the elements on one line accept, with
// their values, and checks nothing.
// Rendered HTML (from - or checkHtml) parses attributes literally with no
// template skipping. In template files, a value written with template syntax
// (class="{{ x }}", <%= %>, <?= ?>, {expr}) is skipped, since only the
// server knows what it becomes. In a start tag, a server tag (<% %>, <? ?>,
// {{ }}, {% %}) is one opaque part. In a .php file, a Blade directive or {!! !!}
// is one too. If it stands between the attributes, it can add any attribute, so
// no rule reports a missing one on that element. A path that does not exist, an
// empty stdin, or an option without its value, exits 2. A problem exits 1.
// It also reports a kit data attribute that no selector of the kit, the page or
// --css can use on its element.

import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANY_ELEMENT, BOOLEAN, FREE_TEXT, HINTS, PERMITTED_LISTS } from './vocabulary.mjs';
import {
  HTML_NAME, TRANSPARENT, attrOf, dynamic, hasClass, hasEffect, isBound, isElement, namesValue, showsAttributes, subtree,
} from './selectors.mjs';

const MARKUP = new Set(['.html', '.htm', '.erb', '.php', '.twig', '.jinja', '.j2', '.njk', '.hbs', '.liquid', '.vue', '.svelte', '.jsx', '.tsx', '.astro', '.heex', '.templ']);
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
// A start tag of one of these closes an open element of the same name.
const IMPLIED_END = new Set(['li', 'option', 'optgroup']);
// The start tag of one of these closes an open dt or dd.
const DEFINITION = new Set(['dt', 'dd']);
// The start tag of one of these closes an open p. The HTML standard also names
// table, but a page in quirks mode keeps the table inside the p.
const CLOSES_P = new Set([
  'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'li',
  'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search', 'section', 'ul',
]);
const TABLE_CELLS = new Set(['td', 'th']);
const ROW_GROUPS = new Set(['tbody', 'thead', 'tfoot']);
const DIALOG_COMMANDS = new Set(['show-modal', 'close', 'request-close']);
const FLOAT_FIELDS = new Set(['input', 'select', 'textarea']);
// The page frame holds main, and HTML does not permit main in these elements.
const PAGE_PARTS = new Set([
  'article', 'aside', 'dd', 'details', 'dialog', 'fieldset', 'figure', 'footer', 'header', 'li', 'main', 'nav',
  'search', 'section', 'td', 'th',
]);

const TEMPLATE = /\{|<[%?]/;
const SERVER_MARKER = /<[%?]|\{[{%]/;
// A server tag can hold quotes and ">", which do not end an attribute or a tag.
const SERVER_TAG = String.raw`<%[^]*?%>|<\?[^]*?\?>|\{\{[^]*?\}\}|\{%[^]*?%\}`;
const SERVER = { tag: SERVER_TAG, value: TEMPLATE, wraps: /(?:[%?]>|[%}]\})$/ };

// The parentheses of a Blade directive, to a depth of 8. A string keeps its own.
const STRING = String.raw`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'`;
let PARENS = String.raw`\((?:${STRING}|[^()"'])*\)`;
for (let depth = 1; depth < 8; depth++) PARENS = String.raw`\((?:${STRING}|[^()"']|${PARENS})*\)`;
// A directive is not an Alpine or Vue attribute such as @click="..." or @keyup.enter.
const DIRECTIVE_NAME = String.raw`(?<![\w@])@[a-zA-Z]+(?![\w.:-]|\s*=)`;
const DIRECTIVE = String.raw`${DIRECTIVE_NAME}(?:\s*${PARENS})?`;
const BLADE = {
  tag: `${SERVER_TAG}|\\{!![^]*?!!\\}|${DIRECTIVE}`,
  value: /\{|<[%?]|@[a-zA-Z]/,
  wraps: /(?:[%?]>|[%}!]\}|\)|@\w+)$/,
};
const REFERENCE = /&#(x[\da-f]+|\d+);?|&([a-z][a-z\d]*);/gi;
// Named references need a semicolon. The checker supports only these names.
const NAMED_REFERENCES = new Map([
  ['amp', '&'], ['AMP', '&'], ['apos', "'"], ['gt', '>'], ['GT', '>'], ['lt', '<'], ['LT', '<'],
  ['quot', '"'], ['QUOT', '"'], ['nbsp', '\u00a0'], ['NonBreakingSpace', '\u00a0'], ['Tab', '\t'], ['NewLine', '\n'],
]);
const WINDOWS_1252 = new TextDecoder('windows-1252');
// A class name starts with a letter, _ or -, so .5rem isn't one.
const CLASS = /\.(-?(?:[_a-zA-Z]|\\.)(?:\\.|[\w-])*)/g;
const NON_CLASS_TEXT = /\[(?:\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\]"'\\])*\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(\\.)/gs;
const DATA_ATTRIBUTE = /^\s*(data-[\w-]+)\s*(?:([~|^$*]?)=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/i;
const SELECTOR_ARGUMENTS = /:(?:is|where|has|not)$/;
const LEADING_IS = /^:(?:is|where)\(([^()]*)\)/;
const TYPE_NAME = /^[a-zA-Z][\w-]*/;
// A type name, alone or with attribute selectors: a, a[data-variant].
const TYPED = /^([a-zA-Z][\w-]*)(?:\[[^\]]*\])*$/;
const PASS_THROUGH_AT_RULE = /^@(?:media|supports|layer|container|starting-style)\b/i;
const NESTING_AMPERSAND = /&(?![\w-])/;
const AMPERSAND = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.|&/gs;
const DATA_NAME = /\[\s*(data-[\w-]+)/gi;
const CSS_TOKEN = /\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.|[\s,>+~()[\]{};]/gs;

function* topLevel(text) {
  let depth = 0;
  let open;
  for (const { 0: token, index } of text.matchAll(CSS_TOKEN)) {
    if (token === '(' || token === '[') {
      if (depth === 0) open = index;
      depth++;
    } else if (token === ')' || token === ']') {
      depth--;
      if (depth === 0) yield { token, index, open };
    } else if (depth === 0) yield { token, index };
  }
}

// Splits on a separator outside parentheses, brackets, strings and escapes.
function splitTop(text, isSeparator) {
  const parts = [];
  let start = 0;
  for (const { token, index } of topLevel(text)) {
    if (!isSeparator(token)) continue;
    parts.push(text.slice(start, index));
    start = index + token.length;
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

// The element types a compound selector allows: its leading type name, or the
// type names of a leading :is() or :where() whose arguments are each a type
// name with no more than attribute selectors. Anything else allows any
// element ('*').
function typesOf(compound) {
  const args = LEADING_IS.exec(compound)?.[1].split(',').map((arg) => arg.trim());
  if (args) return args.every((arg) => TYPED.test(arg)) ? args.map((arg) => TYPED.exec(arg)[1].toLowerCase()) : ['*'];
  return [TYPE_NAME.exec(compound)?.[0].toLowerCase() ?? '*'];
}

function combineTypes(own, inherited) {
  if (!inherited || inherited.includes('*')) return own;
  if (own.includes('*')) return inherited;
  return own.filter((type) => inherited.includes(type));
}

// Only the subject of :is(), :where() or :not() shares the outer type, and
// only a compound carrying a top-level '&' shares the enclosing rule's host
// types. A relative selector in :has() describes a different element.
function scanCompound(compound, vocab, inherited, parentTypes) {
  let outside = '';
  let end = 0;
  const attrs = [];
  const parens = [];
  for (const { token, index, open } of topLevel(compound)) {
    if (token === ']') {
      attrs.push(compound.slice(open + 1, index));
      outside += compound.slice(end, open);
      end = index + 1;
    } else if (token === ')') {
      parens.push({ prefix: compound.slice(0, open), inner: compound.slice(open + 1, index) });
      outside += compound.slice(end, open);
      end = index + 1;
    }
  }
  outside += compound.slice(end);
  let types = combineTypes(typesOf(compound), inherited);
  if (parentTypes && NESTING_AMPERSAND.test(outside.replace(/\\./gs, ''))) {
    types = combineTypes(types, parentTypes);
  }
  for (const attr of attrs) addAttribute(attr, types, vocab);
  for (const { prefix, inner } of parens) {
    if (SELECTOR_ARGUMENTS.test(prefix)) scanList(inner, vocab, prefix.endsWith(':has') ? undefined : types);
    // A class in another function, such as :nth-child(), names no element.
    else addClasses(inner, ['*'], vocab);
  }
  addClasses(outside, types, vocab);
  return types;
}

function addClasses(text, types, vocab) {
  for (const [, escaped] of text.replace(NON_CLASS_TEXT, '$1').matchAll(CLASS)) {
    const name = escaped.replace(/\\(.)/g, '$1');
    if (!vocab.classes.has(name)) vocab.classes.set(name, new Set());
    for (const type of types) vocab.classes.get(name).add(type);
  }
}

function scanList(list, vocab, inherited, parentTypes) {
  const subjects = [];
  for (const selector of splitTop(list, (c) => c === ',')) {
    const parts = splitTop(selector, (token) => /^[\s>+~]/.test(token));
    if (!parts.length) continue;
    let subject;
    parts.forEach((part, i) => {
      subject = scanCompound(part, vocab, i === parts.length - 1 ? inherited : undefined, parentTypes);
    });
    subjects.push(subject);
  }
  return subjects.length ? [...new Set(subjects.flat())] : ['*'];
}

function addAttribute(text, types, vocab) {
  const match = DATA_ATTRIBUTE.exec(text);
  if (!match) return;
  const [, rawName, op, double, single, bare] = match;
  const name = rawName.toLowerCase();
  if (!vocab.types.has(name)) vocab.types.set(name, new Set());
  for (const type of types) vocab.types.get(name).add(type);
  const value = double ?? single ?? bare;
  if (op !== '' && op !== '~') return;
  if (!vocab.values.has(name)) vocab.values.set(name, new Map());
  const byValue = vocab.values.get(name);
  if (!byValue.has(value)) byValue.set(value, new Set());
  for (const type of types) byValue.get(value).add(type);
}

const newVocabulary = () => ({ classes: new Map(), types: new Map(), values: new Map(), selectors: new Map() });

// Native CSS nesting: "&" is the parent rule, and a selector without it is
// relative to the parent.
function resolveNesting(selector, parent) {
  const children = splitTop(selector, (c) => c === ',');
  if (!parent) return children;
  const host = `:is(${parent})`;
  return children.map((child) => {
    const resolved = child.replace(AMPERSAND, (token) => token === '&' ? host : token);
    return resolved === child ? `${host} ${child}` : resolved;
  });
}

// Keeps a selector under each data attribute that it names.
function addSelector(selector, vocab) {
  for (const [, rawName] of selector.matchAll(DATA_NAME)) {
    const name = rawName.toLowerCase();
    if (!vocab.selectors.has(name)) vocab.selectors.set(name, new Set());
    vocab.selectors.get(name).add(selector);
  }
}

// Reads a stylesheet into a vocabulary: its classes and data attribute names
// with the element types of their selectors, each data value with the element
// types that carry it, and the selectors that name a data attribute. Sass writes
// attribute values without quotes, so both forms count. Tracks the enclosing
// rule's selector and subject host types across native CSS nesting and
// conditional at-rules.
function readCss(css, vocab) {
  let text = '';
  let start = 0;
  let parens = 0;
  const stack = [];
  for (const { 0: token, index } of css.matchAll(CSS_TOKEN)) {
    if (token.startsWith('/*')) {
      text += css.slice(start, index);
    } else if (token === '{') {
      const selector = (text + css.slice(start, index)).trim();
      const parent = stack.at(-1);
      if (selector.startsWith('@')) stack.push(PASS_THROUGH_AT_RULE.test(selector) ? parent : undefined);
      else {
        const resolved = resolveNesting(selector, parent?.selector);
        for (const one of resolved) addSelector(one, vocab);
        stack.push({ types: scanList(selector, vocab, undefined, parent?.types), selector: resolved.join(', ') });
      }
      text = '';
    } else if (token === '}') {
      stack.pop();
      text = '';
    } else if (token === ';' && parens <= 0) {
      text = '';
    } else {
      if (token === '(') parens++;
      else if (token === ')') parens--;
      continue;
    }
    start = index + token.length;
  }
  return vocab;
}

// A tag name that starts with a capital and has a lowercase letter, such as
// Link, is a component and keeps its case. HTML names are read as lowercase.
const COMPONENT = /^[A-Z].*[a-z]/;

function impliedParent(current, tag) {
  if (CLOSES_P.has(tag) && current.tag === 'p') current = current.parent;
  if (tag === 'optgroup' && current.tag === 'option') current = current.parent;
  if (IMPLIED_END.has(tag) && current.tag === tag) return current.parent;
  if (DEFINITION.has(tag) && DEFINITION.has(current.tag)) return current.parent;
  const group = ROW_GROUPS.has(tag);
  if (!group && !TABLE_CELLS.has(tag) && tag !== 'tr') return current;

  // A new row group closes the previous group, including open rows and cells.
  for (let open = current; open.parent; open = open.parent) {
    if (open.tag === 'table' || open.tag === 'template') return group ? open : current;
    if (group) continue;
    if (open.tag === 'tr') return tag === 'tr' ? open.parent : current;
    if (tag !== 'tr' && TABLE_CELLS.has(open.tag)) return open.parent;
  }
  return current;
}

const childScope = (parent) => parent.nativeTemplate ? parent : parent.scope;

// The HTML tree, as far as the markup rules need it. Start tags carry their
// attributes and line; a raw-text element keeps its text as raw.
function parse(text, extension, rendered, firstLine = 1) {
  // A HEEx <.component> is not read as a tag, but it can wrap a table.
  const hiddenTags = !rendered && /<\/[.:]/.test(text);
  const server = rendered ? null : extension === '.php' ? BLADE : SERVER;
  const nativeTemplates = rendered || extension !== '.vue';
  const html = rendered || extension === '.html' || extension === '.htm';
  const tagName = (name) => !html && COMPONENT.test(name) ? name : name.toLowerCase();
  const elements = [];
  let current = {};
  let line = firstLine;
  let counted = 0;
  let hasServerTags = false;
  let scanned = 0;
  const checkNonRaw = (upto) => {
    if (!hasServerTags && SERVER_MARKER.test(text.slice(scanned, upto))) hasServerTags = true;
    scanned = upto;
  };
  const lineAt = (index) => {
    line += text.slice(counted, index).split(/\r\n|[\r\n]/).length - 1;
    counted = index;
    return line;
  };
  const tags = /<!--[\s\S]*?(?:-->|$)|<\/([a-zA-Z][\w:.-]*)[^>]*|<([a-zA-Z][\w:.-]*)/g;
  let start;
  while ((start = tags.exec(text))) {
    if (start[1]) {
      const tag = tagName(start[1]);
      for (let open = current; open.parent; open = open.parent) {
        if (open.tag === tag) {
          current = open.parent;
          break;
        }
      }
    } else if (start[2]) {
      const tag = tagName(start[2]);
      const elementLine = lineAt(start.index);
      const { attrs, serverAttrs, selfClosing } = readAttributes(text, tags, lineAt, server);
      current = impliedParent(current, tag);
      const scope = childScope(current);
      const nativeTemplate = nativeTemplates && tag === 'template';
      const element = { tag, attrs, serverAttrs, line: elementLine, parent: current, children: [], scope, nativeTemplate };
      // A table needs a direct wrapper. A form can start farther up the page.
      if (tag === 'table') element.unseenWrapper = hiddenTags || Boolean(server?.wraps.test(text.slice(0, start.index).trimEnd()));
      current.children?.push(element);
      elements.push(element);
      if (selfClosing || VOID.has(tag)) continue;
      if (RAW_TEXT.has(tag)) {
        checkNonRaw(tags.lastIndex);
        const close = new RegExp(`</${tag}(?=[\\t\\n\\f\\r />])[^>]*>`, 'ig');
        close.lastIndex = tags.lastIndex;
        const closing = close.exec(text);
        element.raw = text.slice(tags.lastIndex, closing ? closing.index : text.length);
        tags.lastIndex = closing ? close.lastIndex : text.length;
        scanned = tags.lastIndex;
      } else current = element;
    }
  }
  checkNonRaw(text.length);
  return { elements, staticHtml: rendered || ((extension === '.html' || extension === '.htm') && !hasServerTags) };
}

function decodeAttribute(value) {
  let unresolvedReference = false;
  const decoded = value.replace(/\r\n?/g, '\n').replace(REFERENCE, (reference, number, name) => {
    if (name) {
      if (NAMED_REFERENCES.has(name)) return NAMED_REFERENCES.get(name);
      unresolvedReference = true;
      return reference;
    }
    // The leading zero makes x41 and X41 hexadecimal. Decimal digits stay decimal.
    const code = Number('0' + number);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd';
    if (code <= 0x9f) return WINDOWS_1252.decode(Uint8Array.of(code));
    return String.fromCodePoint(code);
  });
  return { value: decoded, unresolvedReference };
}

// Attributes in double, single or no quotes, or a {braced} expression (JSX
// and Svelte), up to the ">" that ends the tag. serverAttrs says that a server
// tag stands between them. When server is null (rendered HTML), attributes are
// read literally with no template or braced-expression skipping.
function readAttributes(text, tags, lineAt, server) {
  const attrs = [];
  if (!server) {
    const tokens = />|([^\s"'<>/=]+)(\s*=\s*)?|$/g;
    const values = /"([^"]*)"?|'([^']*)'?|([^\s>]*)/y;
    tokens.lastIndex = tags.lastIndex;
    let token;
    while ((token = tokens.exec(text))[1]) {
      const [, name, assigned] = token;
      const attr = { name: name.toLowerCase(), value: null, line: lineAt(token.index) };
      attrs.push(attr);
      if (!assigned) continue;
      values.lastIndex = tokens.lastIndex;
      const [, double, single, bare] = values.exec(text);
      tokens.lastIndex = values.lastIndex;
      const decoded = decodeAttribute(double ?? single ?? bare);
      attr.value = decoded.value;
      if (decoded.unresolvedReference) attr.unresolvedReference = true;
    }
    tags.lastIndex = tokens.lastIndex;
    return { attrs, serverAttrs: false, selfClosing: text[token.index - 1] === '/' };
  }
  let serverAttrs = false;
  // A name stops before a server tag. "{%" is never a braced expression.
  const tokens = new RegExp(String.raw`>|(?:(${server.tag})|((?:(?!\{[{%])[^\s"'<>/=])+))(\s*=\s*)?|$`, 'g');
  const values = new RegExp(String.raw`"((?:${server.tag}|[^"])*)"?|'((?:${server.tag}|[^'])*)'?|(\{(?!%))|((?:${server.tag}|[^\s>])*)`, 'y');
  const braces = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[{}]/gs;
  tokens.lastIndex = tags.lastIndex;
  let token;
  while ((token = tokens.exec(text))[1] || token[2]) {
    const [, serverTag, name = '', assigned] = token;
    const attr = { name: name.toLowerCase(), value: null, line: lineAt(token.index) };
    // A value after a server tag is read, but no attribute gets it.
    if (serverTag) serverAttrs = true;
    else attrs.push(attr);
    if (!assigned) continue;

    values.lastIndex = tokens.lastIndex;
    const [, double, single, braced, bare] = values.exec(text);
    tokens.lastIndex = values.lastIndex;
    if (braced) {
      braces.lastIndex = values.lastIndex;
      tokens.lastIndex = text.length;
      let depth = 1;
      for (const brace of text.matchAll(braces)) {
        if (brace[0] === '{') depth++;
        else if (brace[0] === '}' && --depth === 0) {
          tokens.lastIndex = brace.index + 1;
          break;
        }
      }
    }

    const value = double ?? single ?? braced ?? bare;
    if (server.value.test(value)) {
      attr.dynamic = true;
      attr.value = value;
    } else {
      const decoded = decodeAttribute(value);
      attr.value = decoded.value;
      if (decoded.unresolvedReference) attr.unresolvedReference = true;
    }
  }
  tags.lastIndex = tokens.lastIndex;
  return { attrs, serverAttrs, selfClosing: text[token.index - 1] === '/' };
}

function someBelow(element, matches) {
  return element.children.some((child) =>
    child.scope === element.scope && (matches(child) || someBelow(child, matches)));
}
function ancestorMatching(element, matches) {
  for (let up = element.parent; up?.tag && up.scope === element.scope; up = up.parent) if (matches(up)) return up;
  return undefined;
}
const ancestor = (element, tag) => ancestorMatching(element, (up) => up.tag === tag);
// Only a complete page shows each ancestor. A template can go anywhere.
const showsAncestors = (element, complete) => complete && !element.scope;

// A link or a control that the reader needs. An input of an unknown type can be hidden.
function isControl(element) {
  if (element.tag !== 'input') return ['a', 'button', 'select', 'textarea'].includes(element.tag);
  const type = attrOf(element, 'type');
  if (type) return !type.dynamic && !isBound(element, 'type') && type.value?.toLowerCase() !== 'hidden';
  return showsAttributes(element) && !isBound(element, 'type');
}

const hidesStackedControl = (element) => TABLE_CELLS.has(element.tag)
  && attrOf(element, 'data-hide')?.value === 'stacked' && someBelow(element, isControl);

const fixedAttr = (el, name) => !dynamic(el, name) && attrOf(el, name);
const mayHave = (el, name) => attrOf(el, name) || dynamic(el, name);
// The value that the text shows, or undefined. A bare attribute has an empty value.
const valueOf = (el, name) => {
  const attr = fixedAttr(el, name);
  return attr && !attr.unresolvedReference ? attr.value ?? '' : undefined;
};
const lacks = (el, name) => showsAttributes(el) && !mayHave(el, name);
const isFold = (element) => element.tag === 'details' && fixedAttr(element, 'data-fold');

const hasKnownWrapper = (table) => table.tag === 'table' && !table.unseenWrapper
  && HTML_NAME.test(table.parent.tag ?? '') && !TRANSPARENT.has(table.parent.tag);
const stacks = (table) => hasKnownWrapper(table) && fixedAttr(table, 'data-stack')
  && fixedAttr(table.parent, 'role')?.value === 'region' && fixedAttr(table.parent, 'tabindex');

const hasOrBinds = (element, name) => attrOf(element, name) || isBound(element, name);
const firstChildOfType = (parent, tag) => parent.children.find((child) => child.tag === tag);

function hasTableAction(container) {
  let hiddenCell;
  return someBelow(container, (control) => {
    const { tag, parent } = control;
    const link = tag === 'a' && fixedAttr(control, 'href');
    const summary = tag === 'details' ? !firstChildOfType(control, 'summary')
      : tag === 'summary' && parent.tag === 'details' && firstChildOfType(parent, tag) === control;
    const field = tag !== 'a' && isControl(control) && !mayHave(control, 'disabled')
      && !(tag === 'input' && dynamic(control, 'type'));
    if (!link && !summary && !field) return false;

    for (let el = control; el.tag && el.scope === control.scope; el = el.parent) {
      if (!showsAttributes(el) || mayHave(el, 'hidden') || mayHave(el, 'inert')) return false;
      if (el === hiddenCell) return false;
      if ((container.tag === 'thead' || el === container) && hidesStackedControl(el)) {
        hiddenCell = el;
        return false;
      }
      if (el.parent === container && el.tag === 'details' && mayHave(el, 'data-fold')) return false;
      // A disabled fieldset leaves the fields in its first legend enabled.
      if (field && el.parent.tag === 'fieldset' && mayHave(el.parent, 'disabled')
        && (el.tag !== 'legend' || firstChildOfType(el.parent, 'legend') !== el)) return false;
    }
    return true;
  });
}

function checkValue(name, value, tag, kit, page) {
  if (FREE_TEXT.includes(name) || BOOLEAN.includes(name) || name === 'data-bars') {
    const styled = [kit, page].some((vocab) => vocab.types.get(name)?.has('*') || vocab.types.get(name)?.has(tag));
    if (!styled) return `${name}  is not used on <${tag}>`;
    if (name === 'data-bars') {
      const scale = Number(value);
      const number = /^[\t\n\f\r ]*\+?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?[\t\n\f\r ]*$/i;
      if (!number.test(value) || !Number.isFinite(scale) || scale <= 0) {
        return `${name}="${value}"  requires a positive number`;
      }
    }
    return BOOLEAN.includes(name) && value ? `${name}="${value}"  takes no value` : undefined;
  }
  const known = kit.values.get(name);
  const parts = PERMITTED_LISTS[name]?.includes(value) ? value.split(' ') : [value];
  const extra = page.values.get(name);
  for (const part of parts) {
    const types = [known.get(part), extra?.get(part)].filter(Boolean);
    if (!types.length) return `${name}="${value}"  is not in the vocabulary`;
    if (!types.some((set) => set.has('*') || set.has(tag))) return `${name}="${value}"  is not used on <${tag}>`;
  }
}

// An unknown class, or a kit class on an element that no stylesheet styles
// with it. A page's own class is not limited.
function checkClass(name, tag, kit, page) {
  const hosts = [kit.classes.get(name), page.classes.get(name)].filter(Boolean);
  if (!hosts.length) {
    const hint = HINTS.find(([pattern]) => pattern.test(name))?.[1];
    return hint ? `.${name}  semantik: ${hint}` : `.${name}`;
  }
  if (bundled.classes.has(name) && HTML_NAME.test(tag) && tag !== 'component'
    && !hosts.some((types) => types.has('*') || types.has(tag))) return `.${name}  is not used on <${tag}>`;
}

function formOwner(element, scopeData) {
  if (!showsAttributes(element) || dynamic(element, 'form')) return { kind: 'unknown' };
  const formAttr = attrOf(element, 'form');
  if (formAttr) {
    if (formAttr.unresolvedReference) return { kind: 'unknown' };
    if (!formAttr.value) return { kind: 'none' };
    if (!scopeData.complete || element.scope) return { kind: 'unknown' };
    const target = scopeData.byId.get(formAttr.value)?.[0];
    if (target) {
      if (dynamic(target, 'id')) return { kind: 'unknown' };
      if (target.tag === 'form') return { kind: 'form', form: target };
      return scopeData.hasUnresolvedFormId || !HTML_NAME.test(target.tag) ? { kind: 'unknown' } : { kind: 'none' };
    }
    return scopeData.hasUnresolvedFormId ? { kind: 'unknown' } : { kind: 'none' };
  }
  const up = ancestor(element, 'form');
  if (up) return { kind: 'form', form: up };
  return scopeData.complete && !element.scope ? { kind: 'none' } : { kind: 'unknown' };
}

// A message can name a second line. In a placed check, the lines after end are those of the fragment.
function lineRef(named, from, end) {
  const inFragment = named > end;
  const side = inFragment === (from > end) ? '' : ` of the ${inFragment ? 'fragment' : 'page'}`;
  return `line ${inFragment ? named - end : named}${side}`;
}

function checkTabs(element, report, scopeData) {
  const first = element.children[0];
  if (!first) return;
  const panels = element.children.filter((c) => c.tag === 'section');
  const limit = Math.min(panels.length, 12);
  // With no selection, the first panel shows.
  const reachable = new Set([0]);
  const extra = new Set();
  const all = [];
  for (const row of subtree(first)) {
    const bound = dynamic(row, 'role');
    if (!bound && attrOf(row, 'role')?.value !== 'radiogroup') continue;
    const radios = [];
    // CSS counts every direct label, even a label without a radio.
    const labels = row.children.filter((c) => c.tag === 'label' && c.scope === row.scope);
    for (const [index, label] of labels.entries()) {
      for (const input of label.children) {
        if (input.tag !== 'input') continue;
        const unknownType = dynamic(input, 'type');
        if (!unknownType && attrOf(input, 'type')?.value?.toLowerCase() !== 'radio') continue;
        if (index < limit) reachable.add(index);
        if (bound || unknownType) continue;
        radios.push(input);
        all.push(input);
        if (index >= limit) extra.add(label);
      }
    }
    if (radios.length < 2) continue;
    let shared;
    for (const input of radios) {
      const name = valueOf(input, 'name');
      if (name === undefined && mayHave(input, 'name')) continue;
      shared ??= name;
      if (!name || name !== shared) {
        report(input.line, 'radios in .tabs must share a nonempty name');
        break;
      }
    }
    let owner;
    for (const input of radios) {
      const current = formOwner(input, scopeData);
      if (current.kind === 'unknown') continue;
      owner ??= current;
      if (current.form !== owner.form) {
        report(input.line, 'radios in .tabs must belong to the same form');
        break;
      }
    }
  }
  for (const [index, panel] of panels.entries()) {
    if (!reachable.has(index)) {
      report(panel.line, 'section in .tabs has no matching tab, so it never shows');
    }
  }
  for (const label of extra) report(label.line, 'tab in .tabs has no visible panel');
  checkSharedNames('.tabs', element, all, report, scopeData);
}

// Radios with one name and one form owner are one group, also across two sets of views.
function checkSharedNames(kind, element, radios, report, scopeData) {
  // One row of radios can be a part of .tabs and of .revisions. It is one set.
  if (scopeData.viewRadios.some((other) => radios.includes(other.input))) return;
  const own = [];
  let taken;
  for (const input of radios) {
    const name = valueOf(input, 'name');
    const owner = formOwner(input, scopeData);
    if (!name || owner.kind === 'unknown') continue;
    taken ??= scopeData.viewRadios.find((other) => other.name === name && other.form === owner.form);
    own.push({ kind, input, name, form: owner.form, line: element.line });
  }
  if (taken) {
    const other = lineRef(taken.line, element.line, scopeData.end);
    report(element.line, `radios in ${kind} share the name "${taken.name}" with the ${taken.kind} on ${other}, so each set changes the other`);
  }
  scopeData.viewRadios.push(...own);
}

// .revisions: the two radio values that select a version, and no form control in the text
// of one version, because a control that the view hides still submits.
const REVISION_VALUES = ['revised', 'original'];
const REVISION_CONTROLS = new Set(['input', 'select', 'textarea']);
function checkRevisions(element, report, scopeData) {
  if (REVISION_CONTROLS.has(element.tag)) {
    const change = ancestorMatching(element, (up) => up.tag === 'ins' || up.tag === 'del');
    if (change && ancestorMatching(change, (up) => hasClass(up, 'revisions'))) {
      report(element.line, `<${element.tag}> in <${change.tag}> in .revisions still submits when the view hides it`);
    }
  }
  if (!scopeData.complete || !hasClass(element, 'revisions')) return;
  const radios = element.children.filter((child) => child.tag === 'fieldset')
    .flatMap((fieldset) => [...subtree(fieldset)])
    .filter((input) => input.tag === 'input' && attrOf(input, 'type')?.value?.toLowerCase() === 'radio');
  if (radios.some((input) => dynamic(input, 'value'))) return;
  const values = new Set(radios.map((input) => attrOf(input, 'value')?.value));
  for (const value of REVISION_VALUES) {
    if (!values.has(value)) report(element.line, `.revisions has no radio with value="${value}" in a fieldset child`);
  }
  const views = radios.filter((input) => REVISION_VALUES.includes(attrOf(input, 'value')?.value));
  checkSharedNames('.revisions', element, views, report, scopeData);
}

function intervalAttr(radio, name, fallback) {
  if (!showsAttributes(radio) || dynamic(radio, name)) return;
  const attr = attrOf(radio, name);
  if (attr?.unresolvedReference) return;
  return attr ? attr.value ?? '' : fallback;
}

function checkInterval(list, report) {
  const names = new Set();
  for (const row of list.children) {
    if (row.tag !== 'li') continue;
    const inputs = row.children.flatMap((child) => child.tag === 'label' ? child.children : child)
      .filter((child) => child.tag === 'input');
    const radios = inputs.filter((input) => fixedAttr(input, 'type')?.value?.toLowerCase() === 'radio');
    for (const radio of radios) {
      const name = intervalAttr(radio, 'name');
      if (name) names.add(name);
    }
    if (radios.length !== 2) {
      if (radios.length > 2 || !inputs.some((input) => dynamic(input, 'type') || !showsAttributes(input))) {
        report(row.line, 'li in .interval must have exactly two radios');
      }
      continue;
    }
    // A radio sends "on" without a value attribute and "" with a bare one.
    const [a, b] = radios.map((radio) => intervalAttr(radio, 'value', 'on'));
    if (a !== undefined && b !== undefined && a !== b) {
      report(row.line, 'radios in the same .interval row must have the same value');
    }
  }
  if (names.size > 2) report(list.line, 'ol.interval has more than two radio names');
}

const isStepScope = (el) => el.tag === 'li' && el.parent?.tag === 'ol' && el.parent.scope === el.scope
  && (hasClass(el.parent, 'steps') || dynamic(el.parent, 'class') || dynamic(el.parent, 'classname') || !showsAttributes(el.parent))
  && el.children.some((child) => child.tag === 'details' && child.scope === el.scope);

function checkFormState(element, state, report, scopeData) {
  if (element.tag === 'form' || element.tag === 'fieldset') return;
  const form = ancestor(element, 'form');
  const inStep = isStepScope(element) || Boolean(ancestorMatching(element, isStepScope));
  if (showsAncestors(element, scopeData.complete) && !form && !ancestor(element, 'fieldset') && !inStep) {
    report(element.line, `data-show="${state}" is not inside a form or fieldset`);
  }
  if (!scopeData.complete || !form || element.scope || element.tag !== 'output' || !['complete', 'incomplete'].includes(state)) return;
  const refs = fixedAttr(element, 'for');
  if (!refs?.value || refs.unresolvedReference) return;
  for (const id of refs.value.split(/[\t\n\f\r ]+/)) {
    const [control, second] = scopeData.byId.get(id) ?? [];
    if (!control || second || dynamic(control, 'id')) continue;
    if (!['input', 'select', 'textarea', 'button'].includes(control.tag)) continue;
    const owner = formOwner(control, scopeData);
    if (owner.kind !== 'unknown' && owner.form !== form) {
      report(element.line, `output[data-show="${state}"] names #${id} outside its form`);
    }
  }
}

function checkSteps(element, report, staticHtml, complete) {
  const role = attrOf(element, 'role');
  if (showsAncestors(element, complete) && !ancestor(element, 'nav') && !isBound(element, 'role')
    && !role?.dynamic && role?.value !== 'list') {
    report(element.line, 'ol.steps has no role="list"');
  }
  const stepDetails = [];
  const staticSteps = [];
  for (const item of element.children) {
    if (item.tag !== 'li' || item.scope !== element.scope) continue;
    const details = item.children.filter((c) => c.tag === 'details' && c.scope === item.scope);
    if (details.length) {
      stepDetails.push(...details);
      if (showsAttributes(item) && !dynamic(item, 'aria-current') && attrOf(item, 'aria-current')?.value === 'step') {
        report(item.line, 'li with details in ol.steps cannot have aria-current="step"');
      }
    } else if (attrOf(item, 'aria-current')?.value === 'step') {
      staticSteps.push(item);
    }
  }
  let shared;
  for (const d of stepDetails) {
    if (!showsAttributes(d) || dynamic(d, 'name') || attrOf(d, 'name')?.unresolvedReference) continue;
    const name = attrOf(d, 'name')?.value;
    if (!name || (staticHtml && shared !== undefined && name !== shared)) {
      report(d.line, 'details in ol.steps must share a nonempty name');
      break;
    }
    shared ??= name;
  }
  if (complete) {
    for (const extra of staticSteps.slice(1)) {
      report(extra.line, 'ol.steps has more than one aria-current="step"');
    }
  }
}

// An id with a character reference that the checker does not decode can be each id with the same start and end.
function canBe(unresolved, id) {
  const parts = unresolved.split(/&[a-z][a-z\d]*;/i);
  return id.startsWith(parts[0]) && id.endsWith(parts.at(-1));
}

// popovertarget and commandfor name an element by its id.
const INVOKERS = { popovertarget: ['button', 'input'], commandfor: ['button'] };
function checkInvokers(element, report, scopeData) {
  const { tag, line } = element;
  const names = Object.keys(INVOKERS).filter((name) => INVOKERS[name].includes(tag));
  if (!names.length) return;
  const targetOf = (name) => scopeData.byId.get(valueOf(element, name)) ?? [];
  for (const name of names) {
    const id = valueOf(element, name);
    if (id === undefined) continue;
    if (!id.trim()) report(line, `<${tag}> has an empty ${name} attribute`);
    else if (scopeData.complete) checkTarget(element, name, id, targetOf(name), report, scopeData);
  }
  if (tag === 'button') {
    if (names.some((name) => fixedAttr(element, name)?.value?.trim()) && showsAttributes(element)
      && !dynamic(element, 'type') && attrOf(element, 'type')?.value?.toLowerCase() !== 'button'
      && formOwner(element, scopeData).kind === 'form') {
      report(line, '<button> invokes a control inside a form: add type="button"');
    }
    const command = valueOf(element, 'command');
    const [target, second] = targetOf('commandfor');
    if (scopeData.complete && DIALOG_COMMANDS.has(command?.toLowerCase()) && target && !second
      && HTML_NAME.test(target.tag) && target.tag !== 'dialog') {
      report(line, `<button> uses command="${command}" on #${valueOf(element, 'commandfor')}, which is <${target.tag}>, not <dialog>`);
    }
  }
  const [popover] = targetOf('popovertarget');
  if (popover && ['status', 'alert'].includes(attrOf(popover, 'role')?.value) && !isBound(popover, 'role')
    && attrOf(popover, 'popover')?.value === 'manual' && toggles(element) && !holds(popover, element)) {
    report(line, `<${tag}> toggles the status popover #${valueOf(element, 'popovertarget')}: add popovertargetaction="show"`);
  }
}
// Without popovertargetaction, or with an invalid value, the button toggles.
function toggles(element) {
  const action = attrOf(element, 'popovertargetaction');
  if (action) return !dynamic(element, 'popovertargetaction') && !['show', 'hide'].includes(action.value);
  return lacks(element, 'popovertargetaction');
}
function checkTarget({ tag, line, scope }, name, id, [target, ...extras], report, scopeData) {
  // A button in a template can be cloned next to an id of the page.
  if (!target && !scope && !scopeData.unresolvedIds.some((other) => canBe(other, id))) {
    report(line, `<${tag}> names #${id} in ${name}, but the page has no such id`);
  }
  if (extras.length && !scopeData.reportedDuplicates.has(id)) {
    scopeData.reportedDuplicates.add(id);
    for (const extra of extras) {
      report(extra.line, `duplicate id "${id}" (first on ${lineRef(target.line, extra.line, scopeData.end)})`);
    }
  }
  if (name === 'popovertarget' && target && !extras.length && !dynamic(target, 'id')
    && HTML_NAME.test(target.tag) && lacks(target, 'popover')) {
    report(line, `<${tag}> targets #${id} in popovertarget, which has no popover attribute`);
  }
}

// What the markup rules say about one element.
function markupRules(element, report, scopeData, staticHtml) {
  const { tag, parent } = element;
  const { complete } = scopeData;
  if (attrOf(element, 'data-tooltip') && !isBound(element, 'aria-label')) {
    const label = attrOf(element, 'aria-label');
    if (!label) {
      if (showsAttributes(element)) report(element.line, `<${tag}> has data-tooltip but no aria-label`);
    } else if (!label.value?.trim()) report(element.line, `<${tag}> has data-tooltip but aria-label is blank`);
  }
  if (element.parent.tag === 'menu' && attrOf(element.parent, 'popover') && !['li', 'script', 'template'].includes(tag)) {
    report(element.line, `<${tag}> in menu[popover] is not li`);
  }
  const role = attrOf(element, 'role');
  if (tag === 'table' && attrOf(element, 'data-stack') && !isBound(element, 'role')
    && (role ? !role.dynamic && role.value !== 'table' : showsAttributes(element))) {
    report(element.line, 'table[data-stack] has no role="table"');
  }
  // The kit stacks a table only as a child of [role="region"][tabindex].
  if (hasKnownWrapper(element) && attrOf(element, 'data-stack') && showsAttributes(parent)) {
    const parentRole = attrOf(parent, 'role');
    const region = isBound(parent, 'role') || parentRole?.dynamic || parentRole?.value === 'region';
    if (!region || !hasOrBinds(parent, 'tabindex')) {
      report(element.line, 'table[data-stack] is not directly inside role="region" with tabindex, so it never stacks');
    }
  }
  if (tag === 'thead' && stacks(parent) && hasTableAction(element)) {
    report(element.line, 'thead hides a control when the table stacks');
  }
  if (tag === 'td' && parent.tag === 'tr' && element.children.some(isFold)) {
    // Browsers insert a tbody around rows written directly under a table.
    const group = parent.parent;
    const table = ROW_GROUPS.has(group.tag) ? group.parent : group;
    if (stacks(table) && hasTableAction(element)) {
      report(element.line, 'td with details[data-fold] hides a control outside the fold in wide tables');
    }
  }
  if (tag === 'details' && attrOf(element, 'data-fold') && parent.tag === 'td') {
    if (attrOf(parent, 'data-label')) {
      report(element.line, 'details[data-fold] is in a cell with data-label, so the closed row hides it');
    }
    const table = ancestor(element, 'table');
    if (attrOf(parent, 'data-hide')?.value === 'stacked' && table && attrOf(table, 'data-stack')) {
      report(element.line, 'details[data-fold] is in td[data-hide="stacked"], so it never shows');
    }
  }
  if (attrOf(element, 'aria-busy')?.value === 'true' && !hasOrBinds(element, 'inert')
    && showsAttributes(element)
    && (attrOf(element, 'data-skeleton') || someBelow(element, (inner) => attrOf(inner, 'data-skeleton')))) {
    report(element.line, 'aria-busy="true" region has data-skeleton but no inert');
  }
  checkInvokers(element, report, scopeData);
  if (hidesStackedControl(element)) {
    report(element.line, `${tag}[data-hide="stacked"] hides a control when the table stacks`);
  }
  const state = attrOf(element, 'data-show')?.value;
  if (state === 'focus' && showsAncestors(element, complete) && !ancestor(element, 'search')) {
    report(element.line, 'data-show="focus" is not inside search');
  }
  if (['changed', 'unchanged', 'complete', 'incomplete', 'invalid'].includes(state) && !dynamic(element, 'data-show')) {
    checkFormState(element, state, report, scopeData);
  }
  if (complete && hasClass(element, 'tabs')) checkTabs(element, report, scopeData);
  if (tag === 'ol' && hasClass(element, 'steps')) checkSteps(element, report, staticHtml, complete);
  if (hasClass(element, 'float-label')) {
    const kids = element.children;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].tag !== 'label') continue;
      const prev = kids[i - 1];
      if (!prev || (HTML_NAME.test(prev.tag) && !FLOAT_FIELDS.has(prev.tag))) {
        report(kids[i].line, 'label in .float-label must directly follow its input, select or textarea');
      }
    }
  }
  if (hasClass(element, 'toggle') && ancestorMatching(element, (up) => hasClass(up, 'toggle'))) {
    report(element.line, '.toggle cannot be nested inside .toggle');
  }
  if (hasClass(element, 'shell')) {
    const outer = ancestorMatching(element, (up) => hasClass(up, 'card') || PAGE_PARTS.has(up.tag));
    if (outer) report(element.line, `.shell is inside ${hasClass(outer, 'card') ? '.card' : `<${outer.tag}>`}, but it is the frame of the page`);
  }
  checkRevisions(element, report, scopeData);
}

function problemsIn({ elements, staticHtml }, kit, kitNames, end = Infinity) {
  const found = [];
  const report = (line, message) => found.push({ line, message });
  // A complete static (or rendered) page shows each of its ids.
  const complete = staticHtml && elements.some((element) => element.tag === 'html')
    && elements.every((element) => showsAttributes(element) && !isBound(element, 'id') && !attrOf(element, 'id')?.dynamic);
  const scopes = new Map();
  for (const element of elements) {
    if (!scopes.has(element.scope)) {
      scopes.set(element.scope, {
        page: newVocabulary(), byId: new Map(), reportedDuplicates: new Set(),
        unresolvedIds: [], hasUnresolvedFormId: false, viewRadios: [], complete, end,
      });
    }
    const scopeData = scopes.get(element.scope);
    const { page, byId } = scopeData;
    const id = attrOf(element, 'id');
    if (element.tag === 'form' && (id?.unresolvedReference || dynamic(element, 'id'))) {
      scopeData.hasUnresolvedFormId = true;
    }
    // An id with a character reference that the checker does not decode has no known value.
    if (id?.unresolvedReference) scopeData.unresolvedIds.push(id.value);
    else if (id?.value && !id.dynamic) {
      if (!byId.has(id.value)) byId.set(id.value, []);
      byId.get(id.value).push(element);
    }
    if (element.tag === 'style' && element.raw) readCss(element.raw, page);
  }
  const seen = new Set();
  for (const element of elements) {
    const scopeData = scopes.get(element.scope);
    const { page } = scopeData;
    const accepted = [];
    for (const attr of element.attrs) {
      const { name, value, line, dynamic } = attr;
      const plain = value !== null && !dynamic;
      if ((name === 'class' || name === 'classname') && plain) {
        for (const [className] of value.matchAll(/[^\t\n\f\r ]+/g)) {
          const message = checkClass(className, element.tag, kit, page);
          if (message && !seen.has(`${line} ${message}`)) {
            seen.add(`${line} ${message}`);
            report(line, message);
          }
        }
      } else if (name === 'style' && plain) {
        const css = value.replace(CSS_TOKEN, (token) => token.startsWith('/*') ? ' ' : token);
        for (const declaration of splitTop(css, (c) => c === ';')) {
          const property = declaration.split(':')[0].trim();
          if (!property.startsWith('--')) report(line, `style sets ${property}, not a custom property`);
        }
      } else {
        const kitName = kitNames.find((candidate) => name.startsWith(candidate));
        if (kitName && kitName !== name) {
          report(line, `${name} starts with the kit attribute ${kitName}`);
        } else if (kitName && (value === null || plain)) {
          const message = checkValue(name, value ?? '', element.tag, kit, page);
          if (message) report(line, message);
          else accepted.push(attr);
        }
      }
    }
    const ruled = found.length;
    if (staticHtml && element.tag === 'ol' && hasClass(element, 'interval')) checkInterval(element, report);
    markupRules(element, report, scopeData, staticHtml);
    const specific = found.slice(ruled);
    for (const { name, value, line } of accepted) {
      if (!isElement(element) || ANY_ELEMENT.includes(name)) continue;
      // A markup rule that names the attribute says more than this one.
      if (specific.some(({ message }) => message.includes(name))) continue;
      const selectors = [...kit.selectors.get(name) ?? []];
      // A clone can use enclosing styles. Its own styles stay inert outside the template.
      for (let current = element; current; current = current.scope) {
        selectors.push(...scopes.get(current.scope).page.selectors.get(name) ?? []);
      }
      const attribute = value === null ? name : `${name}="${value}"`;
      if (!hasEffect(element, name, selectors, complete)) {
        report(line, `${attribute}  has no effect on <${element.tag}> here`);
        continue;
      }
      if (FREE_TEXT.includes(name) || !bundled.values.has(name)) continue;
      // The kit names each value that it styles. An author can style the attribute alone, for any value.
      const own = selectors.filter((selector) => !bundled.selectors.get(name).has(selector));
      if (!namesValue(element, name, selectors, complete) && !hasEffect(element, name, own, complete)) {
        report(line, `${attribute}  is not used on <${element.tag}> here`);
      }
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

const holds = (outer, inner) => outer === inner || Boolean(ancestorMatching(inner, (up) => up === outer));

// Places the root elements of a fragment in a page, as a swap does, and returns the elements of the
// result in document order. A root with the id of a page element takes the place of that element
// (outerHTML, a morph, an out-of-band swap). All other roots replace the content of the target
// (innerHTML), and an id in the old content then goes with them. Returns nothing without the target.
function place(page, fragment, target) {
  const byId = new Map();
  for (const element of page) {
    const id = fixedAttr(element, 'id')?.value;
    if (id && !element.scope && !byId.has(id)) byId.set(id, element);
  }
  const goal = byId.get(target);
  if (!goal) return;
  const roots = fragment.filter((element) => !element.parent.tag);
  const oldOf = (root) => byId.get(fixedAttr(root, 'id')?.value);
  const content = roots.filter((root) => !oldOf(root) || holds(goal, oldOf(root)));
  // Only replacements by id leave the content of the target.
  const swaps = !roots.length || content.some((root) => !oldOf(root));
  const replaced = new Set(roots.map(oldOf));
  const places = new Map();
  // If an ancestor is also replaced, the new element goes next to the replacement of that ancestor.
  const put = (old, ...news) => {
    for (let up = old.parent; up; up = up.parent) if (replaced.has(up)) old = up;
    places.set(old, [...places.get(old) ?? [], ...news]);
  };
  for (const root of roots) if (!swaps || !content.includes(root)) put(oldOf(root), root);
  if (swaps) {
    if ([...replaced].some((old) => old && holds(old, goal))) put(goal, ...content);
    else goal.children = content;
  }
  const elements = [];
  const add = (element, parent) => {
    element.parent = parent;
    element.scope = childScope(parent);
    elements.push(element);
    element.children = element.children.flatMap((child) => places.get(child) ?? child);
    for (const child of element.children) add(child, element);
  };
  const top = {};
  for (const element of page.filter((one) => !one.parent.tag).flatMap((one) => places.get(one) ?? one)) add(element, top);
  return elements;
}

// Reads a fragment in the element of a page that receives it, or returns the reason for a usage
// error. The lines of the fragment count on from end, the last line of the page.
function parseInPlace(fragment, page, target) {
  const end = page.text.split(/\r\n|[\r\n]/).length;
  const base = parse(page.text, page.extension, page.rendered);
  const added = parse(fragment.text, fragment.extension, fragment.rendered, end + 1);
  if (added.elements.some((element) => element.tag === 'html')) {
    return { error: `${fragment.name} has an html element, so it is a complete page, not a fragment` };
  }
  const elements = place(base.elements, added.elements, target);
  if (!elements) return { error: `${page.name} has no element with id "${target}"` };
  return { elements, staticHtml: base.staticHtml && added.staticHtml, end };
}

// A change to the other element that a message names does not make it a new problem.
function newProblems(before, after) {
  const key = ({ line, message }) => `${line} ${message.replace(/ (the \.\w+ on )?line \d+( of the \w+)?/, '')}`;
  const old = before.map(key);
  return after.filter((problem) => {
    const at = old.indexOf(key(problem));
    if (at >= 0) old.splice(at, 1);
    return at < 0;
  });
}

function problemsInPlace(fragment, page, target, kit, kitNames) {
  const joined = parseInPlace(fragment, page, target);
  if (joined.error) return joined;
  const { end } = joined;
  const before = problemsIn(parse(page.text, page.extension, page.rendered), kit, kitNames);
  const problems = newProblems(before, problemsIn(joined, kit, kitNames, end))
    .map((problem) => problem.line > end ? { ...problem, line: problem.line - end } : { ...problem, page: true });
  return { problems };
}

// The kit attributes that one element accepts, each with its values: those that cause no problem on it.
function optionsOf(element, tree, kit, kitNames) {
  const { attrs } = element;
  const options = [];
  for (const name of [...kitNames].sort()) {
    const others = attrs.filter((attr) => attr.name !== name);
    const problemsWith = (...added) => {
      element.attrs = [...others, ...added];
      return problemsIn(tree, kit, kitNames);
    };
    const before = problemsWith();
    const accepts = (value) => !newProblems(before, problemsWith({ name, value, line: element.line })).length;
    if (BOOLEAN.includes(name)) {
      if (accepts(null)) options.push(name);
    } else if (FREE_TEXT.includes(name)) {
      if (accepts('text')) options.push(`${name}="text"`);
    } else if (name === 'data-bars') {
      if (accepts('1')) options.push(`${name}="number"`);
    } else {
      const values = [...kit.values.get(name).keys(), ...PERMITTED_LISTS[name] ?? []].filter(accepts);
      if (values.length) options.push(`${name}="${values.join('|')}"`);
    }
  }
  element.attrs = attrs;
  return options;
}

// A file that the command names is checked whatever its extension. A folder
// walk checks the markup extensions only.
function* files(path, named, unresolved) {
  const info = named ? statSync(path) : lstatSync(path);
  if (info.isSymbolicLink()) {
    if (!existsSync(path)) return unresolved(path);
    if (statSync(path).isDirectory()) return;
  }
  if (info.isDirectory()) {
    // Sorted, so the output order is the same on every file system.
    for (const entry of readdirSync(path).sort()) {
      if (!SKIP_DIRS.has(entry) && !entry.startsWith('.')) yield* files(join(path, entry), false, unresolved);
    }
  } else if (named || MARKUP.has(extname(path).toLowerCase())) yield path;
}

const KIT_SHEET = join(dirname(fileURLToPath(import.meta.url)), '../dist/alloy.css');
// The bundled sheet already defines .material-icons.
const DEFAULT_ALLOWED = [
  'material-icons-outlined', 'material-icons-round', 'material-icons-sharp', 'material-icons-two-tone',
  'material-symbols-outlined', 'material-symbols-rounded', 'material-symbols-sharp',
];
// The bundled sheet is shared for the lifetime of the process. Each invocation
// gets its own page extensions, with kit attribute names captured before extra CSS.
let bundled;
function prepareVocabulary(extraCss, extraAllowed) {
  bundled ??= readCss(readFileSync(KIT_SHEET, 'utf8'), newVocabulary());
  const kit = structuredClone(bundled);
  for (const name of [...DEFAULT_ALLOWED, ...extraAllowed]) kit.classes.set(name, new Set(['*']));
  const kitNames = [...kit.types.keys()];
  for (const css of extraCss) readCss(css, kit);
  return { kit, kitNames };
}

/**
 * Checks rendered HTML against the kit vocabulary and markup rules without
 * reading files beyond the cached kit stylesheet. Uses the checker's static
 * HTML parser and documented named character reference subset.
 *
 * With page and target, html is a fragment in the element of the page with that
 * id. A problem of the page then has page: true.
 *
 * @param {string} html
 * @param {{ css?: string[], allow?: string[], page?: string, target?: string }} [options]
 * @returns {{ line: number, message: string, page?: true }[]}
 */
export function checkHtml(html, { css = [], allow = [], page, target } = {}) {
  if ((page === undefined) !== (target === undefined)) throw new Error('checkHtml needs both page and target');
  const { kit, kitNames } = prepareVocabulary(css, allow);
  if (page === undefined) return problemsIn(parse(html, '', true), kit, kitNames);
  const rendered = (name, text) => ({ name, text, extension: '', rendered: true });
  const result = problemsInPlace(rendered('the fragment', html), rendered('the page', page), target, kit, kitNames);
  if (result.error) throw new Error(result.error);
  return result.problems;
}

const USAGE = 'usage: semantik check [paths... | - | --options file:line] [--in page.html#id] [--css your.css ...] [--allow name,name]';

// The options of a command line, or the reason for a usage error.
function readArguments(args) {
  const options = { paths: [], sheets: [], allowed: [] };
  const flags = args.values();
  const next = () => flags.next().value ?? '';
  for (const flag of flags) {
    if (flag === '--css' || flag === '--allow') {
      const value = next();
      if (!value || value.startsWith('--') || value === '-h') return { error: flag === '--css' ? '--css needs a file' : '--allow needs a list of class names' };
      if (flag === '--css') options.sheets.push(value);
      else options.allowed.push(...value.split(',').map((name) => name.trim()));
    } else if (flag === '--in') {
      if (options.receiver) return { error: '--in may only be given once' };
      const [, file, target] = /^(.+)#([^#]+)$/s.exec(next()) ?? [];
      if (!file) return { error: '--in needs page.html#id' };
      options.receiver = { file, target };
    } else if (flag === '--options') {
      if (options.asked) return { error: '--options may only be given once' };
      const [, file, line] = /^(.+):([1-9]\d*)$/.exec(next()) ?? [];
      if (!file) return { error: '--options needs file:line' };
      options.asked = { file, line: Number(line) };
    } else if (flag === '--help' || flag === '-h') return { help: true };
    else options.paths.push(flag);
  }
  const { paths, asked } = options;
  if (asked && paths.length) return { error: 'cannot combine --options with paths' };
  if (!paths.length) paths.push(asked?.file ?? '.');
  if (paths.indexOf('-') !== paths.lastIndexOf('-')) return { error: '- may only be given once' };
  if (paths.includes('-') && paths.length > 1) return { error: 'cannot combine - with file paths' };
  return options;
}

// The reason why the command cannot read a file that it names.
function unreadable({ paths, sheets, receiver, asked }) {
  const styles = [KIT_SHEET, ...sheets];
  const files = paths.filter((path) => path !== '-');
  const pages = [...receiver ? [receiver.file] : [], ...asked ? files : []];
  const isFolder = (path) => statSync(path).isDirectory();
  const missing = [...styles, ...pages, ...files].find((path) => !existsSync(path));
  if (missing) return `${missing} does not exist`;
  const sheet = styles.find(isFolder);
  if (sheet) return `${sheet} is a folder, not a stylesheet`;
  const page = pages.find(isFolder);
  if (page) return `${page} is a folder, not a page`;
}

const readInput = (path) => ({ name: path, label: path, text: readFileSync(path, 'utf8'), extension: extname(path).toLowerCase() });

export function check(args, print = console.log, error = console.error, readStdin = () => readFileSync(0, 'utf8')) {
  // A usage error goes to stderr with exit code 2, so a problem (exit code 1) stays distinct.
  const fail = (reason) => {
    error(`semantik check: ${reason}\n${USAGE}`);
    return 2;
  };
  const options = readArguments(args);
  if (options.help) {
    print(USAGE);
    return 0;
  }
  const wrong = options.error ?? unreadable(options);
  if (wrong) return fail(wrong);
  const { paths, sheets, allowed, receiver, asked } = options;
  const { kit, kitNames } = prepareVocabulary(sheets.map((sheet) => readFileSync(sheet, 'utf8')), allowed);
  const page = receiver && readInput(receiver.file);

  let incomplete = false;
  const unresolved = (path) => {
    incomplete = true;
    error(`semantik check: cannot resolve ${path}`);
  };
  function* inputsOf(paths) {
    for (const path of paths) for (const file of files(path, true, unresolved)) yield readInput(file);
  }
  let inputs = inputsOf(paths);
  if (paths[0] === '-') {
    let text;
    try {
      text = readStdin();
    } catch (err) {
      return fail(`cannot read stdin: ${err.message}`);
    }
    if (!text.trim()) {
      error('semantik check: stdin is empty.');
      return 2;
    }
    inputs = [{ name: 'stdin', label: '-', text, extension: '', rendered: true }];
  }

  if (asked) {
    const [input] = inputs;
    const tree = page
      ? parseInPlace(input, page, receiver.target)
      : { ...parse(input.text, input.extension, input.rendered), end: 0 };
    if (tree.error) return fail(tree.error);
    const elements = tree.elements.filter((element) => element.line === tree.end + asked.line);
    if (!elements.length) return fail(`no element of ${input.name} starts on line ${asked.line}`);
    for (const element of elements) {
      print(`${asked.file}:${asked.line}  <${element.tag}>`);
      for (const option of optionsOf(element, tree, kit, kitNames)) print(`  ${option}`);
    }
    return 0;
  }

  let problems = 0;
  let scanned = false;
  for (const input of inputs) {
    scanned = true;
    const result = page
      ? problemsInPlace(input, page, receiver.target, kit, kitNames)
      : { problems: problemsIn(parse(input.text, input.extension, input.rendered), kit, kitNames) };
    if (result.error) return fail(result.error);
    for (const { line, message, page: ofPage } of result.problems) print(`${ofPage ? page.name : input.label}:${line}  ${message}`);
    problems += result.problems.length;
  }
  if (!incomplete && !scanned) {
    error('semantik check: no markup files found. Name a file or a folder with markup.');
    return 2;
  }
  if (problems) print(`\n${problems} problem${problems === 1 ? '' : 's'}.`);
  else if (!incomplete) print('No problems found.');
  return incomplete ? 2 : problems ? 1 : 0;
}

const [, script, ...args] = process.argv;
if (script === fileURLToPath(import.meta.url)) process.exitCode = check(args);
