# A First Book of HSX

This book is for a person who has never used HSX. You build one small web
application, and each chapter adds one thing to it. At the end, several people
can use the application at the same time, and an AI model can use it too.

You need some TypeScript and some HTML. You do not need to know HTMX or React.
The application in this book ran with HSX 5.0.1 and Deno 2.9.10.

The [user guide](USER_GUIDE.md) is the reference for all options. This book
shows only what a first application needs, and it links to the guide.

## Contents

1. [How HSX works](#1-how-hsx-works)
2. [Show a page](#2-show-a-page)
3. [Show data](#3-show-data)
4. [Change data with a form](#4-change-data-with-a-form)
5. [Work without JavaScript](#5-work-without-javascript)
6. [Update two places with one answer](#6-update-two-places-with-one-answer)
7. [Check what people send](#7-check-what-people-send)
8. [Remove a dish](#8-remove-a-dish)
9. [Add a style](#9-add-a-style)
10. [Keep each window current](#10-keep-each-window-current)
11. [Test the application](#11-test-the-application)
12. [Let an AI model use the application](#12-let-an-ai-model-use-the-application)
13. [Before other people use it](#13-before-other-people-use-it)

At the end, there is [help with errors](#help-with-errors), a
[list of terms](#terms), and [the complete code](#the-complete-code).

## 1. How HSX works

An HSX application is a server that sends HTML. You write the HTML as JSX, which
is HTML syntax inside TypeScript. HSX changes the JSX to text on the server. The
browser never gets your JSX or your TypeScript.

A normal web page loads again completely after each form. HSX prevents this with
[HTMX](https://htmx.org), a small script in the browser. HTMX sends the form,
gets a piece of HTML, and puts this piece into the page. You do not write
browser code for it.

Each action of a person has these four steps:

```text
1. A person sends a form.       Browser  ->  POST /dishes
2. Your handler changes data.   Server
3. Your render function         Server   ->  <section id="dishes">...
   makes a piece of HTML.
4. HTMX replaces the old        Browser
   piece of the page.
```

Thus all data is on the server, and you write no code that copies it to the
browser. The cost is that each action needs a request, so HSX is not for an
application that must work offline.

The application in this book is a list for a potluck, a dinner where each guest
brings one dish. A guest adds a dish, and all other guests see it.

## 2. Show a page

Install [Deno](https://docs.deno.com/runtime/getting_started/installation/).
Then make a project:

```bash
mkdir potluck
cd potluck
deno add jsr:@srdjan/hsx@5
```

`deno add` writes the file `deno.json`. Add `compilerOptions` and `tasks` to it,
and keep the version that `deno add` wrote:

```json
{
  "imports": {
    "@srdjan/hsx": "jsr:@srdjan/hsx@^5.0.1"
  },
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@srdjan/hsx"
  },
  "tasks": {
    "dev": "deno run --watch --preload=jsr:@srdjan/hsx@5/dev --allow-net app.tsx"
  }
}
```

The compiler options tell TypeScript that HSX supplies the JSX. Without them,
HSX attributes are type errors.

Save this file as `app.tsx`:

```tsx
import { hsxPage } from "@srdjan/hsx";

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Potluck</title>
    </head>
    <body>
      <main>
        <h1>Potluck</h1>
        <p>Each guest brings one dish.</p>
      </main>
    </body>
  </html>
));

Deno.serve(() => Page.render());
```

Start the server, and open `http://localhost:8000`:

```bash
deno task dev
```

Keep this command active while you read the book. When you save a file, the
server starts again and the open page changes.

`hsxPage()` makes a page from a function that returns a complete HTML document.
`Page.render()` returns a standard `Response`, the object that `Deno.serve`
expects as an answer.

`hsxPage()` also checks the document. For example, `<main>` as the root gives
the error `hsxPage must return a root <html> element`.

**Try it.** Open the page source in the browser. You see plain HTML, and no
script except the ones that `deno task dev` adds. HSX also adds a `<meta>`
element with the name `htmx-config`. Chapter 7 explains it.

## 3. Show data

Put the data in its own file, because the web code changes more often than the
data code. Save this file as `dishes.ts`:

```ts
export type Dish = {
  readonly id: number;
  readonly name: string;
  readonly cook: string;
};

let dishes: readonly Dish[] = [
  { id: 1, name: "Lentil soup", cook: "Ana" },
  { id: 2, name: "Bread", cook: "Ben" },
];

let lastId = 2;

export const allDishes = (): readonly Dish[] => dishes;

export const addDish = (name: string, cook: string): void => {
  lastId += 1;
  dishes = [...dishes, { id: lastId, name, cook }];
};
```

The data is in the memory of the server, which is sufficient for a first
application. Each start of the server also starts the list again. During
`deno task dev`, this occurs each time you save a file.

In `app.tsx`, replace the import and `Page`, and add `DishList` between them:

```tsx
import { hsxPage } from "@srdjan/hsx";
import { allDishes, type Dish } from "./dishes.ts";

const DishList = ({ dishes }: { readonly dishes: readonly Dish[] }) => (
  <section id="dishes">
    <h2>Dishes: {dishes.length}</h2>
    <ul>
      {dishes.map((dish) => <li key={dish.id}>{dish.name} by {dish.cook}</li>)}
    </ul>
  </section>
);

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Potluck</title>
    </head>
    <body>
      <main>
        <h1>Potluck</h1>
        <p>Each guest brings one dish.</p>
        <DishList dishes={allDishes()} />
      </main>
    </body>
  </html>
));
```

`DishList` is a view: a function that gets data and returns JSX. `<DishList />`
calls the function. Values go into the HTML between braces, and `map()` makes
one `<li>` for each dish. HSX does not use the `key`, but `deno lint` asks for
it.

The list is in a `<section>` with an `id`. The next chapter uses this `id` to
replace the list.

**Try it.** Change `Bread` to `<b>Bread</b>` in `dishes.ts`. The page shows the
tags as text and not as bold letters. HSX escapes each value, so a guest cannot
put HTML or a script into your page. Change the name back.

## 4. Change data with a form

A form needs three parts on the server: an address, code that runs, and HTML for
the answer. `hsxComponent()` keeps these three parts in one place.

In `app.tsx`, replace the imports with these:

```tsx
import {
  hsxComponent,
  hsxPage,
  id,
  idName,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import { addDish, allDishes, type Dish } from "./dishes.ts";
```

Replace `DishList`, and add the other declarations around it in this order:

```tsx
const dishList = id("dishes");

const DishList = ({ dishes }: { readonly dishes: readonly Dish[] }) => (
  <section id={idName(dishList)}>
    <h2>Dishes: {dishes.length}</h2>
    <ul>
      {dishes.map((dish) => <li key={dish.id}>{dish.name} by {dish.cook}</li>)}
    </ul>
  </section>
);

const AddDish = hsxComponent("/dishes", {
  methods: ["POST"],
  async handler(req) {
    const form = await req.formData();
    addDish(String(form.get("name")), String(form.get("cook")));
    return { dishes: allDishes() };
  },
  render: DishList,
});

const DishForm = () => (
  <form post={AddDish.bind()} target={dishList} swap="outerHTML">
    <label for="name">Dish</label>
    <input id="name" name="name" required />
    <label for="cook">Your name</label>
    <input id="cook" name="cook" required />
    <button type="submit">Add the dish</button>
  </form>
);
```

In `Page`, put `<DishForm />` above the list:

```tsx
const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Potluck</title>
    </head>
    <body>
      <main>
        <h1>Potluck</h1>
        <p>Each guest brings one dish.</p>
        <DishForm />
        <DishList dishes={allDishes()} />
      </main>
    </body>
  </html>
));
```

Replace the last line of the file with a handler for all requests:

```tsx
const handler = (req: Request): Response | Promise<Response> => {
  if (new URL(req.url).pathname === "/") return Page.render();
  return serveAssets(req) ??
    serveComponents([AddDish], req) ??
    new Response("Not found", { status: 404 });
};

Deno.serve(handler);
```

Add a dish, for example "Cake" from "Cleo". The list gets a new line, and the
browser does not load the page again. In the developer tools of the browser, the
Network panel shows one request to `/dishes`. Its answer is only this HTML,
without a page around it:

```html
<section id="dishes">
  <h2>Dishes: 3</h2>
  <ul>
    <li>Lentil soup by Ana</li>
    <li>Bread by Ben</li>
    <li>Cake by Cleo</li>
  </ul>
</section>
```

**The component.** `AddDish` answers a `POST` request to `/dishes`. HSX calls
`handler`, and gives its result to `render`. TypeScript compares the two: if
`handler` returns no `dishes`, the file has a type error.

**The form.** `AddDish.bind()` returns the address of the component, so you
never write `/dishes` a second time. The other two attributes tell HTMX where
the answer goes:

| Attribute | Meaning                                                          |
| --------- | ---------------------------------------------------------------- |
| `post`    | Send the form to this address                                    |
| `target`  | The element that changes                                         |
| `swap`    | How it changes. `outerHTML` replaces the element with the answer |

**The ID.** `id("dishes")` makes a typed reference with the value `#dishes`, and
`idName()` returns the name without `#`. The element and the `target` use the
same constant, so they cannot differ.

**The server.** `serveAssets()` answers the address of the HTMX script, which is
part of the package. `serveComponents()` finds the component for the path and
the method. Each function returns `null` for a request that it does not know,
and `??` then tries the next one.

HSX adds the script tag of HTMX by itself, because the page has an attribute
that needs it. The browser asks for `/favicon.ico` too, and the 404 for it is
not a problem.

The form still shows the old text after you add a dish. Chapter 6 repairs this.

**Try it.** Write `tagret={dishList}` in place of `target={dishList}`, and run
`deno check app.tsx`. The command says `Did you mean 'target'?`. `deno task dev`
does not check types, so use this command or an editor with the Deno extension.

## 5. Work without JavaScript

A script does not always run: the network can be slow, or a person can click
before the script arrives. Turn off JavaScript in the developer tools, load the
page again, and add a dish.

The dish arrives, but the browser shows only the list, without the page around
it. The form works because HSX also wrote the normal HTML attributes:

```html
<form
  hx-post="/dishes"
  hx-target="#dishes"
  hx-swap="outerHTML"
  action="/dishes"
  method="post"
>
```

HTMX uses the first three. A browser without scripts uses `action` and `method`,
and shows the answer as a new page. Such a request needs a different answer.

Add `route` to the import from `@srdjan/hsx`, and add `home` above `dishList`:

```tsx
import {
  hsxComponent,
  hsxPage,
  id,
  idName,
  route,
  serveComponents,
} from "@srdjan/hsx";

const home = route("/");
```

Add one line to `AddDish`, and use `home` in the handler:

```tsx
const AddDish = hsxComponent("/dishes", {
  methods: ["POST"],
  async handler(req) {
    const form = await req.formData();
    addDish(String(form.get("name")), String(form.get("cook")));
    return { dishes: allDishes() };
  },
  render: DishList,
  native: () => home.bind(),
});

const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render();
  return serveAssets(req) ??
    serveComponents([AddDish], req) ??
    new Response("Not found", { status: 404 });
};
```

`route()` makes a typed address without a handler. `home.bind()` returns the
address, and `home.match()` compares a path with it.

`native` is the answer for a form that the browser sends itself. A route means a
redirect: the browser goes to the home page, which shows the new list. HTMX
still gets `render`. In both cases, `handler` runs once, and you write it once.

**Try it.** Add a dish without JavaScript again. The complete page comes back,
with the new dish. Then turn JavaScript on.

## 6. Update two places with one answer

After a guest adds a dish, two places must change: the list gets a line, and the
form becomes empty. One answer can do both.

Replace these three declarations:

```tsx
const DishList = (
  { dishes, swapOob }: {
    readonly dishes: readonly Dish[];
    readonly swapOob?: "outerMorph";
  },
) => (
  <section id={idName(dishList)} swapOob={swapOob}>
    <h2>Dishes: {dishes.length}</h2>
    <ul>
      {dishes.map((dish) => <li key={dish.id}>{dish.name} by {dish.cook}</li>)}
    </ul>
  </section>
);

const AddDish = hsxComponent("/dishes", {
  methods: ["POST"],
  async handler(req) {
    const form = await req.formData();
    addDish(String(form.get("name")), String(form.get("cook")));
    return { dishes: allDishes() };
  },
  render: ({ dishes }) => (
    <>
      <DishForm />
      <DishList dishes={dishes} swapOob="outerMorph" />
    </>
  ),
  native: () => home.bind(),
});

const DishForm = () => (
  <form post={AddDish.bind()} target="this" swap="outerHTML">
    <label for="name">Dish</label>
    <input id="name" name="name" required />
    <label for="cook">Your name</label>
    <input id="cook" name="cook" required />
    <button id="add" type="submit">Add the dish</button>
  </form>
);
```

The form now has `target="this"`, so the answer replaces the form itself. The
answer contains a new, empty form and also the list.

`swapOob` marks the list as an "out-of-band" part of the answer. HTMX takes this
part out, finds the element with the same `id` in the page, and updates it
there. The value `outerMorph` changes the present elements and does not replace
them.

`swapOob` is a prop here, because the list in the page must not have it. An
attribute with the value `undefined` does not go into the HTML.

The button got an `id`. After a swap, HTMX gives the focus to the element with
the same `id`. Thus a person with a keyboard does not lose the place.

## 7. Check what people send

A guest can send an empty name, or a dish that another guest already brings. The
attribute `required` stops an empty field in the browser. It does not stop a
field with only spaces, and it does not know the list. Only the server can check
these.

Add this function at the end of `dishes.ts`:

```ts
export const isTaken = (name: string): boolean =>
  dishes.some((dish) => dish.name.toLowerCase() === name.toLowerCase());
```

In `app.tsx`, replace the imports from `@srdjan/hsx` and `./dishes.ts`:

```tsx
import {
  type FieldFeedback,
  formFields,
  hsxComponent,
  hsxPage,
  id,
  idName,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { addDish, allDishes, type Dish, isTaken } from "./dishes.ts";
```

Declare the fields of the form below `dishList`:

```tsx
const dishFields = formFields({
  name: { required: true },
  cook: { required: true },
});

type Review = ReturnType<typeof dishFields.review>;
```

Add `TextField` above `DishForm`, and replace the form:

```tsx
const TextField = (
  { label, name, feedback }: {
    readonly label: string;
    readonly name: "name" | "cook";
    readonly feedback?: FieldFeedback;
  },
) => {
  const error = id(`${name}-error`);
  const issue = feedback?.issue;
  return (
    <div>
      <label for={name}>{label}</label>
      <input
        id={name}
        value={feedback?.value}
        {...dishFields.attrs[name]}
        {...feedback?.attrs(error)}
      />
      {issue && (
        <p id={idName(error)}>
          {issue.tag === "invalid" ? issue.message : "Fill in this field."}
        </p>
      )}
    </div>
  );
};

const DishForm = ({ review }: { readonly review?: Review }) => {
  const fields = review?.ok === false ? review.error.fields : undefined;
  return (
    <form
      post={AddDish.bind()}
      target="this"
      swap="outerHTML"
      statusSwap={{ "422": "swap:outerHTML" }}
    >
      <TextField label="Dish" name="name" feedback={fields?.name} />
      <TextField label="Your name" name="cook" feedback={fields?.cook} />
      <button id="add" type="submit">Add the dish</button>
      {review?.ok && <p role="status">{review.value.name} is on the list.</p>}
    </form>
  );
};
```

Replace `AddDish`:

```tsx
const AddDish = hsxComponent("/dishes", {
  methods: ["POST"],
  async handler(req) {
    const review = dishFields.review(await req.formData(), {
      keep: ["name", "cook"],
      check: {
        name: (name) => {
          if (!name.trim()) return "Enter the name of the dish.";
          if (isTaken(name.trim())) return "Another guest brings this dish.";
        },
        cook: (cook) => cook.trim() ? undefined : "Enter your name.",
      },
    });
    if (review.ok) addDish(review.value.name.trim(), review.value.cook.trim());
    return review;
  },
  status: (review) => review.ok ? 200 : 422,
  render: (review) => (
    <>
      <DishForm review={review} />
      {review.ok && <DishList dishes={allDishes()} swapOob="outerMorph" />}
    </>
  ),
  native: (review) =>
    review.ok ? home.bind() : Page.render({ review }, { status: 422 }),
});
```

The page can now show a form with errors, so `Page` gets a prop, and the handler
gives it an empty object:

```tsx
const Page = hsxPage(({ review }: { readonly review?: Review }) => (
  <html lang="en">
    <head>
      <title>Potluck</title>
    </head>
    <body>
      <main>
        <h1>Potluck</h1>
        <p>Each guest brings one dish.</p>
        <DishForm review={review} />
        <DishList dishes={allDishes()} />
      </main>
    </body>
  </html>
));

const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render({});
  return serveAssets(req) ??
    serveComponents([AddDish], req) ??
    new Response("Not found", { status: 404 });
};
```

Add "Bread" again. The form comes back with the message
`Another guest brings this dish.`

The text is still there, and the focus is in the field with the error.

**The fields.** `formFields()` declares each field once. `dishFields.attrs.name`
gives the attributes `name` and `required` for the control.

**The review.** `dishFields.review()` reads the form and checks all fields. A
`check` returns a message for an error, or `undefined` for a good value. `keep`
lists the fields whose text goes back into the form.

The result has two forms. When `review.ok` is `true`, `review.value` has the
values. When it is `false`, `review.error.fields` has the feedback for each
field. TypeScript lets you read `value` only after you check `ok`, so the
handler cannot save a form with errors.

**The feedback.** `feedback.attrs(error)` marks the field as invalid, links it
to the message for a screen reader, and moves the focus to the first error.

**The status.** An answer with errors has the status 422, which means that the
server understood the form but refuses it. A page from `hsxPage()` ignores each
answer from 400 to 599, so that an error text does not replace a part of the
page. The `<meta>` element from chapter 2 contains this rule. `statusSwap`
permits the exact status 422 for this form.

**Without JavaScript.** `native` now has two answers: the home page after a good
form, and the complete page with the errors after a bad one.

**Try it.** Delete the line with `statusSwap`, and add "Bread" again. A panel of
`deno task dev` says that the page ignored the answer, and it names the
attribute that is missing. Put the line back.

## 8. Remove a dish

Each dish gets its own button, so the address must contain the number of the
dish. Add this function to `dishes.ts`:

```ts
export const removeDish = (id: number): void => {
  dishes = dishes.filter((dish) => dish.id !== id);
};
```

In `app.tsx`, add `removeDish` to the import from `./dishes.ts`:

```tsx
import {
  addDish,
  allDishes,
  type Dish,
  isTaken,
  removeDish,
} from "./dishes.ts";
```

Replace `DishList`, and add `RemoveDish` below it:

```tsx
const DishList = (
  { dishes, swapOob, focus }: {
    readonly dishes: readonly Dish[];
    readonly swapOob?: "outerMorph";
    readonly focus?: boolean;
  },
) => (
  <section id={idName(dishList)} swapOob={swapOob}>
    <h2 tabIndex={focus ? -1 : undefined} autoFocus={focus}>
      Dishes: {dishes.length}
    </h2>
    <ul>
      {dishes.map((dish) => (
        <li key={dish.id}>
          {dish.name} by {dish.cook}
          <form
            post={RemoveDish.bind({ id: dish.id })}
            target={dishList}
            swap="outerHTML"
          >
            <button type="submit" aria-label={`Remove ${dish.name}`}>
              Remove
            </button>
          </form>
        </li>
      ))}
    </ul>
  </section>
);

const RemoveDish = hsxComponent("/dishes/:id/remove", {
  methods: ["POST"],
  handler(_req, { id }) {
    removeDish(Number(id));
    return { dishes: allDishes() };
  },
  render: ({ dishes }) => <DishList dishes={dishes} focus />,
  native: () => home.bind(),
});
```

Add the new component to the list in the handler:

```tsx
const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render({});
  return serveAssets(req) ??
    serveComponents([AddDish, RemoveDish], req) ??
    new Response("Not found", { status: 404 });
};
```

`:id` in the path is a parameter. HSX reads its name from the text of the path.
`RemoveDish.bind()` without an `id` is a type error, and `handler` gets the
value as `id` in its second argument. The value comes from the address, so it is
always a string, and `Number(id)` changes it to a number.

The component uses `POST` because an HTML form can send only `GET` and `POST`.
With `DELETE`, the button does nothing without JavaScript. A `GET` request must
never change data, because browsers and search engines open links by themselves.

If two guests remove the same dish, the second request finds nothing to remove.
The answer is the current list, which is correct for both guests.

**The focus.** The button that had the focus is gone after the swap. The prop
`focus` puts `autoFocus` on the heading of the new list, so a person with a
keyboard continues there. A heading can get the focus only with `tabIndex`.

**Try it.** Delete the word `focus` in the `render` function of `RemoveDish`.
Move to a "Remove" button with the Tab key, and press Enter. The panel of
`deno task dev` says that no element has the focus now. Put the word back.

## 9. Add a style

HSX does not need a special stylesheet, so you can write your own CSS. This
chapter uses the optional package `@srdjan/hsx-styles`, which gives a style to
normal HTML elements:

```bash
deno add jsr:@srdjan/hsx-styles
```

Replace the `@srdjan/hsx/assets` import with `createAssetHandler`, and add the
stylesheet import to `app.tsx`:

```tsx
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
```

The page loads the stylesheet, and the handler serves it. `Page` also gets some
elements for the layout:

```tsx
const Page = hsxPage(({ review }: { readonly review?: Review }) => (
  <html lang="en">
    <head>
      <title>Potluck</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Potluck</h1>
          <p>Each guest brings one dish.</p>
          <DishForm review={review} />
          <DishList dishes={allDishes()} />
        </main>
      </div>
    </body>
  </html>
));

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render({});
  return serveAssets(req) ??
    serveComponents([AddDish, RemoveDish], req) ??
    new Response("Not found", { status: 404 });
};
```

The other views get a few classes and attributes. Replace them:

```tsx
const DishList = (
  { dishes, swapOob, focus }: {
    readonly dishes: readonly Dish[];
    readonly swapOob?: "outerMorph";
    readonly focus?: boolean;
  },
) => (
  <section id={idName(dishList)} class="card stack" swapOob={swapOob}>
    <h2 tabIndex={focus ? -1 : undefined} autoFocus={focus}>
      Dishes: {dishes.length}
    </h2>
    <ul role="list" class="stack">
      {dishes.map((dish) => (
        <li key={dish.id} class="cluster">
          <span>{dish.name} by {dish.cook}</span>
          <form
            post={RemoveDish.bind({ id: dish.id })}
            target={dishList}
            swap="outerHTML"
          >
            <button
              type="submit"
              variant="ghost"
              size="sm"
              aria-label={`Remove ${dish.name}`}
            >
              Remove
            </button>
          </form>
        </li>
      ))}
    </ul>
  </section>
);

const TextField = (
  { label, name, feedback }: {
    readonly label: string;
    readonly name: "name" | "cook";
    readonly feedback?: FieldFeedback;
  },
) => {
  const error = id(`${name}-error`);
  const issue = feedback?.issue;
  return (
    <div>
      <label for={name}>{label}</label>
      <input
        id={name}
        value={feedback?.value}
        {...dishFields.attrs[name]}
        {...feedback?.attrs(error)}
      />
      {issue && (
        <p id={idName(error)} tone="danger">
          {issue.tag === "invalid" ? issue.message : "Fill in this field."}
        </p>
      )}
    </div>
  );
};

const DishForm = ({ review }: { readonly review?: Review }) => {
  const fields = review?.ok === false ? review.error.fields : undefined;
  return (
    <form
      class="card stack"
      post={AddDish.bind()}
      target="this"
      swap="outerHTML"
      statusSwap={{ "422": "swap:outerHTML" }}
    >
      <TextField label="Dish" name="name" feedback={fields?.name} />
      <TextField label="Your name" name="cook" feedback={fields?.cook} />
      <button id="add" type="submit" variant="primary">Add the dish</button>
      {review?.ok && (
        <p role="status" tone="success">{review.value.name} is on the list.</p>
      )}
    </form>
  );
};
```

The page now has a layout, and it is dark on a device with a dark theme.

The kit has a small number of classes: `card` is a box, `stack` puts its
children below each other, and `cluster` puts them in a row. `variant`, `size`,
and `tone` are shortcuts of HSX for the attributes `data-variant`, `data-size`,
and `data-tone`. TypeScript knows their values, so `variant="primry"` is an
error.

To use your own color, put `<style>{":root { --brand: #0f766e; }"}</style>` into
`<head>`. See [Styles](USER_GUIDE.md#styles) for all names.

## 10. Keep each window current

Open the page in two windows, and add a dish in one. The other window keeps the
old list until you load it again. A region repairs this: it is a part of the
page that the server sends again after each change.

First, `dishes.ts` must tell the application about each change. Add the import
and `dishChanges`, and replace the two functions that write data:

```ts
import { changes } from "@srdjan/hsx/regions";

export const dishChanges = changes();

export const addDish = (name: string, cook: string): void => {
  lastId += 1;
  dishes = [...dishes, { id: lastId, name, cook }];
  dishChanges.notify();
};

export const removeDish = (id: number): void => {
  dishes = dishes.filter((dish) => dish.id !== id);
  dishChanges.notify();
};
```

In `app.tsx`, add an import for regions, and add `dishChanges` to the import
from `./dishes.ts`:

```tsx
import {
  ok,
  place,
  type Region,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";
import {
  addDish,
  allDishes,
  type Dish,
  dishChanges,
  isTaken,
  removeDish,
} from "./dishes.ts";
```

Add the region below `RemoveDish`:

```tsx
const liveDishes = route("/dishes/live");

const dishRegion: Region<readonly Dish[], never> = {
  target: dishList,
  href: liveDishes.bind(),
  source: watch(dishChanges.on(), () => Promise.resolve(ok(allDishes()))),
  view: (dishes) => <DishList dishes={dishes} />,
  failed: () => <p role="alert">The list is not available.</p>,
};
```

The region has five parts. `target` is its ID in the page, and `href` is the
address of its data. `source` waits for a change and then reads the complete
list. `view` shows the list, and `failed` shows a text when the read fails.

Now the answers of the two components become shorter, because each window gets
the list from the region. Replace these declarations:

```tsx
const DishList = ({ dishes }: { readonly dishes: readonly Dish[] }) => (
  <section class="card stack">
    <h2>Dishes: {dishes.length}</h2>
    <ul role="list" class="stack">
      {dishes.map((dish) => (
        <li key={dish.id} id={`dish-${dish.id}`} class="cluster">
          <span>{dish.name} by {dish.cook}</span>
          <form post={RemoveDish.bind({ id: dish.id })}>
            <button
              type="submit"
              variant="ghost"
              size="sm"
              aria-label={`Remove ${dish.name}`}
            >
              Remove
            </button>
          </form>
        </li>
      ))}
    </ul>
  </section>
);

const RemoveDish = hsxComponent("/dishes/:id/remove", {
  methods: ["POST"],
  status: 204,
  handler: (_req, { id }) => removeDish(Number(id)),
  render: () => null,
  native: () => home.bind(),
});

const AddDish = hsxComponent("/dishes", {
  methods: ["POST"],
  async handler(req) {
    const review = dishFields.review(await req.formData(), {
      keep: ["name", "cook"],
      check: {
        name: (name) => {
          if (!name.trim()) return "Enter the name of the dish.";
          if (isTaken(name.trim())) return "Another guest brings this dish.";
        },
        cook: (cook) => cook.trim() ? undefined : "Enter your name.",
      },
    });
    if (review.ok) addDish(review.value.name.trim(), review.value.cook.trim());
    return review;
  },
  status: (review) => review.ok ? 200 : 422,
  render: (review) => <DishForm review={review} />,
  native: (review) =>
    review.ok ? home.bind() : Page.render({ review }, { status: 422 }),
});
```

`DishList` does not need its `id`, `swapOob`, and `focus` now. Each dish got an
`id`, so that the browser can see which dish is new and which one is gone.

`RemoveDish` has nothing to show, so its answer is empty, with the status 204.
The answer cannot move the focus now. After the Tab key, Chrome continues from
the place of the removed button.

Put the region in the page, and serve its address:

```tsx
const Page = hsxPage(({ review }: { readonly review?: Review }) => (
  <html lang="en">
    <head>
      <title>Potluck</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Potluck</h1>
          <p>Each guest brings one dish.</p>
          <DishForm review={review} />
          {place(dishRegion, <DishList dishes={allDishes()} />, "morph")}
        </main>
      </div>
    </body>
  </html>
));

const components = [
  AddDish,
  RemoveDish,
  {
    ...liveDishes,
    methods: ["GET"] as const,
    handle: (req: Request) => serveRegion(req, dishRegion),
  },
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render({});
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};
```

`place()` puts the region in the page. Its second argument is the content until
the live data arrives, and a guest without JavaScript sees only this content.
The value `"morph"` keeps the live connection, and changes the present elements
in place.

Open two windows again, and put them next to each other. A dish that you add or
remove in one window changes both. Text that a guest types in the form stays,
because the form is not in the region.

HSX sends the changes as Server-Sent Events, a standard connection from the
server to the browser. If the connection breaks, the page connects again and
gets the current list.

**Try it.** Stop the server with Ctrl+C, wait some seconds, and start it again.
The open window recovers without a click. It shows the first two dishes, because
the data in the memory started again.

## 11. Test the application

`handler` gets a `Request` and returns a `Response`. A test can do the same, so
it needs no browser and no port. A test must import `handler` without a start of
the server. Export `handler`, and replace the last line, so that the server
starts only when the file is the main program:

```tsx
export const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render({});
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve(handler);
```

Save this file as `app.test.ts`:

```ts
import { assertEquals, assertStringIncludes } from "@std/assert";
import { handler } from "./app.tsx";

const address = "http://localhost:8000";

const add = (name: string, cook: string) =>
  handler(
    new Request(`${address}/dishes`, {
      method: "POST",
      body: new URLSearchParams({ name, cook }),
    }),
  );

Deno.test("a new dish is on the page", async () => {
  assertEquals((await add("Salad", "Cleo")).status, 200);
  const page = await handler(new Request(address));
  assertStringIncludes(await page.text(), "Salad by Cleo");
});

Deno.test("two guests cannot bring the same dish", async () => {
  const answer = await add("bread", "Cleo");
  assertEquals(answer.status, 422);
  assertStringIncludes(await answer.text(), "Another guest brings this dish.");
});
```

Run it:

```bash
deno add jsr:@std/assert
deno test
```

The tests send what a guest sends, and they read what a guest sees. They do not
know the names `AddDish` or `DishList`. Thus you can change the code inside, and
the tests stay correct while the application does the same work.

**Try it.** Return `false` from `isTaken`, and run the tests again. The second
test must fail. A test that you never saw fail can be a test that checks
nothing.

## 12. Let an AI model use the application

Some AI clients, such as Claude Code, can use tools on a server with the Model
Context Protocol (MCP). In HSX, a component can be such a tool. The tool runs
the same `handler` with the same checks, so you write no second interface.

```bash
deno add jsr:@srdjan/hsx-mcp jsr:@srdjan/hsx-agent
```

Add these imports to `app.tsx`:

```tsx
import { type AgentToolInvoker, toRequest } from "@srdjan/hsx-agent/registry";
import { createMcpHandler } from "@srdjan/hsx-mcp";
```

A component is a tool only when it has `describe` and `input`. Add descriptions
to the fields, add three lines to `AddDish`, and add a new component that shows
the list:

```tsx
const dishFields = formFields({
  name: { required: true, description: "The name of the dish." },
  cook: { required: true, description: "The guest who brings the dish." },
});

const AddDish = hsxComponent("/dishes", {
  methods: ["POST"],
  agentName: "add_dish",
  describe: "Add a dish that a guest brings to the potluck.",
  input: dishFields,
  async handler(req) {
    const review = dishFields.review(await req.formData(), {
      keep: ["name", "cook"],
      check: {
        name: (name) => {
          if (!name.trim()) return "Enter the name of the dish.";
          if (isTaken(name.trim())) return "Another guest brings this dish.";
        },
        cook: (cook) => cook.trim() ? undefined : "Enter your name.",
      },
    });
    if (review.ok) addDish(review.value.name.trim(), review.value.cook.trim());
    return review;
  },
  status: (review) => review.ok ? 200 : 422,
  render: (review) => <DishForm review={review} />,
  native: (review) =>
    review.ok ? home.bind() : Page.render({ review }, { status: 422 }),
});

const ListDishes = hsxComponent("/dishes", {
  agentName: "list_dishes",
  describe: "List the dishes of the potluck.",
  input: {
    schema: { type: "object", properties: {}, additionalProperties: false },
  },
  handler: () => ({ dishes: allDishes() }),
  render: DishList,
});
```

Then make the MCP server, and add it to the handler:

```tsx
const invokeTool: AgentToolInvoker = (
  { args, component, sourceRequest, signal },
) => component.handle(toRequest(component, args, sourceRequest, { signal }));

const mcp = createMcpHandler({
  components: [ListDishes, AddDish],
  invokeTool,
  serverName: "potluck",
});

const components = [
  AddDish,
  ListDishes,
  RemoveDish,
  {
    ...liveDishes,
    methods: ["GET"] as const,
    handle: (req: Request) => serveRegion(req, dishRegion),
  },
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render({});
  return mcp.handle(req) ??
    serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ hostname: "127.0.0.1" }, handler);
```

`invokeTool` runs for each call of a tool. This is the place to refuse a call,
for example from a person without an account. HSX compares the arguments with
`input` before it calls this function.

The server now accepts connections only from your own computer, because of
`hostname: "127.0.0.1"`. A tool changes real data, so do not remove this before
you read chapter 13.

Connect Claude Code while the server runs:

```bash
claude mcp add --transport http potluck http://localhost:8000/mcp
```

Then ask it: "Which dishes are on the potluck list? Add a salad from Cleo." Keep
the page open. The salad arrives there as the change of a guest does.

If you have no MCP client, send a call yourself:

```bash
curl http://localhost:8000/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"add_dish","arguments":{"name":"Bread","cook":"Cleo"}}}'
```

While "Bread" is on the list, the answer has the status 422 and the message
`Another guest brings this dish.`

The model thus learns the same rule as a guest.

## 13. Before other people use it

The application is complete for one computer. A public application needs more
work. These are the first five points:

**Store the data.** Replace the array in `dishes.ts` with a database, such as
[Deno KV](https://docs.deno.com/deploy/kv/). The functions then return promises,
and a view cannot wait for a promise. Read the data in the handler, and give it
to the view as a prop.

**Compress the answers.** Start the server with
`Deno.serve({ automaticCompression: true }, handler)`. If a page contains a
secret, first read [Security](USER_GUIDE.md#security).

**Set a policy.** Give `hsxPage()` a second argument,
`{ policy: pagePolicy() }`, and import `pagePolicy` from `@srdjan/hsx`. The
browser then runs only scripts from your server.

**Decide who can write.** HSX refuses a form that another website sends in the
name of your guest. It does not know who your guests are, so check the person in
each handler. The [rental shop](../examples/rental-shop/) shows a sign-in.

**Protect the tools.** Give `createMcpHandler()` the option `bearerToken` or
`authorize` before `/mcp` is public. See
[Authorization](USER_GUIDE.md#authorization).

To continue, choose a task, read its section, and run its example. The
[list of examples](../examples/README.md) shows how to start them.

| You want to                        | Section of the guide                                                                  | Example         |
| ---------------------------------- | ------------------------------------------------------------------------------------- | --------------- |
| Search while a person types        | [Attributes](USER_GUIDE.md#attributes)                                                | `active-search` |
| Show several pages with one layout | [Pages](USER_GUIDE.md#pages)                                                          | `boosted-pages` |
| Edit a row in place                | [Components](USER_GUIDE.md#components)                                                | `inline-edit`   |
| Add and remove rows in a form      | [Add and remove rows](USER_GUIDE.md#add-and-remove-rows)                              | `invoice-desk`  |
| Apply a payment only once          | [Apply a form one time](USER_GUIDE.md#apply-a-form-one-time-also-when-it-comes-again) | `payout-desk`   |
| Show an error as a page            | [Serve the components](USER_GUIDE.md#serve-the-components)                            | `newsroom`      |
| Show a page before its slow parts  | [Stream a page](USER_GUIDE.md#stream-a-page)                                          | `page-stream`   |
| Upload a file                      | [Upload a file](USER_GUIDE.md#upload-a-file-with-a-limit-progress-and-stop)           | `file-upload`   |
| Ask a person to approve a change   | [Ask a person to approve a change](USER_GUIDE.md#ask-a-person-to-approve-a-change)    | `price-desk`    |
| Put an AI chat in your application | [Agent-operable apps](USER_GUIDE.md#agent-operable-apps)                              | `todos-copilot` |

## Help with errors

| What you see                                          | What to do                                                                                |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `Manual hx-* props are disallowed`                    | Write `get`, not `hx-get`. The same applies to each HTMX attribute                        |
| `Semantic element <section> cannot have inline style` | Use a class. In a page, an inline `style` can set only custom properties, such as `--gap` |
| `Expected 1 arguments, but got 0` at `bind()`         | Give `bind()` each parameter of the path, for example `bind({ id: dish.id })`             |
| `This JSX tag requires 'React' to be in scope`        | Add the `compilerOptions` from chapter 2 to `deno.json`                                   |
| `Async components are not supported`                  | Read the data before you render, and give it to the view as a prop                        |
| A click does nothing                                  | Check in the Network panel that `/static/htmx.js` has the status 200                      |
| `405 Method Not Allowed`                              | The component exists, but `methods` does not contain the method of the request            |
| An error answer does not show                         | Add `statusSwap` with the exact status, as in chapter 7                                   |
| A change is gone after you save a file                | `deno task dev` starts the server again, and the data in the memory starts again too      |

See [Troubleshooting](USER_GUIDE.md#troubleshooting) for more.

## Terms

| Term      | Meaning                                                                            |
| --------- | ---------------------------------------------------------------------------------- |
| Page      | A complete HTML document from `hsxPage()`                                          |
| View      | A function that gets data and returns JSX, such as `DishList`                      |
| Component | An address, a handler, and a render function together, from `hsxComponent()`       |
| Handler   | The function that gets a request. It reads or changes the data                     |
| Answer    | The response of the server to one request                                          |
| Route     | A typed address. `bind()` makes the address, and `match()` compares a path with it |
| Target    | The element that an answer changes                                                 |
| Swap      | The way in which an answer changes the target                                      |
| Region    | A part of the page that the server keeps current in each open window               |
| Tool      | A component that an AI model can call                                              |

## The complete code

These are the two files after chapter 12. The example
[potluck](../examples/potluck/server.tsx) has the same application in one file.

`dishes.ts`:

```ts
import { changes } from "@srdjan/hsx/regions";

export type Dish = {
  readonly id: number;
  readonly name: string;
  readonly cook: string;
};

let dishes: readonly Dish[] = [
  { id: 1, name: "Lentil soup", cook: "Ana" },
  { id: 2, name: "Bread", cook: "Ben" },
];
let lastId = 2;

export const dishChanges = changes();

export const allDishes = (): readonly Dish[] => dishes;

export const addDish = (name: string, cook: string): void => {
  lastId += 1;
  dishes = [...dishes, { id: lastId, name, cook }];
  dishChanges.notify();
};

export const isTaken = (name: string): boolean =>
  dishes.some((dish) => dish.name.toLowerCase() === name.toLowerCase());

export const removeDish = (id: number): void => {
  dishes = dishes.filter((dish) => dish.id !== id);
  dishChanges.notify();
};
```

`app.tsx`:

```tsx
import {
  type FieldFeedback,
  formFields,
  hsxComponent,
  hsxPage,
  id,
  idName,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { type AgentToolInvoker, toRequest } from "@srdjan/hsx-agent/registry";
import { createMcpHandler } from "@srdjan/hsx-mcp";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import {
  ok,
  place,
  type Region,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";
import {
  addDish,
  allDishes,
  type Dish,
  dishChanges,
  isTaken,
  removeDish,
} from "./dishes.ts";

const home = route("/");
const dishList = id("dishes");

const dishFields = formFields({
  name: { required: true, description: "The name of the dish." },
  cook: { required: true, description: "The guest who brings the dish." },
});

type Review = ReturnType<typeof dishFields.review>;

const DishList = ({ dishes }: { readonly dishes: readonly Dish[] }) => (
  <section class="card stack">
    <h2>Dishes: {dishes.length}</h2>
    <ul role="list" class="stack">
      {dishes.map((dish) => (
        <li key={dish.id} id={`dish-${dish.id}`} class="cluster">
          <span>{dish.name} by {dish.cook}</span>
          <form post={RemoveDish.bind({ id: dish.id })}>
            <button
              type="submit"
              variant="ghost"
              size="sm"
              aria-label={`Remove ${dish.name}`}
            >
              Remove
            </button>
          </form>
        </li>
      ))}
    </ul>
  </section>
);

const RemoveDish = hsxComponent("/dishes/:id/remove", {
  methods: ["POST"],
  status: 204,
  handler: (_req, { id }) => removeDish(Number(id)),
  render: () => null,
  native: () => home.bind(),
});

const liveDishes = route("/dishes/live");

const dishRegion: Region<readonly Dish[], never> = {
  target: dishList,
  href: liveDishes.bind(),
  source: watch(dishChanges.on(), () => Promise.resolve(ok(allDishes()))),
  view: (dishes) => <DishList dishes={dishes} />,
  failed: () => <p role="alert">The list is not available.</p>,
};

const TextField = (
  { label, name, feedback }: {
    readonly label: string;
    readonly name: "name" | "cook";
    readonly feedback?: FieldFeedback;
  },
) => {
  const error = id(`${name}-error`);
  const issue = feedback?.issue;
  return (
    <div>
      <label for={name}>{label}</label>
      <input
        id={name}
        value={feedback?.value}
        {...dishFields.attrs[name]}
        {...feedback?.attrs(error)}
      />
      {issue && (
        <p id={idName(error)} tone="danger">
          {issue.tag === "invalid" ? issue.message : "Fill in this field."}
        </p>
      )}
    </div>
  );
};

const DishForm = ({ review }: { readonly review?: Review }) => {
  const fields = review?.ok === false ? review.error.fields : undefined;
  return (
    <form
      class="card stack"
      post={AddDish.bind()}
      target="this"
      swap="outerHTML"
      statusSwap={{ "422": "swap:outerHTML" }}
    >
      <TextField label="Dish" name="name" feedback={fields?.name} />
      <TextField label="Your name" name="cook" feedback={fields?.cook} />
      <button id="add" type="submit" variant="primary">Add the dish</button>
      {review?.ok && (
        <p role="status" tone="success">{review.value.name} is on the list.</p>
      )}
    </form>
  );
};

const AddDish = hsxComponent("/dishes", {
  methods: ["POST"],
  agentName: "add_dish",
  describe: "Add a dish that a guest brings to the potluck.",
  input: dishFields,
  async handler(req) {
    const review = dishFields.review(await req.formData(), {
      keep: ["name", "cook"],
      check: {
        name: (name) => {
          if (!name.trim()) return "Enter the name of the dish.";
          if (isTaken(name.trim())) return "Another guest brings this dish.";
        },
        cook: (cook) => cook.trim() ? undefined : "Enter your name.",
      },
    });
    if (review.ok) addDish(review.value.name.trim(), review.value.cook.trim());
    return review;
  },
  status: (review) => review.ok ? 200 : 422,
  render: (review) => <DishForm review={review} />,
  native: (review) =>
    review.ok ? home.bind() : Page.render({ review }, { status: 422 }),
});

const ListDishes = hsxComponent("/dishes", {
  agentName: "list_dishes",
  describe: "List the dishes of the potluck.",
  input: {
    schema: { type: "object", properties: {}, additionalProperties: false },
  },
  handler: () => ({ dishes: allDishes() }),
  render: DishList,
});

const Page = hsxPage(({ review }: { readonly review?: Review }) => (
  <html lang="en">
    <head>
      <title>Potluck</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Potluck</h1>
          <p>Each guest brings one dish.</p>
          <DishForm review={review} />
          {place(dishRegion, <DishList dishes={allDishes()} />, "morph")}
        </main>
      </div>
    </body>
  </html>
));

const invokeTool: AgentToolInvoker = (
  { args, component, sourceRequest, signal },
) => component.handle(toRequest(component, args, sourceRequest, { signal }));

const mcp = createMcpHandler({
  components: [ListDishes, AddDish],
  invokeTool,
  serverName: "potluck",
});

const components = [
  AddDish,
  ListDishes,
  RemoveDish,
  {
    ...liveDishes,
    methods: ["GET"] as const,
    handle: (req: Request) => serveRegion(req, dishRegion),
  },
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  if (home.match(new URL(req.url).pathname)) return Page.render({});
  return mcp.handle(req) ??
    serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ hostname: "127.0.0.1" }, handler);
```
