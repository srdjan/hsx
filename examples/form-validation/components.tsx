// @light-fp adapter -- example app
/**
 * A form field with its server validation. The validation response renders the
 * same field, and HTMX morphs it, so the input keeps its value and focus.
 */
import {
  type FieldFeedback,
  type HsxTrigger,
  type Id,
  id,
  idName,
  type Urlish,
} from "@srdjan/hsx";

export type Check = { valid: boolean; message: string; strength?: number };
export type FieldState = { check?: Check; feedback?: FieldFeedback };

export function Field(
  props: FieldState & {
    field: Id<string>;
    name: string;
    required: boolean;
    label: string;
    type: "text" | "email" | "password";
    placeholder: string;
    minLength?: number;
    validate: Urlish;
    trigger: HsxTrigger;
    children?: unknown;
  },
) {
  const { name, check, feedback } = props;
  const messageId = id(`${name}-error`);
  const issue = feedback?.issue;
  const message = issue?.tag === "invalid"
    ? issue.message
    : issue
    ? `Enter one ${props.label.toLowerCase()}`
    : check?.message;
  return (
    <div id={idName(props.field)} data-page-field>
      <label htmlFor={name}>{props.label}</label>
      <input
        type={props.type}
        id={name}
        name={name}
        placeholder={props.placeholder}
        required={props.required}
        minLength={props.minLength}
        value={feedback?.value}
        aria-invalid={check && !check.valid ? "true" : undefined}
        aria-describedby={check && idName(messageId)}
        {...feedback?.attrs(messageId)}
        post={props.validate}
        trigger={props.trigger}
        target={props.field}
        swap="outerMorph"
      />
      <p
        id={idName(messageId)}
        tone={message ? (check?.valid ? "success" : "danger") : undefined}
      >
        {message}
      </p>
      {props.children}
    </div>
  );
}
