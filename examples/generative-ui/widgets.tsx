// @light-fp adapter -- view
/** The widgets that the model can select. */
import { createCatalog, type GenUIWidget } from "@srdjan/hsx-widgets";
import { fail, ok } from "@srdjan/hsx/regions";

type WeatherProps = { readonly city: string; readonly celsius: number };
type SalesProps = {
  readonly quarters: readonly {
    readonly name: string;
    readonly sold: number;
  }[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const invalid = (message: string) =>
  fail({ tag: "validation_error" as const, message });

const weather: GenUIWidget<WeatherProps> = {
  tag: "hsx-demo-weather",
  description: "Show the current temperature of a city.",
  schema: {
    type: "object",
    properties: { city: { type: "string" }, celsius: { type: "number" } },
    required: ["city", "celsius"],
  },
  category: "display",
  props: {
    validate: (raw) =>
      isRecord(raw) && typeof raw.city === "string" &&
        typeof raw.celsius === "number"
        ? ok({ city: raw.city, celsius: raw.celsius })
        : invalid("Expected a city and a temperature"),
  },
  styles: "",
  render: ({ city, celsius }) => (
    <section class="card" aria-label={`Weather in ${city}`}>
      <h2>{city}</h2>
      <data value={String(celsius)}>{celsius} °C</data>
    </section>
  ),
};

const sales: GenUIWidget<SalesProps> = {
  tag: "hsx-demo-sales",
  description: "Compare the sales of several quarters.",
  schema: {
    type: "object",
    properties: {
      quarters: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, sold: { type: "number" } },
          required: ["name", "sold"],
        },
      },
    },
    required: ["quarters"],
  },
  category: "chart",
  props: {
    validate: (raw) => {
      if (!isRecord(raw) || !Array.isArray(raw.quarters)) {
        return invalid("Expected a list of quarters");
      }
      const quarters = raw.quarters.flatMap((row: unknown) =>
        isRecord(row) && typeof row.name === "string" &&
          typeof row.sold === "number"
          ? [{ name: row.name, sold: row.sold }]
          : []
      );
      return quarters.length === raw.quarters.length
        ? ok({ quarters })
        : invalid("Expected a name and a number for each quarter");
    },
  },
  styles: "",
  render: ({ quarters }) => (
    <table data-bars={String(Math.max(1, ...quarters.map(({ sold }) => sold)))}>
      <caption>Sales</caption>
      <thead>
        <tr>
          <th scope="col">Quarter</th>
          <th scope="col">Sold</th>
        </tr>
      </thead>
      <tbody>
        {quarters.map(({ name, sold }) => (
          <tr>
            <th scope="row">{name}</th>
            <td>
              <data value={String(sold)}>{sold}</data>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  ),
};

export const catalog = createCatalog([weather, sales]);
