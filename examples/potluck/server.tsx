// @light-fp adapter -- example app
/**
 * Potluck Example
 *
 * The finished application of docs/BOOK.md. When you change this file, make the
 * same change in the book. Only the answer for /favicon.ico is not in the book.
 */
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
  changes,
  ok,
  place,
  type Region,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";

// The data. In the book, this part is the file dishes.ts.

type Dish = {
  readonly id: number;
  readonly name: string;
  readonly cook: string;
};

let dishes: readonly Dish[] = [
  { id: 1, name: "Lentil soup", cook: "Ana" },
  { id: 2, name: "Bread", cook: "Ben" },
];
let lastId = 2;

const dishChanges = changes();

const allDishes = (): readonly Dish[] => dishes;

const addDish = (name: string, cook: string): void => {
  lastId += 1;
  dishes = [...dishes, { id: lastId, name, cook }];
  dishChanges.notify();
};

const isTaken = (name: string): boolean =>
  dishes.some((dish) => dish.name.toLowerCase() === name.toLowerCase());

const removeDish = (id: number): void => {
  dishes = dishes.filter((dish) => dish.id !== id);
  dishChanges.notify();
};

// The application. In the book, this part is the file app.tsx.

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
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (home.match(pathname)) return Page.render({});
  return mcp.handle(req) ??
    serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ hostname: "127.0.0.1" }, handler);
