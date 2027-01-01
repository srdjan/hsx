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
import {
  checkHtml as checkWithKit, loadKit, optionsOf, parse, parseInPlace, prepareVocabulary, problemsIn, problemsInPlace,
} from './rules.mjs';

const MARKUP = new Set(['.html', '.htm', '.erb', '.php', '.twig', '.jinja', '.j2', '.njk', '.hbs', '.liquid', '.vue', '.svelte', '.jsx', '.tsx', '.astro', '.heex', '.templ']);
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build']);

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
// Read once for each process, when the first check needs it.
let loaded = false;
function useKitSheet() {
  if (!loaded) loadKit(readFileSync(KIT_SHEET, 'utf8'));
  loaded = true;
}

/** @type {typeof checkWithKit} */
export const checkHtml = (html, options) => {
  useKitSheet();
  return checkWithKit(html, options);
};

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
  useKitSheet();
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
