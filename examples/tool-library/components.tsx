// @light-fp adapter -- example app
/**
 * View components over parts of Semantik CSS. Each one writes the IDs, roles,
 * and labels that must agree. The page gives the text and the data.
 */
import {
  type EventName,
  type FieldFeedback,
  type Id,
  id,
  idName,
  type Renderable,
  type Urlish,
} from "@srdjan/hsx";

/**
 * A modal dialog with a form. An answer with status 422 replaces the fields, and
 * the dialog stays open. Each other answer replaces `target`. Put the dialog
 * inside `target`: the new content then has a closed dialog with empty fields.
 */
export const Dialog = (
  { name, title, submit, post, target, children }: {
    readonly name: Id<string>;
    readonly title: string;
    readonly submit: string;
    readonly post: Urlish;
    readonly target: Id<string>;
    readonly children?: Renderable;
  },
) => {
  const heading = `${idName(name)}-title`;
  const fields = `${idName(name)}-fields`;
  return (
    <dialog id={idName(name)} closedby="any" aria-labelledby={heading}>
      <form
        post={post}
        target={target}
        swap="outerHTML"
        statusSwap={{ "422": `target:#${fields} swap:innerHTML` }}
      >
        <section>
          <header>
            <h2 id={heading}>{title}</h2>
          </header>
          <div id={fields} class="stack">{children}</div>
          <footer>
            <button
              type="button"
              variant="ghost"
              commandfor={name}
              command="close"
            >
              Cancel
            </button>
            <button type="submit" variant="primary">{submit}</button>
          </footer>
        </section>
      </form>
    </dialog>
  );
};

/** A label, its control, and the error of the server. */
export const Field = (
  { label, name, required, options, feedback }: {
    readonly label: string;
    readonly name: string;
    readonly required: boolean;
    readonly options?: readonly string[];
    readonly feedback?: FieldFeedback;
  },
) => {
  const error = id(`${name}-error`);
  const issue = feedback?.issue;
  const control = { id: name, name, required, ...feedback?.attrs(error) };
  return (
    <div>
      <label for={name}>{label}</label>
      {options
        ? (
          <select {...control}>
            {options.map((option) => (
              <option selected={option === feedback?.value}>{option}</option>
            ))}
          </select>
        )
        : <input {...control} value={feedback?.value} />}
      {issue && (
        <p id={idName(error)} tone="danger">
          {issue.tag === "invalid" ? issue.message : "Fill in this field."}
        </p>
      )}
    </div>
  );
};

/** A table that shows each row as a card when its region is narrow. */
export const StackedTable = <Row,>(
  { labelledby, columns, rows }: {
    readonly labelledby: string;
    readonly columns: Readonly<Record<string, (row: Row) => Renderable>>;
    readonly rows: readonly Row[];
  },
) => {
  const cells = Object.entries(columns);
  return (
    <div role="region" aria-labelledby={labelledby} tabindex={0}>
      <table role="table" aria-labelledby={labelledby} data-stack>
        <thead role="rowgroup">
          <tr role="row">
            {cells.map(([label]) => (
              <th role="columnheader" scope="col">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr role="row">
              {cells.map(([label, cell], index) => (
                <td role="cell" data-label={index > 0 ? label : undefined}>
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** A message that opens when the event arrives, also from a server answer. */
export const Toast = (
  { name, on }: {
    readonly name: Id<string>;
    readonly on: EventName<string, { readonly message: string }>;
  },
) => (
  <div id={idName(name)} popover="manual" role="status" on={on} act="open">
    <p on={on} act="set-text $detail.message"></p>
    <button
      type="button"
      variant="ghost"
      size="sm"
      popovertarget={name}
      popovertargetaction="hide"
    >
      Close
    </button>
  </div>
);
