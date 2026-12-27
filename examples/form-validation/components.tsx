// @light-fp adapter -- example app
/**
 * A form field with its server validation. The validation response renders the
 * same field, and HTMX morphs it, so the input keeps its value and focus.
 */
import { type HsxTrigger, type Id, idName, type Urlish } from "@srdjan/hsx";

export type Check = { valid: boolean; message: string; strength?: number };

export function Field(props: {
  field: Id<string>;
  name: string;
  label: string;
  type: "text" | "email" | "password";
  placeholder: string;
  minLength?: number;
  validate: Urlish;
  trigger: HsxTrigger;
  check?: Check;
  children?: unknown;
}) {
  const { name, check } = props;
  return (
    <div id={idName(props.field)} data-page-field>
      <label htmlFor={name}>{props.label}</label>
      <input
        type={props.type}
        id={name}
        name={name}
        placeholder={props.placeholder}
        required
        minLength={props.minLength}
        aria-invalid={check && !check.valid ? "true" : undefined}
        aria-describedby={`${name}-error`}
        post={props.validate}
        trigger={props.trigger}
        target={props.field}
        swap="outerMorph"
      />
      <p
        id={`${name}-error`}
        data-tone={check && (check.valid ? "success" : "danger")}
      >
        {check && `${check.valid ? "✓" : "⚠"} ${check.message}`}
      </p>
      {props.children}
    </div>
  );
}
